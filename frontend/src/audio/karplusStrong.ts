import { CONFIG } from '@/core/config';

const HALF = 0.5;
const MIN_PICK_EDGE = 0.06;
const MAX_PICK_EDGE = 0.5;
const END_FADE_SECONDS = 0.02;
const ALLPASS_MIN_FRAC = 0.15;

function createSeededRng(seed: number): () => number {
  let state = (seed | 0) ^ 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Compute pitch-scaled decay duration: ~3.5 s at low E (82.41 Hz) down to ~2.0 s at high E (329.63 Hz). */
export function pluckDecaySecondsForFreq(freq: number): number {
  const lowHz = CONFIG.audio.strings[0] ?? 82.41;
  const highHz = CONFIG.audio.strings[CONFIG.audio.strings.length - 1] ?? 329.63;
  const ratio = Math.max(0, Math.min(1, Math.log2(freq / lowHz) / Math.log2(highHz / lowHz)));
  return (
    CONFIG.audio.pluckLowEDecaySeconds * (1 - ratio) + CONFIG.audio.pluckHighEDecaySeconds * ratio
  );
}

/**
 * Pure Karplus-Strong physical-model guitar string synthesizer using a fractional
 * first-order allpass delay line (exact pitch) and pick-position comb excitation.
 */
export function renderPluckBuffer(
  freq: number,
  sampleRate: number,
  seconds: number,
  damping = CONFIG.audio.ksDamping,
  pickPosition = 0.18,
  seed = 1337,
): Float32Array<ArrayBuffer> {
  const totalSamples = Math.max(1, Math.round(sampleRate * seconds));
  const out = new Float32Array(new ArrayBuffer(totalSamples * Float32Array.BYTES_PER_ELEMENT));

  // Subtract 0.5-sample group delay introduced by the two-point average loop filter.
  const exactPeriod = Math.max(2.5, sampleRate / Math.max(20, freq) - HALF);
  let delayLen = Math.floor(exactPeriod);
  let frac = exactPeriod - delayLen;
  if (frac < ALLPASS_MIN_FRAC && delayLen > 2) {
    delayLen -= 1;
    frac += 1;
  }
  const allpassCoef = (1 - frac) / (1 + frac);

  const rng = createSeededRng(seed);
  const rawNoise = new Float32Array(delayLen);
  let noiseMean = 0;
  for (let i = 0; i < delayLen; i += 1) {
    const val = rng() * 2 - 1;
    rawNoise[i] = val;
    noiseMean += val;
  }
  noiseMean /= delayLen;

  // Apply pick-position comb filter (`noise[i] - noise[i - combOffset]`).
  const edgeDist = Math.max(
    MIN_PICK_EDGE,
    Math.min(MAX_PICK_EDGE, Math.min(pickPosition, 1 - pickPosition)),
  );
  const combOffset = Math.max(1, Math.min(delayLen - 1, Math.round(delayLen * edgeDist)));
  const ring = new Float32Array(delayLen);
  let maxPeak = 1e-6;
  for (let i = 0; i < delayLen; i += 1) {
    const sample = (rawNoise[i] ?? 0) - noiseMean;
    const delayed = i >= combOffset ? (rawNoise[i - combOffset] ?? 0) - noiseMean : 0;
    const comb = sample - delayed;
    ring[i] = comb;
    maxPeak = Math.max(maxPeak, Math.abs(comb));
  }
  for (let i = 0; i < delayLen; i += 1) {
    ring[i] = (ring[i] ?? 0) / maxPeak;
  }

  let writeIdx = 0;
  let prevSample = ring[delayLen - 1] ?? 0;
  let allpassInPrev = 0;
  let allpassOutPrev = 0;

  for (let i = 0; i < totalSamples; i += 1) {
    const current = ring[writeIdx] ?? 0;
    const avg = HALF * (current + prevSample) * damping;
    const apOut = allpassCoef * (avg - allpassOutPrev) + allpassInPrev;
    allpassInPrev = avg;
    allpassOutPrev = apOut;
    prevSample = current;
    ring[writeIdx] = apOut;
    out[i] = current;
    writeIdx = (writeIdx + 1) % delayLen;
  }

  // Smooth short cosine tail fade to guarantee click-free loop buffer end.
  const fadeSamples = Math.min(totalSamples, Math.round(sampleRate * END_FADE_SECONDS));
  const fadeStart = totalSamples - fadeSamples;
  for (let i = 0; i < fadeSamples; i += 1) {
    const gain = HALF * (1 + Math.cos((Math.PI * i) / fadeSamples));
    out[fadeStart + i] = (out[fadeStart + i] ?? 0) * gain;
  }

  return out;
}

/**
 * Pure autocorrelation pitch estimator for unit-testing rendered Karplus-Strong buffers.
 * Searches around `[0.75 * period, 1.25 * period]` after the initial attack transient.
 */
export function estimateFundamentalHz(
  samples: Float32Array,
  sampleRate: number,
  expectedFreqHz: number,
): number {
  const startOffset = Math.min(samples.length - 1, Math.round(sampleRate * 0.04));
  const nominalLag = sampleRate / expectedFreqHz;
  const minLag = Math.max(4, Math.floor(nominalLag * 0.75));
  const maxLag = Math.min(Math.floor(samples.length / 2), Math.ceil(nominalLag * 1.25));
  const windowLen = Math.min(Math.round(sampleRate * 0.12), samples.length - startOffset - maxLag);

  let bestLag = minLag;
  let bestCorr = -Infinity;
  const corrs = new Map<number, number>();

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < windowLen; i += 1) {
      const a = samples[startOffset + i] ?? 0;
      const b = samples[startOffset + i + lag] ?? 0;
      num += a * b;
      denA += a * a;
      denB += b * b;
    }
    const corr = denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
    corrs.set(lag, corr);
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  // Parabolic interpolation around best integer lag for sub-sample pitch resolution.
  const left = corrs.get(bestLag - 1) ?? bestCorr;
  const right = corrs.get(bestLag + 1) ?? bestCorr;
  const denom = 2 * (left - 2 * bestCorr + right);
  const delta = Math.abs(denom) > 1e-12 ? (left - right) / denom : 0;
  const refinedLag = bestLag + Math.max(-HALF, Math.min(HALF, delta));
  return sampleRate / refinedLag;
}

import { CONFIG } from '@/core/config';

const HALF = 0.5;
const MIN_PICK_EDGE = 0.06;
const MAX_PICK_EDGE = 0.5;
const END_FADE_SECONDS = 0.025;
const ALLPASS_MIN_FRAC = 0.15;
const MAX_BUFFER_PEAK = 0.86;

function createSeededRng(seed: number): () => number {
  let state = (seed | 0) ^ 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Compute pitch-scaled decay duration: ~4.0 s at low E (82.41 Hz) down to ~2.2 s at high E (329.63 Hz). */
export function pluckDecaySecondsForFreq(freq: number): number {
  const lowHz = CONFIG.audio.strings[0] ?? 82.41;
  const highHz = CONFIG.audio.strings[CONFIG.audio.strings.length - 1] ?? 329.63;
  const ratio = Math.max(0, Math.min(1, Math.log2(freq / lowHz) / Math.log2(highHz / lowHz)));
  return (
    CONFIG.audio.pluckLowEDecaySeconds * (1 - ratio) + CONFIG.audio.pluckHighEDecaySeconds * ratio
  );
}

/**
 * Pure physical-model guitar string synthesizer using:
 * - allpass fractional delay line for exact equal-tempered pitch
 * - zero-phase-symmetric 3-tap frequency-dependent loop filter (high harmonics decay faster than lows)
 * - pick-position comb filter + velocity/brightness lowpass excitation burst
 * - peak guaranteed strictly < 0.95 and zero NaNs.
 */
export function renderPluckBuffer(
  freq: number,
  sampleRate: number,
  seconds: number,
  damping = CONFIG.audio.ksDamping,
  pickPosition = CONFIG.audio.ksPickPosition,
  seed = 1337,
  velocityBrightness = 0.85,
): Float32Array<ArrayBuffer> {
  const totalSamples = Math.max(1, Math.round(sampleRate * seconds));
  const out = new Float32Array(new ArrayBuffer(totalSamples * Float32Array.BYTES_PER_ELEMENT));
  const safeFreq = Math.max(25, freq);
  const bright = Math.max(0, Math.min(1, velocityBrightness));

  // Symmetric 3-tap causal loop filter `[k, 1 - 2k, k]` has exact constant 1.0-sample group delay
  // across frequencies so partials stay harmonic without stretching out of tune.
  const exactPeriod = Math.max(3.5, sampleRate / safeFreq - 1.0);
  let delayLen = Math.floor(exactPeriod);
  let frac = exactPeriod - delayLen;
  if (frac < ALLPASS_MIN_FRAC && delayLen > 3) {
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

  // Apply pick-position comb filter followed by strength-dependent lowpass excitation shaping.
  const edgeDist = Math.max(
    MIN_PICK_EDGE,
    Math.min(MAX_PICK_EDGE, Math.min(pickPosition, 1 - pickPosition)),
  );
  const combOffset = Math.max(1, Math.min(delayLen - 1, Math.round(delayLen * edgeDist)));
  const exciteLpCutoff = 1200 + 6800 * bright;
  const exciteAlpha = Math.max(
    0.08,
    Math.min(0.95, (2 * Math.PI * exciteLpCutoff) / (2 * Math.PI * exciteLpCutoff + sampleRate)),
  );

  const ring = new Float32Array(delayLen);
  let lpState = 0;
  let maxPeak = 1e-6;
  for (let i = 0; i < delayLen; i += 1) {
    const sample = (rawNoise[i] ?? 0) - noiseMean;
    const delayed = i >= combOffset ? (rawNoise[i - combOffset] ?? 0) - noiseMean : 0;
    lpState += exciteAlpha * (sample - delayed - lpState);
    ring[i] = lpState;
    maxPeak = Math.max(maxPeak, Math.abs(lpState));
  }
  const initScale = MAX_BUFFER_PEAK / maxPeak;
  for (let i = 0; i < delayLen; i += 1) {
    ring[i] = (ring[i] ?? 0) * initScale;
  }

  // Compute frequency-dependent loop gain & HF damping coefficient (soft notes lose HF faster).
  const cyclesInDuration = safeFreq * Math.max(0.5, seconds);
  const targetLoopGain = Math.min(
    0.9992,
    Math.max(damping * 0.96, Math.pow(0.004, 1 / cyclesInDuration)),
  );
  const hfBlend = 0.24 - 0.1 * bright; // larger blend = steeper high-frequency rolloff per cycle

  let writeIdx = 0;
  let prev1 = ring[delayLen - 1] ?? 0;
  let prev2 = ring[Math.max(0, delayLen - 2)] ?? prev1;
  let allpassInPrev = 0;
  let allpassOutPrev = 0;
  let globalPeak = 1e-6;

  for (let i = 0; i < totalSamples; i += 1) {
    const s0 = ring[writeIdx] ?? 0;

    // 3-tap symmetric lowpass on sequential delayed output has exact 1.0-sample group delay
    // while damping high partials faster than fundamental lows.
    const lp = targetLoopGain * (hfBlend * s0 + (1 - 2 * hfBlend) * prev1 + hfBlend * prev2);
    const apOut = allpassCoef * (lp - allpassOutPrev) + allpassInPrev;
    allpassInPrev = lp;
    allpassOutPrev = apOut;

    prev2 = prev1;
    prev1 = s0;

    const safeOut = Number.isFinite(apOut) ? apOut : 0;
    ring[writeIdx] = safeOut;
    out[i] = s0;
    globalPeak = Math.max(globalPeak, Math.abs(s0));
    writeIdx = (writeIdx + 1) % delayLen;
  }

  // Clamp peak strictly below 0.95 regardless of input parameters and apply clean cosine tail fade.
  if (globalPeak > MAX_BUFFER_PEAK) {
    const norm = MAX_BUFFER_PEAK / globalPeak;
    for (let i = 0; i < totalSamples; i += 1) {
      out[i] = (out[i] ?? 0) * norm;
    }
  }

  const fadeSamples = Math.min(totalSamples, Math.round(sampleRate * END_FADE_SECONDS));
  const fadeStart = totalSamples - fadeSamples;
  for (let i = 0; i < fadeSamples; i += 1) {
    const gain = HALF * (1 + Math.cos((Math.PI * i) / fadeSamples));
    out[fadeStart + i] = (out[fadeStart + i] ?? 0) * gain;
  }

  return out;
}

/** Pure autocorrelation pitch estimator for testing rendered Karplus-Strong buffers. */
export function estimateFundamentalHz(
  samples: Float32Array,
  sampleRate: number,
  expectedFreqHz: number,
): number {
  const startOffset = Math.min(samples.length - 1, Math.round(sampleRate * 0.05));
  const nominalLag = sampleRate / expectedFreqHz;
  const minLag = Math.max(4, Math.floor(nominalLag * 0.75));
  const maxLag = Math.min(Math.floor(samples.length / 2), Math.ceil(nominalLag * 1.25));
  const windowLen = Math.min(Math.round(sampleRate * 0.14), samples.length - startOffset - maxLag);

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

  const left = corrs.get(bestLag - 1) ?? bestCorr;
  const right = corrs.get(bestLag + 1) ?? bestCorr;
  const denom = 2 * (left - 2 * bestCorr + right);
  const delta = Math.abs(denom) > 1e-12 ? (left - right) / denom : 0;
  const refinedLag = bestLag + Math.max(-HALF, Math.min(HALF, delta));
  return sampleRate / refinedLag;
}

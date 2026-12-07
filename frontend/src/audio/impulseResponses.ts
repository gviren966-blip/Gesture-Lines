/** Pure procedural impulse-response generators for guitar body resonance and room reverb. */

interface BodyModeSpec {
  readonly freqHz: number;
  readonly gain: number;
  readonly decaySec: number;
}

const BODY_RESONANCE_MODES: readonly BodyModeSpec[] = [
  { freqHz: 95, gain: 0.48, decaySec: 0.115 },
  { freqHz: 190, gain: 0.36, decaySec: 0.095 },
  { freqHz: 400, gain: 0.22, decaySec: 0.075 },
  { freqHz: 1100, gain: 0.14, decaySec: 0.06 },
];

const BODY_IR_SECONDS = 0.12;
const EARLY_REFLECTION_TIMES_MS = [18, 27, 36, 48, 61, 74] as const;
const EARLY_REFLECTION_GAINS = [0.55, 0.44, 0.36, 0.28, 0.21, 0.16] as const;

function createRng(seed: number): () => number {
  let state = (seed | 0) ^ 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Render a 120 ms acoustic-body impulse response built from 4 damped resonances
 * (~95, 190, 400, 1100 Hz) normalized cleanly so parallel body mix stays peak-safe.
 */
export function renderBodyImpulseResponse(sampleRate: number): Float32Array<ArrayBuffer> {
  const length = Math.max(1, Math.round(sampleRate * BODY_IR_SECONDS));
  const ir = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  const twoPi = Math.PI * 2;

  let energySq = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const attack = Math.min(1, i / Math.max(1, Math.round(sampleRate * 0.002)));
    let sample = i === 0 ? 0.25 : 0;
    for (const mode of BODY_RESONANCE_MODES) {
      sample += mode.gain * Math.sin(twoPi * mode.freqHz * t) * Math.exp(-t / mode.decaySec);
    }
    sample *= attack;
    ir[i] = Number.isFinite(sample) ? sample : 0;
    energySq += sample * sample;
  }

  // Normalize energy so convolving adds resonant warmth without boosting overall level awkwardly.
  const normScale = energySq > 0 ? 1 / Math.sqrt(energySq) : 1;
  for (let i = 0; i < length; i += 1) {
    ir[i] = (ir[i] ?? 0) * normScale;
  }
  return ir;
}

/**
 * Render a warm stereo room reverb IR (~2.2 s) featuring discrete early reflections
 * after a small gap plus a lowpass-damped stereo noise tail whose highs decay naturally faster.
 */
export function renderRoomReverbImpulseResponse(
  sampleRate: number,
  seconds: number,
  seed = 9001,
): readonly [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const length = Math.max(1, Math.round(sampleRate * seconds));
  const left = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  const right = new Float32Array(new ArrayBuffer(length * Float32Array.BYTES_PER_ELEMENT));
  const rng = createRng(seed);

  for (let idx = 0; idx < EARLY_REFLECTION_TIMES_MS.length; idx += 1) {
    const ms = EARLY_REFLECTION_TIMES_MS[idx] ?? 20;
    const g = EARLY_REFLECTION_GAINS[idx] ?? 0.2;
    const sampleIdx = Math.min(length - 1, Math.round((ms / 1000) * sampleRate));
    if (idx % 2 === 0) {
      left[sampleIdx] = (left[sampleIdx] ?? 0) + g;
      right[sampleIdx] = (right[sampleIdx] ?? 0) + g * 0.65;
    } else {
      left[sampleIdx] = (left[sampleIdx] ?? 0) + g * 0.65;
      right[sampleIdx] = (right[sampleIdx] ?? 0) + g;
    }
  }

  const tailStart = Math.min(length, Math.round(0.025 * sampleRate));
  let lpL = 0;
  let lpR = 0;
  for (let i = tailStart; i < length; i += 1) {
    const progress = (i - tailStart) / Math.max(1, length - tailStart);
    const env = Math.pow(1 - progress, 2.6) * 0.16;
    // Lower one-pole lowpass coefficient as tail decays so highs dissipate faster than room lows.
    const alpha = Math.max(0.08, 0.55 * (1 - progress * 0.78));
    const nL = (rng() * 2 - 1) * env;
    const nR = (rng() * 2 - 1) * env;
    lpL += alpha * (nL - lpL);
    lpR += alpha * (nR - lpR);
    left[i] = (left[i] ?? 0) + lpL;
    right[i] = (right[i] ?? 0) + lpR;
  }

  return [left, right];
}

/** Build a smooth `tanh` soft-clip WaveShaper curve keeping unity slope around quiet signals. */
export function buildSoftClipCurve(points = 2048, drive = 1.15): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(points * Float32Array.BYTES_PER_ELEMENT));
  const norm = Math.tanh(drive);
  for (let i = 0; i < points; i += 1) {
    const x = (i * 2) / (points - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

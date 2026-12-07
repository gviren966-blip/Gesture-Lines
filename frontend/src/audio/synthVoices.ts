import { CONFIG } from '@/core/config';

const SEMITONES_PER_OCTAVE = 12;
const GAIN_FLOOR = 0.0001;
const VOICE_STEAL_FADE_S = 0.008;
const PLUCK_FILTER_START_MULT = 8;
const PLUCK_FILTER_END_MULT = 1.4;
const COMMIT_START_HZ = 880;
const COMMIT_END_HZ = 140;
const SPARK_START_HZ = 260;
const SPARK_END_HZ = 3400;

/** Active synthesized voice handle supporting early voice stealing and immediate teardown. */
export interface ActiveVoice {
  readonly stopAt: number;
  readonly steal: (atTime: number) => void;
  readonly disposeNow?: () => void;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Map normalized line length `[0, 1]` to a pentatonic frequency (longer line = lower note). */
export function quantizePentatonicHz(
  lengthNorm: number,
  rootHz: number = CONFIG.audio.rootNoteHz,
  scale: readonly number[] = CONFIG.audio.pentatonicSemitones,
): number {
  const idx = Math.round((1 - clampUnit(lengthNorm)) * Math.max(0, scale.length - 1));
  const semitones = scale[idx] ?? 0;
  return rootHz * Math.pow(2, semitones / SEMITONES_PER_OCTAVE);
}

/** Map normalized line length `[0, 1]` continuously to stretch glide frequency (theremin-like). */
export function lengthToStretchHz(lengthNorm: number): number {
  const t = 1 - clampUnit(lengthNorm);
  return CONFIG.audio.stretchMinHz + (CONFIG.audio.stretchMaxHz - CONFIG.audio.stretchMinHz) * t;
}

/** Convert normalized screen X `[0, 1]` to stereo pan `[-1, 1]`. */
export function xToStereoPan(xNorm: number): number {
  return Math.max(-1, Math.min(1, xNorm * 2 - 1));
}

/** Play a ~20 ms filtered noise burst when pinching down. */
export function triggerPinchClick(ctx: AudioContext, bus: AudioNode, noise: AudioBuffer): void {
  const now = ctx.currentTime;
  const dur = CONFIG.audio.pinchClickSeconds;
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(CONFIG.audio.pinchClickHz, now);
  filter.Q.value = 3;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(CONFIG.audio.pinchClickGain, now);
  gain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + dur);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(bus);
  src.start(now);
  src.stop(now + dur);
}

/** Play a ~250 ms downward pitch sweep + noise tail on line commit. */
export function triggerCommitZap(ctx: AudioContext, bus: AudioNode, noise: AudioBuffer): void {
  const now = ctx.currentTime;
  const dur = CONFIG.audio.commitZapSeconds;

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(COMMIT_START_HZ, now);
  osc.frequency.exponentialRampToValueAtTime(COMMIT_END_HZ, now + dur);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(CONFIG.audio.commitZapGain, now);
  oscGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + dur);
  osc.connect(oscGain);
  oscGain.connect(bus);
  osc.start(now);
  osc.stop(now + dur);

  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(COMMIT_START_HZ * 2, now);
  bp.frequency.exponentialRampToValueAtTime(COMMIT_END_HZ * 2, now + dur);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(CONFIG.audio.commitZapGain * 0.45, now);
  nGain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + dur);
  src.connect(bp);
  bp.connect(nGain);
  nGain.connect(bus);
  src.start(now);
  src.stop(now + dur);
}

/** Play a ~1 s rising filtered-noise sweep on large crossing spark bursts. */
export function triggerSparkSweep(ctx: AudioContext, bus: AudioNode, noise: AudioBuffer): void {
  const now = ctx.currentTime;
  const dur = CONFIG.audio.sparkSweepSeconds;
  const src = ctx.createBufferSource();
  src.buffer = noise;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 2.5;
  bp.frequency.setValueAtTime(SPARK_START_HZ, now);
  bp.frequency.exponentialRampToValueAtTime(SPARK_END_HZ, now + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(GAIN_FLOOR, now);
  gain.gain.linearRampToValueAtTime(CONFIG.audio.sparkSweepGain, now + dur * 0.7);
  gain.gain.exponentialRampToValueAtTime(GAIN_FLOOR, now + dur);

  src.connect(bp);
  bp.connect(gain);
  gain.connect(bus);
  src.start(now);
  src.stop(now + dur);
}

/** Spawn a harmonic plucked-string voice with decaying lowpass and stereo panning. */
export function triggerPluckVoice(
  ctx: AudioContext,
  bus: AudioNode,
  startTime: number,
  lengthNorm: number,
  pan: number,
  speed: number,
): ActiveVoice {
  const freq = quantizePentatonicHz(lengthNorm);
  const dur = CONFIG.audio.pluckDecaySeconds;
  const stopAt = startTime + dur;
  const peakGain = CONFIG.audio.pluckGain * (0.4 + 0.6 * clampUnit(speed));

  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(freq, startTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 2.2;
  filter.frequency.setValueAtTime(freq * PLUCK_FILTER_START_MULT, startTime);
  filter.frequency.exponentialRampToValueAtTime(freq * PLUCK_FILTER_END_MULT, stopAt);

  const env = ctx.createGain();
  env.gain.setValueAtTime(GAIN_FLOOR, startTime);
  env.gain.linearRampToValueAtTime(peakGain, startTime + 0.005);
  env.gain.exponentialRampToValueAtTime(GAIN_FLOOR, stopAt);

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startTime);

  osc.connect(filter);
  filter.connect(env);
  env.connect(panner);
  panner.connect(bus);
  osc.start(startTime);
  osc.stop(stopAt);

  return {
    stopAt,
    steal: (atTime: number) => {
      const stopTime = Math.max(startTime, atTime) + VOICE_STEAL_FADE_S * 3;
      env.gain.cancelScheduledValues(atTime);
      env.gain.setTargetAtTime(GAIN_FLOOR, atTime, VOICE_STEAL_FADE_S);
      osc.stop(stopTime);
    },
    disposeNow: () => {
      try {
        osc.stop();
      } catch {
        // Ignore oscillators already stopped or not yet started.
      }
      (osc as unknown as { disconnect?: () => void }).disconnect?.();
      (filter as unknown as { disconnect?: () => void }).disconnect?.();
      (env as unknown as { disconnect?: () => void }).disconnect?.();
      (panner as unknown as { disconnect?: () => void }).disconnect?.();
    },
  };
}

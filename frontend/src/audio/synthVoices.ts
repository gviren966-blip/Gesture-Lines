import { GUITAR_DRONE_FREQS } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';

const GAIN_FLOOR = 0.0001;
const VOICE_STEAL_FADE_S = 0.006;
const ATTACK_SECONDS = 0.002;
const FILTER_Q = 0.8;
const DECAY_EST_RATE = 1.3;
const DRONE_FIFTH_GAIN = 0.55;
const STRETCH_SINE_MIX = 0.72;
const STRETCH_TRI_MIX = 0.28;

/** Active Karplus-Strong voice handle supporting quietest-voice stealing and teardown. */
export interface ActiveVoice {
  readonly stopAt: number;
  readonly startTime: number;
  readonly peakGain: number;
  readonly estimatedGainAt: (time: number) => number;
  readonly steal: (atTime: number) => void;
  readonly disposeNow: () => void;
}

/** Handle for continuous stretch or drone oscillator pairs with clean teardown. */
export interface SustainedVoiceHandle {
  readonly setTarget: (now: number, freqHz: number, gain: number, tau: number) => void;
  readonly setGain: (now: number, gain: number, tau: number) => void;
  readonly dispose: () => void;
}

/** Convert normalized screen X `[0, 1]` to stereo pan `[-1, 1]`. */
export function xToStereoPan(xNorm: number): number {
  return Math.max(-1, Math.min(1, xNorm * 2 - 1));
}

function stopAndDisconnectOsc(osc: OscillatorNode): void {
  try {
    osc.stop();
  } catch {
    // Ignore stopped or unstarted oscillators.
  }
  (osc as unknown as { disconnect?: () => void }).disconnect?.();
}

/** Play a cached Karplus-Strong guitar buffer with velocity/position lowpass brightness and pan. */
export function triggerGuitarPluckVoice(
  ctx: AudioContext,
  bus: AudioNode,
  buffer: AudioBuffer,
  startTime: number,
  strength: number,
  positionAlongLine: number,
  pan: number,
  decaySeconds: number,
): ActiveVoice {
  const safeStrength = Math.max(0.1, Math.min(1, strength));
  const pos = Math.max(0, Math.min(1, positionAlongLine));
  const edgeCloseness = 1 - Math.min(0.5, Math.min(pos, 1 - pos)) * 2;
  const brightness = Math.max(0, Math.min(1, 0.55 * safeStrength + 0.45 * edgeCloseness));
  const cutoffHz =
    CONFIG.audio.pluckCutoffMinHz +
    (CONFIG.audio.pluckCutoffMaxHz - CONFIG.audio.pluckCutoffMinHz) * brightness;
  const peakGain = CONFIG.audio.pluckGain * safeStrength;
  const stopAt = startTime + decaySeconds;

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = FILTER_Q;
  filter.frequency.setValueAtTime(cutoffHz, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(GAIN_FLOOR, startTime);
  env.gain.linearRampToValueAtTime(peakGain, startTime + ATTACK_SECONDS);

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startTime);

  src.connect(filter);
  filter.connect(env);
  env.connect(panner);
  panner.connect(bus);
  src.start(startTime);
  src.stop(stopAt);

  return {
    stopAt,
    startTime,
    peakGain,
    estimatedGainAt: (time: number) =>
      time < startTime ? peakGain : peakGain * Math.exp(-(time - startTime) * DECAY_EST_RATE),
    steal: (atTime: number) => {
      const fadeStop = Math.max(startTime, atTime) + VOICE_STEAL_FADE_S * 3;
      env.gain.cancelScheduledValues(atTime);
      env.gain.setTargetAtTime(GAIN_FLOOR, atTime, VOICE_STEAL_FADE_S);
      src.stop(fadeStop);
    },
    disposeNow: () => {
      try {
        src.stop();
      } catch {
        // Ignore stopped or unstarted buffer sources.
      }
      (src as unknown as { disconnect?: () => void }).disconnect?.();
      (filter as unknown as { disconnect?: () => void }).disconnect?.();
      (env as unknown as { disconnect?: () => void }).disconnect?.();
      (panner as unknown as { disconnect?: () => void }).disconnect?.();
    },
  };
}

/** Create the soft sine+triangle quantized stretch voice pair. */
export function createStretchVoice(
  ctx: AudioContext,
  bus: AudioNode,
  initialHz: number,
): SustainedVoiceHandle {
  const now = ctx.currentTime;
  const sine = ctx.createOscillator();
  sine.type = 'sine';
  sine.frequency.setValueAtTime(initialHz, now);

  const tri = ctx.createOscillator();
  tri.type = 'triangle';
  tri.frequency.setValueAtTime(initialHz, now);

  const sineMix = ctx.createGain();
  sineMix.gain.value = STRETCH_SINE_MIX;
  const triMix = ctx.createGain();
  triMix.gain.value = STRETCH_TRI_MIX;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);

  sine.connect(sineMix);
  tri.connect(triMix);
  sineMix.connect(gain);
  triMix.connect(gain);
  gain.connect(bus);

  sine.start(now);
  tri.start(now);

  return {
    setTarget: (time, freqHz, targetGain, tau) => {
      sine.frequency.setTargetAtTime(freqHz, time, tau);
      tri.frequency.setTargetAtTime(freqHz, time, tau);
      gain.gain.setTargetAtTime(targetGain, time, tau);
    },
    setGain: (time, targetGain, tau) => {
      gain.gain.setTargetAtTime(targetGain, time, tau);
    },
    dispose: () => {
      stopAndDisconnectOsc(sine);
      stopAndDisconnectOsc(tri);
      (sineMix as unknown as { disconnect?: () => void }).disconnect?.();
      (triMix as unknown as { disconnect?: () => void }).disconnect?.();
      (gain as unknown as { disconnect?: () => void }).disconnect?.();
    },
  };
}

/** Create the pure E2 + B2 sine drone pair. */
export function createDroneVoice(ctx: AudioContext, bus: AudioNode): SustainedVoiceHandle {
  const now = ctx.currentTime;
  const root = ctx.createOscillator();
  root.type = 'sine';
  root.frequency.setValueAtTime(GUITAR_DRONE_FREQS.rootHz, now);

  const fifth = ctx.createOscillator();
  fifth.type = 'sine';
  fifth.frequency.setValueAtTime(GUITAR_DRONE_FREQS.fifthHz, now);

  const fifthMix = ctx.createGain();
  fifthMix.gain.value = DRONE_FIFTH_GAIN;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);

  root.connect(gain);
  fifth.connect(fifthMix);
  fifthMix.connect(gain);
  gain.connect(bus);

  root.start(now);
  fifth.start(now);

  return {
    setTarget: (time, _freqHz, targetGain, tau) => {
      gain.gain.setTargetAtTime(targetGain, time, tau);
    },
    setGain: (time, targetGain, tau) => {
      gain.gain.setTargetAtTime(targetGain, time, tau);
    },
    dispose: () => {
      stopAndDisconnectOsc(root);
      stopAndDisconnectOsc(fifth);
      (fifthMix as unknown as { disconnect?: () => void }).disconnect?.();
      (gain as unknown as { disconnect?: () => void }).disconnect?.();
    },
  };
}

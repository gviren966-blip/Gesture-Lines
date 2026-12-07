import { CONFIG } from '@/core/config';

const GAIN_FLOOR = 0.0001;
const VOICE_STEAL_TAU_S = 0.002;
const VOICE_STEAL_STOP_S = 0.006;
const ATTACK_TAU_S = 0.002;
const FILTER_Q = 0.85;
const DECAY_EST_RATE = 1.25;
const PITCH_DROP_THRESHOLD = 0.6;
const HALF_PI = Math.PI * 0.5;

/** Active plucked voice handle supporting quietest-voice stealing (5 ms fade) and teardown. */
export interface ActiveVoice {
  readonly stopAt: number;
  readonly startTime: number;
  readonly peakGain: number;
  readonly estimatedGainAt: (time: number) => number;
  readonly steal: (atTime: number) => void;
  readonly disposeNow: () => void;
}

/** Convert normalized screen X `[0, 1]` to stereo pan `[-1, 1]`. */
export function xToStereoPan(xNorm: number): number {
  return Math.max(-1, Math.min(1, xNorm * 2 - 1));
}

function tryDisconnect(node: unknown): void {
  (node as { disconnect?: () => void } | null)?.disconnect?.();
}

function connectDetunedSource(
  ctx: AudioContext,
  buffer: AudioBuffer,
  dest: AudioNode,
  weight: number,
  startTime: number,
  stopAt: number,
  detuneCents: number,
  dropCents: number,
): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const detuneParam = (src as unknown as { detune?: AudioParam }).detune;
  if (detuneParam && typeof detuneParam.setValueAtTime === 'function') {
    detuneParam.setValueAtTime(detuneCents + dropCents, startTime);
    if (dropCents > 0 && typeof detuneParam.setTargetAtTime === 'function') {
      detuneParam.setTargetAtTime(
        detuneCents,
        startTime,
        CONFIG.audio.strongPluckPitchDropSeconds / 3,
      );
    }
  }

  const layerGain = ctx.createGain();
  layerGain.gain.setValueAtTime(weight, startTime);
  src.connect(layerGain);
  layerGain.connect(dest);
  src.start(startTime);
  src.stop(stopAt);
  return src;
}

/**
 * Play crossfaded soft+hard Karplus-Strong buffers with +/-3 cent & +/-1.5 dB humanization,
 * 8-cent 120 ms attack pitch relaxation on strong plucks, position-based brightness/pan,
 * and 5 ms clickless voice stealing.
 */
export function triggerGuitarPluckVoice(
  ctx: AudioContext,
  bus: AudioNode,
  softBuffer: AudioBuffer,
  hardBuffer: AudioBuffer,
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

  const gainHumanizeDb = (Math.random() * 2 - 1) * CONFIG.audio.humanizeGainDb;
  const gainHumanize = Math.pow(10, gainHumanizeDb / 20);
  const peakGain = CONFIG.audio.pluckGain * safeStrength * gainHumanize;
  const stopAt = startTime + decaySeconds;

  const detuneCents = (Math.random() * 2 - 1) * CONFIG.audio.humanizeCents;
  const dropRatio =
    safeStrength > PITCH_DROP_THRESHOLD
      ? (safeStrength - PITCH_DROP_THRESHOLD) / (1 - PITCH_DROP_THRESHOLD)
      : 0;
  const dropCents = CONFIG.audio.strongPluckPitchDropCents * dropRatio;

  const crossT = Math.max(0, Math.min(1, (safeStrength - 0.15) / 0.7));
  const softWeight = Math.cos(crossT * HALF_PI);
  const hardWeight = Math.sin(crossT * HALF_PI);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = FILTER_Q;
  filter.frequency.setValueAtTime(cutoffHz, startTime);

  const env = ctx.createGain();
  env.gain.setValueAtTime(GAIN_FLOOR, startTime);
  env.gain.setTargetAtTime(peakGain, startTime, ATTACK_TAU_S);

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startTime);

  filter.connect(env);
  env.connect(panner);
  panner.connect(bus);

  const sources: AudioBufferSourceNode[] = [];
  if (softWeight >= 0.05) {
    sources.push(
      connectDetunedSource(
        ctx,
        softBuffer,
        filter,
        softWeight,
        startTime,
        stopAt,
        detuneCents,
        dropCents,
      ),
    );
  }
  if (hardWeight >= 0.05) {
    sources.push(
      connectDetunedSource(
        ctx,
        hardBuffer,
        filter,
        hardWeight,
        startTime,
        stopAt,
        detuneCents,
        dropCents,
      ),
    );
  }

  return {
    stopAt,
    startTime,
    peakGain,
    estimatedGainAt: (time: number) =>
      time < startTime ? peakGain : peakGain * Math.exp(-(time - startTime) * DECAY_EST_RATE),
    steal: (atTime: number) => {
      const fadeStop = Math.max(startTime, atTime) + VOICE_STEAL_STOP_S;
      env.gain.cancelScheduledValues(atTime);
      env.gain.setTargetAtTime(GAIN_FLOOR, atTime, VOICE_STEAL_TAU_S);
      for (const src of sources) {
        src.stop(fadeStop);
      }
    },
    disposeNow: () => {
      for (const src of sources) {
        try {
          src.stop();
        } catch {
          // Ignore already-stopped sources.
        }
        tryDisconnect(src);
      }
      tryDisconnect(filter);
      tryDisconnect(env);
      tryDisconnect(panner);
    },
  };
}

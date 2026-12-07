import { GUITAR_DRONE_FREQS } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';

const GAIN_FLOOR = 0.0001;
const SEMITONES_PER_OCTAVE = 12;

const DRONE_RATIOS: readonly { readonly ratio: number; readonly mix: number }[] = [
  { ratio: 1, mix: 0.44 }, // E2
  { ratio: GUITAR_DRONE_FREQS.fifthHz / GUITAR_DRONE_FREQS.rootHz, mix: 0.32 }, // B2
  { ratio: 2, mix: 0.24 }, // E3
];
const DRONE_DETUNE_CENTS = [-6, 0, 6] as const;
const DRONE_LFO_DEPTH_HZ = 140;

const STRETCH_SINE_MIX = 0.72;
const STRETCH_TRI_MIX = 0.28;
const STRETCH_VIBRATO_FADE_TAU_S = 0.12;

const RISER_NOISE_START_HZ = 320;
const RISER_NOISE_END_HZ = 2400;
const RISER_SINE_START_HZ = 164.81; // E3
const RISER_SINE_END_HZ = 329.63; // E4

/** Handle for continuous stretch or drone oscillator groups with clean teardown. */
export interface SustainedVoiceHandle {
  readonly setTarget: (now: number, freqHz: number, gain: number, tau: number) => void;
  readonly setGain: (now: number, gain: number, tau: number) => void;
  readonly dispose: () => void;
}

function stopAndDisconnectOsc(osc: OscillatorNode): void {
  try {
    osc.stop();
  } catch {
    // Ignore already-stopped oscillators.
  }
  (osc as unknown as { disconnect?: () => void }).disconnect?.();
}

function tryDisconnect(node: unknown): void {
  (node as { disconnect?: () => void } | null)?.disconnect?.();
}

/**
 * Create the E2 + B2 + E3 ambient drone: 3 pitches × 3 sines detuned ±6 cents through
 * a 400 Hz lowpass modulated by a slow 0.07 Hz LFO, fading in cleanly over ~2 s.
 */
export function createDroneVoice(ctx: AudioContext, bus: AudioNode): SustainedVoiceHandle {
  const now = ctx.currentTime;
  const oscs: OscillatorNode[] = [];
  const mixGains: GainNode[] = [];

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(CONFIG.audio.droneCutoffHz, now);
  lp.Q.value = 0.9;

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(CONFIG.audio.droneLfoHz, now);
  const lfoGain = ctx.createGain();
  lfoGain.gain.setValueAtTime(DRONE_LFO_DEPTH_HZ, now);
  lfo.connect(lfoGain);
  lfoGain.connect(lp.frequency);
  lfo.start(now);

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(GAIN_FLOOR, now);
  lp.connect(masterGain);
  masterGain.connect(bus);

  const unisonShare = 1 / DRONE_DETUNE_CENTS.length;
  for (const voice of DRONE_RATIOS) {
    const partialGain = ctx.createGain();
    partialGain.gain.setValueAtTime(voice.mix * unisonShare, now);
    partialGain.connect(lp);
    mixGains.push(partialGain);

    for (const cents of DRONE_DETUNE_CENTS) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const freq =
        GUITAR_DRONE_FREQS.rootHz * voice.ratio * Math.pow(2, cents / (SEMITONES_PER_OCTAVE * 100));
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(partialGain);
      osc.start(now);
      oscs.push(osc);
    }
  }

  return {
    setTarget: (time, _freqHz, targetGain, tau) => {
      masterGain.gain.setTargetAtTime(Math.max(GAIN_FLOOR, targetGain), time, tau);
    },
    setGain: (time, targetGain, tau) => {
      masterGain.gain.setTargetAtTime(Math.max(GAIN_FLOOR, targetGain), time, tau);
    },
    dispose: () => {
      stopAndDisconnectOsc(lfo);
      tryDisconnect(lfoGain);
      for (const osc of oscs) {
        stopAndDisconnectOsc(osc);
      }
      for (const g of mixGains) {
        tryDisconnect(g);
      }
      tryDisconnect(lp);
      tryDisconnect(masterGain);
    },
  };
}

/** Create soft sine+triangle stretch tone with 5 Hz / 8-cent vibrato fading in after 300 ms. */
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

  const vibLfo = ctx.createOscillator();
  vibLfo.type = 'sine';
  vibLfo.frequency.setValueAtTime(CONFIG.audio.stretchVibratoHz, now);
  const vibGain = ctx.createGain();
  vibGain.gain.setValueAtTime(0, now);
  vibLfo.connect(vibGain);

  const sineDetune = (sine as unknown as { detune?: AudioParam }).detune;
  const triDetune = (tri as unknown as { detune?: AudioParam }).detune;
  if (sineDetune && triDetune) {
    vibGain.connect(sineDetune);
    vibGain.connect(triDetune);
  }

  const sineMix = ctx.createGain();
  sineMix.gain.setValueAtTime(STRETCH_SINE_MIX, now);
  const triMix = ctx.createGain();
  triMix.gain.setValueAtTime(STRETCH_TRI_MIX, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(GAIN_FLOOR, now);

  sine.connect(sineMix);
  tri.connect(triMix);
  sineMix.connect(gain);
  triMix.connect(gain);
  gain.connect(bus);

  sine.start(now);
  tri.start(now);
  vibLfo.start(now);

  let stretchActive = false;

  return {
    setTarget: (time, freqHz, targetGain, tau) => {
      sine.frequency.setTargetAtTime(freqHz, time, tau);
      tri.frequency.setTargetAtTime(freqHz, time, tau);
      gain.gain.setTargetAtTime(Math.max(GAIN_FLOOR, targetGain), time, tau);
      if (!stretchActive && targetGain > GAIN_FLOOR) {
        stretchActive = true;
        vibGain.gain.cancelScheduledValues(time);
        vibGain.gain.setTargetAtTime(0, time, 0.01);
        vibGain.gain.setTargetAtTime(
          CONFIG.audio.stretchVibratoCents,
          time + CONFIG.audio.stretchVibratoDelaySeconds,
          STRETCH_VIBRATO_FADE_TAU_S,
        );
      }
    },
    setGain: (time, targetGain, tau) => {
      gain.gain.setTargetAtTime(Math.max(GAIN_FLOOR, targetGain), time, tau);
      if (targetGain <= GAIN_FLOOR) {
        stretchActive = false;
        vibGain.gain.cancelScheduledValues(time);
        vibGain.gain.setTargetAtTime(0, time, 0.03);
      }
    },
    dispose: () => {
      stopAndDisconnectOsc(sine);
      stopAndDisconnectOsc(tri);
      stopAndDisconnectOsc(vibLfo);
      tryDisconnect(vibGain);
      tryDisconnect(sineMix);
      tryDisconnect(triMix);
      tryDisconnect(gain);
    },
  };
}

/** Play a very quiet ~1 s rising filtered-noise + soft sine sweep when hot crossings glow. */
export function triggerSparkRiser(
  ctx: AudioContext,
  bus: AudioNode,
  noiseBuffer: AudioBuffer,
): void {
  const now = ctx.currentTime;
  const dur = CONFIG.audio.sparkRiserSeconds;
  const peak = CONFIG.audio.sparkRiserGain;

  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.6;
  bp.frequency.setValueAtTime(RISER_NOISE_START_HZ, now);
  bp.frequency.exponentialRampToValueAtTime(RISER_NOISE_END_HZ, now + dur);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(GAIN_FLOOR, now);
  noiseGain.gain.setTargetAtTime(peak * 0.65, now, 0.18);
  noiseGain.gain.setTargetAtTime(GAIN_FLOOR, now + dur * 0.68, 0.09);

  noise.connect(bp);
  bp.connect(noiseGain);
  noiseGain.connect(bus);
  noise.start(now);
  noise.stop(now + dur);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(RISER_SINE_START_HZ, now);
  osc.frequency.exponentialRampToValueAtTime(RISER_SINE_END_HZ, now + dur);

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(GAIN_FLOOR, now);
  oscGain.gain.setTargetAtTime(peak, now, 0.2);
  oscGain.gain.setTargetAtTime(GAIN_FLOOR, now + dur * 0.68, 0.09);

  osc.connect(oscGain);
  oscGain.connect(bus);
  osc.start(now);
  osc.stop(now + dur);
}

import { CONFIG } from '@/core/config';
import type { AudioEngine } from '@/audio/audioEngine';
import {
  lengthToStretchHz,
  quantizePentatonicHz,
  triggerCommitZap,
  triggerPinchClick,
  triggerPluckVoice,
  triggerSparkSweep,
  xToStereoPan,
  type ActiveVoice,
} from '@/audio/synthVoices';

export { lengthToStretchHz, quantizePentatonicHz, xToStereoPan };

/** Options for triggering a single plucked-string voice. */
export interface PluckSoundOptions {
  readonly lengthNorm: number;
  readonly pan: number;
  readonly speed: number;
  readonly delayMs?: number;
}

const DRONE_LP_HZ = 420;
const DRONE_OCTAVE_GAIN = 0.45;
const DRONE_ENERGY_NORM_DIV = 3;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** Synthesized Web Audio sound effects with 8-voice polyphony cap and voice stealing. */
export class SoundEffects {
  private readonly engine: AudioEngine;
  private enabled: boolean = CONFIG.audio.enableSfx;
  private noiseBuffer: AudioBuffer | null = null;
  private voices: ActiveVoice[] = [];
  private stretchOsc: OscillatorNode | null = null;
  private stretchGain: GainNode | null = null;
  private droneOscRoot: OscillatorNode | null = null;
  private droneOscOct: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private maxDroneGain: number = CONFIG.audio.droneGain;
  private lastSparkSweepMs = -Infinity;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Enable or disable synthesized SFX output cleanly without clicks. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopStretchTone();
      this.rampDroneTo(0);
    }
  }

  /** Play a ~20 ms filtered noise click when pinching down. */
  playPinchClick(): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (bus && ctx) {
      triggerPinchClick(ctx, bus, this.getNoiseBuffer(ctx));
    }
  }

  /** Start or glide the theremin-like stretch tone smoothly via `setTargetAtTime`. */
  updateStretchTone(lengthNorm: number): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    const now = ctx.currentTime;
    const tau = CONFIG.audio.stretchSmoothSeconds;
    if (!this.stretchOsc || !this.stretchGain) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(lengthToStretchHz(lengthNorm), now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      osc.connect(gain);
      gain.connect(bus);
      osc.start(now);
      this.stretchOsc = osc;
      this.stretchGain = gain;
    }
    this.stretchOsc.frequency.setTargetAtTime(lengthToStretchHz(lengthNorm), now, tau);
    this.stretchGain.gain.setTargetAtTime(CONFIG.audio.stretchGain, now, tau);
  }

  /** Smoothly fade down the stretch tone when stretching ends or cancels. */
  stopStretchTone(): void {
    const ctx = this.engine.getContext();
    if (ctx && this.stretchGain) {
      this.stretchGain.gain.setTargetAtTime(0, ctx.currentTime, CONFIG.audio.stretchSmoothSeconds);
    }
  }

  /** Play a ~250 ms downward pitch sweep + noise tail when committing a line. */
  playCommitZap(): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (bus && ctx) {
      triggerCommitZap(ctx, bus, this.getNoiseBuffer(ctx));
    }
  }

  /** Play a pentatonic plucked-string voice with stereo pan and 8-voice stealing. */
  playPluck(options: PluckSoundOptions): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    const startTime = ctx.currentTime + (options.delayMs ?? 0) / CONFIG.smoothing.msPerSecond;
    this.voices = this.voices.filter((v) => v.stopAt > startTime);
    while (this.voices.length >= CONFIG.audio.maxPolyphony) {
      this.voices.shift()?.steal(startTime);
    }
    this.voices.push(
      triggerPluckVoice(ctx, bus, startTime, options.lengthNorm, options.pan, options.speed),
    );
  }

  /** Set peak continuous low drone gain live (`[0, maxDroneGain]`). */
  setDroneGain(gain: number): void {
    this.maxDroneGain = Math.max(0, gain);
  }

  /** Modulate the continuous ~135 Hz + octave drone according to total scene line energy. */
  updateDrone(totalLineEnergy: number): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    this.ensureDrone(ctx, bus);
    const norm = clampUnit(totalLineEnergy / DRONE_ENERGY_NORM_DIV);
    const target =
      CONFIG.audio.droneIdleGain +
      Math.max(0, this.maxDroneGain - CONFIG.audio.droneIdleGain) * norm;
    this.rampDroneTo(target);
  }

  /** Play a ~1 s rising filtered-noise sweep when many crossings energize at once. */
  playSparkSweep(nowMs: number = performance.now()): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx || nowMs - this.lastSparkSweepMs < CONFIG.audio.sparkSweepCooldownMs) {
      return;
    }
    this.lastSparkSweepMs = nowMs;
    triggerSparkSweep(ctx, bus, this.getNoiseBuffer(ctx));
  }

  /** Stop sustained oscillators cleanly on teardown. */
  dispose(): void {
    const ctx = this.engine.getContext();
    const now = ctx ? ctx.currentTime : 0;
    for (const voice of this.voices) {
      voice.steal(now);
    }
    this.voices = [];
    this.stretchOsc?.stop();
    this.droneOscRoot?.stop();
    this.droneOscOct?.stop();
    this.stretchOsc = null;
    this.stretchGain = null;
    this.droneOscRoot = null;
    this.droneOscOct = null;
    this.droneGain = null;
  }

  private activeBus(): AudioNode | null {
    return this.enabled && this.engine.isReady() ? this.engine.getOutputBus() : null;
  }

  private ensureDrone(ctx: AudioContext, bus: AudioNode): void {
    if (this.droneOscRoot && this.droneOscOct && this.droneGain) {
      return;
    }
    const now = ctx.currentTime;
    const root = ctx.createOscillator();
    root.type = 'triangle';
    root.frequency.setValueAtTime(CONFIG.audio.rootNoteHz, now);

    const oct = ctx.createOscillator();
    oct.type = 'sine';
    oct.frequency.setValueAtTime(CONFIG.audio.rootNoteHz * 2, now);
    const octMix = ctx.createGain();
    octMix.gain.value = DRONE_OCTAVE_GAIN;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(DRONE_LP_HZ, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);

    root.connect(lp);
    oct.connect(octMix);
    octMix.connect(lp);
    lp.connect(gain);
    gain.connect(bus);
    root.start(now);
    oct.start(now);

    this.droneOscRoot = root;
    this.droneOscOct = oct;
    this.droneGain = gain;
  }

  private rampDroneTo(target: number): void {
    const ctx = this.engine.getContext();
    if (ctx && this.droneGain) {
      this.droneGain.gain.setTargetAtTime(target, ctx.currentTime, CONFIG.audio.droneSmoothSeconds);
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }
}

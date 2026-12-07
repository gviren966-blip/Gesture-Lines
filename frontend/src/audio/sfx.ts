import type { AudioEngine } from '@/audio/audioEngine';
import { pluckDecaySecondsForFreq, renderPluckBuffer } from '@/audio/karplusStrong';
import {
  createDroneVoice,
  createStretchVoice,
  triggerGuitarPluckVoice,
  xToStereoPan,
  type ActiveVoice,
  type SustainedVoiceHandle,
} from '@/audio/synthVoices';
import { snapLengthToGuitarScaleHz, type GuitarNoteAssignment } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';

export { xToStereoPan };

/** Options for triggering a single Karplus-Strong guitar pluck voice. */
export interface PluckSoundOptions {
  readonly note: GuitarNoteAssignment;
  readonly positionAlongLine: number;
  readonly pan: number;
  readonly strength: number;
  readonly delayMs?: number;
}

const DRONE_ENERGY_NORM_DIV = 3;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function hashNoteSeed(note: GuitarNoteAssignment): number {
  return (note.stringIndex + 1) * 7919 + (note.fret + 1) * 104729;
}

/**
 * Guitar-tuned Web Audio sound generator with lazily pre-rendered Karplus-Strong
 * `(string, fret)` buffers, quietest-voice stealing (cap 8), soft sine+triangle
 * quantized stretch glide, and pure E2 + B2 sine drone.
 */
export class SoundEffects {
  private readonly engine: AudioEngine;
  private enabled: boolean = CONFIG.audio.enableSfx;
  private readonly bufferCache = new Map<string, AudioBuffer>();
  private cachedSampleRate = 0;
  private voices: ActiveVoice[] = [];
  private stretchVoice: SustainedVoiceHandle | null = null;
  private droneVoice: SustainedVoiceHandle | null = null;
  private maxDroneGain: number = CONFIG.audio.droneGain;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Enable or disable SFX, immediately stopping voices, drone, and reverb when disabled. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    (this.engine as { setSfxMuted?: (m: boolean) => void }).setSfxMuted?.(!enabled);
    if (!enabled) {
      this.stopAllVoices();
    }
  }

  /** Snap the quiet sine+triangle stretch tone onto E minor pentatonic with ~60 ms portamento. */
  updateStretchTone(lengthNorm: number, speedNormPerSec = 0): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    const targetHz = snapLengthToGuitarScaleHz(lengthNorm);
    this.stretchVoice ??= createStretchVoice(ctx, bus, targetHz);
    const speedFactor =
      0.25 + 0.75 * clampUnit(speedNormPerSec / CONFIG.lines.liveSpeedScaleNormPerSec);
    this.stretchVoice.setTarget(
      ctx.currentTime,
      targetHz,
      CONFIG.audio.stretchToneGain * speedFactor,
      CONFIG.audio.stretchSmoothSeconds,
    );
  }

  /** Smoothly fade down the stretch tone when stretching ends or cancels. */
  stopStretchTone(): void {
    const ctx = this.engine.getContext();
    if (ctx && this.stretchVoice) {
      this.stretchVoice.setGain(ctx.currentTime, 0, CONFIG.audio.stretchSmoothSeconds);
    }
  }

  /** Softly pluck a newly committed line's permanently assigned guitar string. */
  playCommitPluck(note: GuitarNoteAssignment, pan: number): void {
    this.playPluck({
      note,
      positionAlongLine: 0.35,
      pan,
      strength: CONFIG.audio.commitPluckStrength,
    });
  }

  /** Play a cached Karplus-Strong guitar note with quietest-voice stealing past 8 voices. */
  playPluck(options: PluckSoundOptions): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    const startTime = ctx.currentTime + (options.delayMs ?? 0) / CONFIG.smoothing.msPerSecond;
    this.voices = this.voices.filter((v) => v.stopAt > startTime);

    while (this.voices.length >= CONFIG.audio.maxPolyphony) {
      const quietIdx = this.findQuietestVoiceIndex(startTime);
      const [stolen] = this.voices.splice(quietIdx, 1);
      stolen?.steal(startTime);
    }

    const decaySeconds = pluckDecaySecondsForFreq(options.note.frequencyHz);
    const buffer = this.getOrRenderStringBuffer(ctx, options.note, decaySeconds);
    this.voices.push(
      triggerGuitarPluckVoice(
        ctx,
        bus,
        buffer,
        startTime,
        options.strength,
        options.positionAlongLine,
        options.pan,
        decaySeconds,
      ),
    );
  }

  /** Set peak continuous low drone gain live (`[0, maxDroneGain]`). */
  setDroneGain(gain: number): void {
    this.maxDroneGain = Math.max(0, gain);
  }

  /** Modulate the pure E2 + B2 sine drone according to total scene line energy. */
  updateDrone(totalLineEnergy: number): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    this.droneVoice ??= createDroneVoice(ctx, bus);
    const norm = clampUnit(totalLineEnergy / DRONE_ENERGY_NORM_DIV);
    const target =
      CONFIG.audio.droneIdleGain +
      Math.max(0, this.maxDroneGain - CONFIG.audio.droneIdleGain) * norm;
    this.droneVoice.setGain(ctx.currentTime, target, CONFIG.audio.droneSmoothSeconds);
  }

  /** Stop and disconnect all active voices, stretch tone, and continuous drone nodes. */
  stopAllVoices(): void {
    const ctx = this.engine.getContext();
    const now = ctx ? ctx.currentTime : 0;
    for (const voice of this.voices) {
      voice.steal(now);
      voice.disposeNow();
    }
    this.voices = [];
    this.stretchVoice?.dispose();
    this.stretchVoice = null;
    this.droneVoice?.dispose();
    this.droneVoice = null;
  }

  /** Stop sustained oscillators and clear cached KS buffers on unmount teardown. */
  dispose(): void {
    this.stopAllVoices();
    this.bufferCache.clear();
    this.cachedSampleRate = 0;
  }

  private activeBus(): AudioNode | null {
    return this.enabled && this.engine.isReady() ? this.engine.getOutputBus() : null;
  }

  private findQuietestVoiceIndex(atTime: number): number {
    let bestIdx = 0;
    let lowestGain = Infinity;
    for (let i = 0; i < this.voices.length; i += 1) {
      const voice = this.voices[i];
      if (!voice) {
        continue;
      }
      const g = voice.estimatedGainAt(atTime);
      if (g < lowestGain) {
        lowestGain = g;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  private getOrRenderStringBuffer(
    ctx: AudioContext,
    note: GuitarNoteAssignment,
    decaySeconds: number,
  ): AudioBuffer {
    if (this.cachedSampleRate !== ctx.sampleRate) {
      this.bufferCache.clear();
      this.cachedSampleRate = ctx.sampleRate;
    }
    const key = `${String(note.stringIndex)}:${String(note.fret)}`;
    const cached = this.bufferCache.get(key);
    if (cached) {
      return cached;
    }
    const samples = renderPluckBuffer(
      note.frequencyHz,
      ctx.sampleRate,
      decaySeconds,
      CONFIG.audio.ksDamping,
      CONFIG.audio.ksPickPosition,
      hashNoteSeed(note),
    );
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.bufferCache.set(key, buffer);
    return buffer;
  }
}

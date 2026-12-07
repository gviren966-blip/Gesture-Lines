import type { AudioEngine } from '@/audio/audioEngine';
import { GuitarBufferCache } from '@/audio/bufferCache';
import { pluckDecaySecondsForFreq } from '@/audio/karplusStrong';
import {
  createDroneVoice,
  createStretchVoice,
  triggerSparkRiser,
  type SustainedVoiceHandle,
} from '@/audio/sustainedVoices';
import { triggerGuitarPluckVoice, xToStereoPan, type ActiveVoice } from '@/audio/synthVoices';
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
const SOUND_CHECK_STEP_MS = 260;
const SOUND_CHECK_STRUM_START_MS = 1910;
const SOUND_CHECK_CHORD_START_MS = 2680;
const SOUND_CHECK_CHORD_STAGGER_MS = 8;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Guitar-tuned Web Audio controller orchestrating idle-cached KS buffers (`GuitarBufferCache`),
 * quietest-voice stealing (cap 10, 5 ms fade), 3×3 sine drone, stretch vibrato, spark riser,
 * and dev Sound Check sequence.
 */
export class SoundEffects {
  private readonly engine: AudioEngine;
  private readonly cache = new GuitarBufferCache();
  private enabled: boolean = CONFIG.audio.enableSfx;
  private voices: ActiveVoice[] = [];
  private noiseBuffer: AudioBuffer | null = null;
  private stretchVoice: SustainedVoiceHandle | null = null;
  private droneVoice: SustainedVoiceHandle | null = null;
  private maxDroneGain: number = CONFIG.audio.droneGain;
  private lastSparkRiserMs = -Infinity;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Enable or disable SFX cleanly with `setTargetAtTime` fades and immediate voice release. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    (this.engine as { setSfxMuted?: (m: boolean) => void }).setSfxMuted?.(!enabled);
    if (!enabled) {
      this.stopAllVoices();
    }
  }

  /** Lazily pre-render soft/hard round-robin guitar buffers during idle time after first click. */
  warmCacheInIdle(): void {
    this.cache.warmInIdle(() => this.engine.getContext());
  }

  /** Snap the quiet sine+triangle stretch tone onto E minor pentatonic with vibrato and portamento. */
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

  /** Play a cached soft/hard crossfaded round-robin Karplus-Strong note and duck the drone. */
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

    const rr = this.cache.nextRoundRobin(options.note);
    const decaySeconds = pluckDecaySecondsForFreq(options.note.frequencyHz);
    const softBuf = this.cache.getOrRender(ctx, options.note, 'soft', rr, decaySeconds);
    const hardBuf = this.cache.getOrRender(ctx, options.note, 'hard', rr, decaySeconds);
    (this.engine as { duckDrone?: () => void }).duckDrone?.();

    this.voices.push(
      triggerGuitarPluckVoice(
        ctx,
        bus,
        softBuf,
        hardBuf,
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

  /** Modulate the 3×3 sine drone fading in over ~2 s and swelling subtly with scene energy. */
  updateDrone(totalLineEnergy: number): void {
    const bus = this.activeDroneBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx) {
      return;
    }
    const isNew = this.droneVoice === null;
    this.droneVoice ??= createDroneVoice(ctx, bus);
    const norm = clampUnit(totalLineEnergy / DRONE_ENERGY_NORM_DIV);
    const target =
      CONFIG.audio.droneIdleGain +
      Math.max(0, this.maxDroneGain - CONFIG.audio.droneIdleGain) * norm;
    const tau = isNew ? CONFIG.audio.droneFadeInSeconds : CONFIG.audio.droneSmoothSeconds;
    this.droneVoice.setGain(ctx.currentTime, target, tau);
  }

  /** Trigger a very quiet ~1 s filtered-noise + sine spark-burst riser when crossings glow. */
  playSparkRiser(nowMs: number = performance.now()): void {
    const bus = this.activeBus();
    const ctx = this.engine.getContext();
    if (!bus || !ctx || nowMs - this.lastSparkRiserMs < CONFIG.audio.sparkRiserCooldownMs) {
      return;
    }
    this.lastSparkRiserMs = nowMs;
    triggerSparkRiser(ctx, bus, this.getNoiseBuffer(ctx));
  }

  /** Dev audition helper: plays open E2..E4 strings, then a strum, then a chord cleanly. */
  playSoundCheck(): void {
    const notes: GuitarNoteAssignment[] = CONFIG.audio.strings.map((hz, stringIndex) => ({
      stringIndex,
      fret: 0,
      frequencyHz: hz,
      midi: Math.round(69 + 12 * Math.log2(hz / 440)),
    }));
    const count = notes.length;
    notes.forEach((note, idx) => {
      const pan = -0.6 + (1.2 * idx) / Math.max(1, count - 1);
      this.playPluck({
        note,
        positionAlongLine: 0.3,
        pan,
        strength: 0.68,
        delayMs: idx * SOUND_CHECK_STEP_MS,
      });
      this.playPluck({
        note,
        positionAlongLine: 0.22,
        pan,
        strength: 0.78,
        delayMs: SOUND_CHECK_STRUM_START_MS + idx * CONFIG.audio.strumStaggerMs,
      });
      this.playPluck({
        note,
        positionAlongLine: 0.42,
        pan,
        strength: 0.62,
        delayMs: SOUND_CHECK_CHORD_START_MS + idx * SOUND_CHECK_CHORD_STAGGER_MS,
      });
    });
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

  /** Stop sustained oscillators, cancel idle pre-rendering, and clear cached buffers on teardown. */
  dispose(): void {
    this.stopAllVoices();
    this.cache.clear();
    this.noiseBuffer = null;
  }

  private activeBus(): AudioNode | null {
    return this.enabled && this.engine.isReady() ? this.engine.getOutputBus() : null;
  }

  private activeDroneBus(): AudioNode | null {
    if (!this.enabled || !this.engine.isReady()) {
      return null;
    }
    const getter = (this.engine as { getDroneBus?: () => AudioNode | null }).getDroneBus;
    return getter ? getter.call(this.engine) : this.engine.getOutputBus();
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

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }
}

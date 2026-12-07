import { CONFIG } from '@/core/config';

const COMPRESSOR_KNEE_DB = 10;
const COMPRESSOR_ATTACK_S = 0.003;
const COMPRESSOR_RELEASE_S = 0.15;
const REVERB_CHANNELS = 2;
const REVERB_DECAY_POWER = 2.4;

function buildImpulseResponse(ctx: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(REVERB_CHANNELS, length, ctx.sampleRate);
  for (let ch = 0; ch < REVERB_CHANNELS; ch += 1) {
    const channel = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      const env = Math.pow(1 - i / length, REVERB_DECAY_POWER);
      channel[i] = (Math.random() * 2 - 1) * env;
    }
  }
  return buffer;
}

/**
 * Single shared Web Audio engine managing the `AudioContext`, master gain,
 * limiter/compressor, procedural reverb send, autoplay `resume()`, and cleanup.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private convolver: ConvolverNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private recordMicSource: MediaStreamAudioSourceNode | null = null;
  private volume: number = CONFIG.audio.masterGain;
  private reverbMix: number = CONFIG.audio.reverbMix;

  /** Return true once the AudioContext has been initialized and resumed. */
  isReady(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Return the underlying `AudioContext` if initialized, without creating one before a click. */
  getContext(): AudioContext | null {
    return this.ctx;
  }

  /** Return the dry synth bus node (or null if audio has not been started yet). */
  getOutputBus(): AudioNode | null {
    return this.dryBus;
  }

  /** Return the master `AudioNode` for connecting direct dry sources such as media elements. */
  getMasterInput(): AudioNode | null {
    return this.compressor;
  }

  /**
   * Lazily create (on first user gesture) and resume the shared `AudioContext`.
   * Safe to call repeatedly across user clicks.
   */
  async resume(): Promise<AudioContext | null> {
    if (typeof window === 'undefined') {
      return null;
    }
    const AudioCtx = window.AudioContext;
    if (typeof AudioCtx !== 'function') {
      return null;
    }

    if (!this.ctx) {
      this.initGraph(new AudioCtx());
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  /** Smoothly adjust master output gain in `[0, 1]`. */
  setMasterVolume(gain: number): void {
    this.volume = Math.max(0, Math.min(1, gain));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /** Smoothly adjust procedural reverb wet send mix in `[0, 1]`. */
  setReverbMix(mix: number): void {
    this.reverbMix = Math.max(0, Math.min(1, mix));
    if (this.ctx && this.wetGain) {
      this.wetGain.gain.setTargetAtTime(
        this.reverbMix,
        this.ctx.currentTime,
        CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /**
   * Tap the master bus AFTER reverb and limiter, optionally mixing a live mic stream
   * into the same MediaStreamAudioDestinationNode without routing mic to speakers.
   */
  acquireRecordingAudioStream(micStream: MediaStream | null = null): MediaStream | null {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain) {
      return null;
    }
    if (!this.recordDest && typeof ctx.createMediaStreamDestination === 'function') {
      this.recordDest = ctx.createMediaStreamDestination();
      this.masterGain.connect(this.recordDest);
    }
    this.releaseRecordingMicSource();
    if (this.recordDest && micStream && micStream.getAudioTracks().length > 0) {
      this.recordMicSource = ctx.createMediaStreamSource(micStream);
      this.recordMicSource.connect(this.recordDest);
    }
    return this.recordDest?.stream ?? null;
  }

  /** Disconnect any temporary live-mic tap attached to the recording destination. */
  releaseRecordingMicSource(): void {
    this.recordMicSource?.disconnect();
    this.recordMicSource = null;
  }

  /** Disconnect all audio nodes and close the shared `AudioContext`. */
  dispose(): void {
    if (!this.ctx) {
      return;
    }
    this.releaseRecordingMicSource();
    this.recordDest?.disconnect();
    this.dryBus?.disconnect();
    this.wetGain?.disconnect();
    this.convolver?.disconnect();
    this.compressor?.disconnect();
    this.masterGain?.disconnect();
    void this.ctx.close();

    this.ctx = null;
    this.masterGain = null;
    this.dryBus = null;
    this.wetGain = null;
    this.compressor = null;
    this.convolver = null;
    this.recordDest = null;
  }

  private initGraph(ctx: AudioContext): void {
    const dryBus = ctx.createGain();
    const wetGain = ctx.createGain();
    const convolver = ctx.createConvolver();
    const compressor = ctx.createDynamicsCompressor();
    const masterGain = ctx.createGain();

    wetGain.gain.value = this.reverbMix;
    convolver.buffer = buildImpulseResponse(ctx, CONFIG.audio.reverbSeconds);

    compressor.threshold.value = CONFIG.audio.compressorThresholdDb;
    compressor.knee.value = COMPRESSOR_KNEE_DB;
    compressor.ratio.value = CONFIG.audio.compressorRatio;
    compressor.attack.value = COMPRESSOR_ATTACK_S;
    compressor.release.value = COMPRESSOR_RELEASE_S;

    masterGain.gain.value = this.volume;

    dryBus.connect(compressor);
    dryBus.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.ctx = ctx;
    this.dryBus = dryBus;
    this.wetGain = wetGain;
    this.convolver = convolver;
    this.compressor = compressor;
    this.masterGain = masterGain;
  }
}

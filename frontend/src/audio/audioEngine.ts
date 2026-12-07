import { CONFIG } from '@/core/config';

const COMPRESSOR_KNEE_DB = 10;
const COMPRESSOR_ATTACK_S = 0.003;
const COMPRESSOR_RELEASE_S = 0.15;
const REVERB_CHANNELS = 2;
const REVERB_DECAY_POWER = 2.4;
const BODY_LOW_HZ = 100;
const BODY_HIGH_HZ = 200;
const BODY_FILTER_Q = 2;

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
 * Single shared Web Audio engine managing the `AudioContext`, acoustic-body peaking filters
 * (~100 Hz & ~200 Hz, +3 dB, Q 2) before reverb, procedural reverb send, compressor/limiter,
 * master gain, post-reverb/post-limiter recording tap, and clean teardown.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bodyLow: BiquadFilterNode | null = null;
  private bodyHigh: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private convolver: ConvolverNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private recordMicSource: MediaStreamAudioSourceNode | null = null;
  private volume: number = CONFIG.audio.masterGain;
  private reverbMix: number = CONFIG.audio.reverbMix;
  private sfxMuted = false;
  private suspendedForHidden = false;

  /** Return true once the AudioContext has been initialized and resumed. */
  isReady(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Return the underlying `AudioContext` if initialized, without creating one before a click. */
  getContext(): AudioContext | null {
    return this.ctx;
  }

  /** Return the synth bus node feeding acoustic-body EQ, reverb, and limiter. */
  getOutputBus(): AudioNode | null {
    return this.dryBus;
  }

  /** Return the compressor node for connecting direct dry sources such as media elements. */
  getMasterInput(): AudioNode | null {
    return this.compressor;
  }

  /** Lazily create (on first user gesture) and resume the shared `AudioContext`. */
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
    this.suspendedForHidden = false;
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  /** Mute or unmute dry+wet SFX buses immediately (also silences active reverb tails). */
  setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    if (this.ctx && this.sfxBus) {
      const now = this.ctx.currentTime;
      (this.sfxBus.gain as { cancelScheduledValues?: (t: number) => void }).cancelScheduledValues?.(
        now,
      );
      this.sfxBus.gain.setTargetAtTime(
        muted ? 0 : 1,
        now,
        muted ? 0.004 : CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /** Suspend audio output while the browser tab is hidden. */
  async suspendForHidden(): Promise<void> {
    if (!this.ctx || this.ctx.state !== 'running' || typeof this.ctx.suspend !== 'function') {
      return;
    }
    this.suspendedForHidden = true;
    await this.ctx.suspend();
  }

  /** Resume audio output when returning to a previously running visible tab. */
  async resumeFromVisible(): Promise<void> {
    if (!this.suspendedForHidden || !this.ctx || typeof this.ctx.resume !== 'function') {
      return;
    }
    this.suspendedForHidden = false;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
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
    this.bodyLow?.disconnect();
    this.bodyHigh?.disconnect();
    this.wetGain?.disconnect();
    this.convolver?.disconnect();
    this.sfxBus?.disconnect();
    this.compressor?.disconnect();
    this.masterGain?.disconnect();
    void this.ctx.close();

    this.ctx = null;
    this.masterGain = null;
    this.dryBus = null;
    this.bodyLow = null;
    this.bodyHigh = null;
    this.wetGain = null;
    this.sfxBus = null;
    this.compressor = null;
    this.convolver = null;
    this.recordDest = null;
    this.suspendedForHidden = false;
  }

  private initGraph(ctx: AudioContext): void {
    const dryBus = ctx.createGain();
    const wetGain = ctx.createGain();
    const sfxBus = ctx.createGain();
    const convolver = ctx.createConvolver();
    const compressor = ctx.createDynamicsCompressor();
    const masterGain = ctx.createGain();

    wetGain.gain.value = this.reverbMix;
    sfxBus.gain.value = this.sfxMuted ? 0 : 1;
    convolver.buffer = buildImpulseResponse(ctx, CONFIG.audio.reverbSeconds);

    compressor.threshold.value = CONFIG.audio.compressorThresholdDb;
    compressor.knee.value = COMPRESSOR_KNEE_DB;
    compressor.ratio.value = CONFIG.audio.compressorRatio;
    compressor.attack.value = COMPRESSOR_ATTACK_S;
    compressor.release.value = COMPRESSOR_RELEASE_S;
    masterGain.gain.value = this.volume;

    // Warm acoustic guitar body resonance (~100 Hz and ~200 Hz, +3 dB, Q 2) before reverb split.
    let preReverbOut: AudioNode = dryBus;
    if (typeof ctx.createBiquadFilter === 'function') {
      const low = ctx.createBiquadFilter();
      low.type = 'peaking';
      low.frequency.value = BODY_LOW_HZ;
      low.Q.value = BODY_FILTER_Q;
      low.gain.value = CONFIG.audio.bodyGainDb;

      const high = ctx.createBiquadFilter();
      high.type = 'peaking';
      high.frequency.value = BODY_HIGH_HZ;
      high.Q.value = BODY_FILTER_Q;
      high.gain.value = CONFIG.audio.bodyGainDb;

      dryBus.connect(low);
      low.connect(high);
      preReverbOut = high;
      this.bodyLow = low;
      this.bodyHigh = high;
    }

    preReverbOut.connect(sfxBus);
    preReverbOut.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(sfxBus);
    sfxBus.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.ctx = ctx;
    this.dryBus = dryBus;
    this.wetGain = wetGain;
    this.sfxBus = sfxBus;
    this.convolver = convolver;
    this.compressor = compressor;
    this.masterGain = masterGain;
  }
}

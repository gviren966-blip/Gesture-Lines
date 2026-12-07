import { buildMasterAudioGraph, type MasterAudioGraph } from '@/audio/audioGraph';
import { CONFIG } from '@/core/config';

const DUCK_ATTACK_TAU_S = 0.012;
const DUCK_RELEASE_TAU_S = 0.085;
const MUTE_FADE_TAU_S = 0.005;

/**
 * Single shared Web Audio engine managing the `AudioContext`, master acoustic mix graph,
 * transient drone ducking, autoplay `resume()`, hidden-tab suspension, recorder tap, and cleanup.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private graph: MasterAudioGraph | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private recordMicSource: MediaStreamAudioSourceNode | null = null;
  private volume: number = CONFIG.audio.masterGain;
  private bodyMix: number = CONFIG.audio.bodyMix;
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

  /** Return the voice bus node feeding HPF, body convolver, EQ, Haas reverb, and limiter. */
  getOutputBus(): AudioNode | null {
    return this.graph?.voiceBus ?? null;
  }

  /** Return the ducked bus node dedicated to the continuous drone layer. */
  getDroneBus(): AudioNode | null {
    return this.graph?.droneDuckGain ?? this.graph?.voiceBus ?? null;
  }

  /** Return the final limiter input node for connecting direct external media sources. */
  getMasterInput(): AudioNode | null {
    return this.graph?.limiter ?? null;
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
      this.ctx = new AudioCtx();
      this.graph = buildMasterAudioGraph(this.ctx, this.volume, this.bodyMix, this.reverbMix);
      if (this.sfxMuted) {
        this.graph.sfxMuteGain.gain.setValueAtTime(0, this.ctx.currentTime);
      }
    }
    this.suspendedForHidden = false;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  /** Smoothly duck the drone by `duckDb` for `duckHoldSeconds` on each plucked note. */
  duckDrone(): void {
    if (!this.ctx || !this.graph) {
      return;
    }
    const now = this.ctx.currentTime;
    const gainParam = this.graph.droneDuckGain.gain;
    const duckLinear = Math.pow(10, -Math.abs(CONFIG.audio.duckDb) / 20);
    (gainParam as { cancelScheduledValues?: (t: number) => void }).cancelScheduledValues?.(now);
    gainParam.setTargetAtTime(duckLinear, now, DUCK_ATTACK_TAU_S);
    gainParam.setTargetAtTime(1, now + CONFIG.audio.duckHoldSeconds, DUCK_RELEASE_TAU_S);
  }

  /** Mute or unmute all synth buses smoothly via `setTargetAtTime` (silencing reverb tails). */
  setSfxMuted(muted: boolean): void {
    this.sfxMuted = muted;
    if (this.ctx && this.graph) {
      const now = this.ctx.currentTime;
      const gainParam = this.graph.sfxMuteGain.gain;
      (gainParam as { cancelScheduledValues?: (t: number) => void }).cancelScheduledValues?.(now);
      gainParam.setTargetAtTime(
        muted ? 0 : 1,
        now,
        muted ? MUTE_FADE_TAU_S : CONFIG.audio.stretchSmoothSeconds,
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
    if (this.ctx && this.graph) {
      this.graph.masterGain.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /** Smoothly adjust parallel body resonance wet mix in `[0, 1]`. */
  setBodyMix(mix: number): void {
    this.bodyMix = Math.max(0, Math.min(1, mix));
    if (this.ctx && this.graph) {
      this.graph.bodyWetGain.gain.setTargetAtTime(
        this.bodyMix,
        this.ctx.currentTime,
        CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /** Smoothly adjust parallel room reverb wet send mix in `[0, 1]`. */
  setReverbMix(mix: number): void {
    this.reverbMix = Math.max(0, Math.min(1, mix));
    if (this.ctx && this.graph) {
      this.graph.reverbWetGain.gain.setTargetAtTime(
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
    if (!ctx || !this.graph) {
      return null;
    }
    if (!this.recordDest && typeof ctx.createMediaStreamDestination === 'function') {
      this.recordDest = ctx.createMediaStreamDestination();
      this.graph.masterGain.connect(this.recordDest);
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
    this.graph?.dispose();
    void this.ctx.close();

    this.ctx = null;
    this.graph = null;
    this.recordDest = null;
    this.suspendedForHidden = false;
  }
}

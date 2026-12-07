import { CONFIG } from '@/core/config';
import type { AudioEngine } from '@/audio/audioEngine';

/** Compute normalized `[0, 1]` RMS level from time-domain audio samples. */
export function computeNormalizedRms(samples: Float32Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const val = samples[i] ?? 0;
    sumSq += val * val;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return Math.max(0, Math.min(1, rms * CONFIG.audio.micRmsGain));
}

/** Apply fast-attack, slower-release smoothing to an audio meter level in `[0, 1]`. */
export function smoothMicLevel(
  previous: number,
  target: number,
  attackAlpha: number = CONFIG.audio.micAttackAlpha,
  releaseAlpha: number = CONFIG.audio.micReleaseAlpha,
): number {
  const alpha = target > previous ? attackAlpha : releaseAlpha;
  return Math.max(0, Math.min(1, previous + (target - previous) * alpha));
}

/**
 * Web Audio analyser producing a smoothed `[0, 1]` RMS level from either a live
 * `MediaStream` (microphone) or a `<video>` element (`MediaElementAudioSourceNode`)
 * with independent speaker muting.
 */
export class MicAnalyser {
  private readonly engine: AudioEngine;
  private readonly mediaElementSources = new WeakMap<
    HTMLMediaElement,
    MediaElementAudioSourceNode
  >();
  private analyser: AnalyserNode | null = null;
  private sampleBuffer: Float32Array<ArrayBuffer> = new Float32Array(CONFIG.audio.analyserFftSize);
  private streamSource: MediaStreamAudioSourceNode | null = null;
  private activeMediaSource: MediaElementAudioSourceNode | null = null;
  private speakerGain: GainNode | null = null;
  private currentLevel = 0;
  private active = false;

  constructor(engine: AudioEngine) {
    this.engine = engine;
  }

  /** Route a live microphone `MediaStream` into the analyser (never routed to speakers). */
  attachStream(stream: MediaStream): void {
    const ctx = this.engine.getContext();
    if (!ctx) {
      return;
    }
    this.detach();
    const analyser = this.ensureAnalyser(ctx);
    const src = ctx.createMediaStreamSource(stream);
    src.connect(analyser);
    this.streamSource = src;
    this.active = true;
  }

  /**
   * Route a `<video>` element's audio track through the analyser and a speaker gain node
   * so file audio can be muted from speakers while remaining reactive.
   */
  attachMediaElement(mediaElement: HTMLMediaElement, muteSpeakers: boolean): void {
    const ctx = this.engine.getContext();
    if (!ctx) {
      return;
    }
    this.detach();
    const analyser = this.ensureAnalyser(ctx);
    let src = this.mediaElementSources.get(mediaElement);
    if (!src) {
      src = ctx.createMediaElementSource(mediaElement);
      this.mediaElementSources.set(mediaElement, src);
    }

    const speakerGain = ctx.createGain();
    speakerGain.gain.value = muteSpeakers ? 0 : 1;
    src.connect(analyser);
    src.connect(speakerGain);
    speakerGain.connect(ctx.destination);

    this.activeMediaSource = src;
    this.speakerGain = speakerGain;
    this.active = true;
  }

  /** Mute or unmute file audio speaker playback without interrupting analysis. */
  setSpeakerMuted(muted: boolean): void {
    const ctx = this.engine.getContext();
    if (ctx && this.speakerGain) {
      this.speakerGain.gain.setTargetAtTime(
        muted ? 0 : 1,
        ctx.currentTime,
        CONFIG.audio.stretchSmoothSeconds,
      );
    }
  }

  /** Sample the current smoothed `[0, 1]` RMS level without allocating buffers. */
  sample(): number {
    if (!this.active || !this.analyser) {
      this.currentLevel = smoothMicLevel(this.currentLevel, 0);
      return this.currentLevel;
    }
    this.analyser.getFloatTimeDomainData(this.sampleBuffer);
    const rms = computeNormalizedRms(this.sampleBuffer);
    this.currentLevel = smoothMicLevel(this.currentLevel, rms);
    return this.currentLevel;
  }

  /** Disconnect active input nodes while preserving cached `MediaElementAudioSourceNode`. */
  detach(): void {
    this.streamSource?.disconnect();
    this.streamSource = null;
    this.activeMediaSource?.disconnect();
    this.activeMediaSource = null;
    this.speakerGain?.disconnect();
    this.speakerGain = null;
    this.active = false;
  }

  /** Clean up analyser resources. */
  dispose(): void {
    this.detach();
    this.analyser?.disconnect();
    this.analyser = null;
    this.currentLevel = 0;
  }

  private ensureAnalyser(ctx: AudioContext): AnalyserNode {
    if (this.analyser) {
      return this.analyser;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = CONFIG.audio.analyserFftSize;
    this.sampleBuffer = new Float32Array(analyser.fftSize);
    this.analyser = analyser;
    return analyser;
  }
}

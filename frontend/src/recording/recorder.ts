import { CONFIG } from '@/core/config';

/** Finalized media clip returned when `StageRecorder.stop()` completes. */
export interface RecordedClip {
  readonly blob: Blob;
  readonly mimeType: string;
  readonly durationSeconds: number;
  readonly createdAtMs: number;
}

/** Options required to start recording the stage video + overlay + audio mix. */
export interface StageRecorderStartOptions {
  readonly video: HTMLVideoElement;
  readonly overlayCanvas: HTMLCanvasElement;
  readonly audioStream?: MediaStream | null;
  readonly onError?: (message: string) => void;
}

const COMPOSITE_BG = '#090c12';

/** Feature-detect whether MediaRecorder + canvas.captureStream are available in this browser. */
export function isStageRecordingSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function'
  );
}

/** Feature-detect the best supported `MediaRecorder` MIME type in priority order. */
export function selectSupportedRecordingMime(isTypeSupported?: (mime: string) => boolean): string {
  const checker =
    isTypeSupported ??
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (mime: string) => MediaRecorder.isTypeSupported(mime)
      : null);
  if (!checker) {
    return '';
  }
  for (const candidate of CONFIG.recording.mimeCandidates) {
    if (checker(candidate)) {
      return candidate;
    }
  }
  return '';
}

/** Choose a safe container extension matching a recording MIME type. */
export function recordingExtensionForMime(mimeType: string): 'mp4' | 'webm' {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

function resolveCompositeSize(
  video: HTMLVideoElement,
  overlayCanvas: HTMLCanvasElement,
): { width: number; height: number } {
  const rawW =
    video.videoWidth > 0
      ? video.videoWidth
      : Math.max(CONFIG.camera.width, overlayCanvas.clientWidth || CONFIG.camera.width);
  const rawH =
    video.videoHeight > 0
      ? video.videoHeight
      : Math.max(CONFIG.camera.height, overlayCanvas.clientHeight || CONFIG.camera.height);
  const scale = Math.min(
    1,
    CONFIG.recording.maxCompositeWidth / rawW,
    CONFIG.recording.maxCompositeHeight / rawH,
  );
  // Force even pixel dimensions so VP8/VP9/H.264 media encoders accept the canvas stream.
  const width = Math.max(2, Math.round(rawW * scale) & ~1);
  const height = Math.max(2, Math.round(rawH * scale) & ~1);
  return { width, height };
}

/**
 * Composite the mirrored `<video>` feed + overlay `<canvas>` onto an offscreen canvas
 * at `captureStream(30)` and record together with the mixed Web Audio stream.
 */
export class StageRecorder {
  private recorder: MediaRecorder | null = null;
  private compositeRaf = 0;
  private captureStream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private startedAtMs = 0;
  private activeMime = 'video/webm';

  /** Return true when a recording session is actively capturing frames. */
  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state !== 'inactive';
  }

  /** Start offscreen compositing and `MediaRecorder` capture. */
  start(options: StageRecorderStartOptions): void {
    if (typeof MediaRecorder === 'undefined') {
      throw new Error('MediaRecorder is not supported in this browser.');
    }
    this.cleanup();

    const { video, overlayCanvas, audioStream, onError } = options;
    const { width, height } = resolveCompositeSize(video, overlayCanvas);
    const offscreen = document.createElement('canvas');
    offscreen.width = width;
    offscreen.height = height;
    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D context for recording.');
    }

    const drawComposite = (): void => {
      ctx.fillStyle = COMPOSITE_BG;
      ctx.fillRect(0, 0, width, height);
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, width, height);
        ctx.restore();
      }
      if (overlayCanvas.width > 0 && overlayCanvas.height > 0) {
        ctx.drawImage(overlayCanvas, 0, 0, width, height);
      }
      this.compositeRaf = requestAnimationFrame(drawComposite);
    };
    drawComposite();

    const videoStream = offscreen.captureStream(CONFIG.recording.captureFps);
    this.captureStream = videoStream;
    const tracks: MediaStreamTrack[] = [
      ...videoStream.getVideoTracks(),
      ...(audioStream ? audioStream.getAudioTracks() : []),
    ];
    const combined = new MediaStream(tracks);

    const chosenMime = selectSupportedRecordingMime();
    const recorder = new MediaRecorder(combined, chosenMime ? { mimeType: chosenMime } : undefined);
    this.activeMime = recorder.mimeType || chosenMime || 'video/webm';
    this.chunks = [];
    this.startedAtMs = performance.now();

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };
    recorder.onerror = () => {
      this.cleanup();
      onError?.('Recording stopped unexpectedly due to a browser media error.');
    };

    this.recorder = recorder;
    recorder.start(CONFIG.recording.timesliceMs);
  }

  /** Stop capturing and resolve with the recorded `Blob`, MIME type, and duration. */
  stop(): Promise<RecordedClip> {
    const active = this.recorder;
    if (!active || active.state === 'inactive') {
      this.cleanup();
      return Promise.reject(new Error('No active recording to stop.'));
    }

    const durationSeconds = Math.max(
      0,
      (performance.now() - this.startedAtMs) / CONFIG.smoothing.msPerSecond,
    );
    const mimeType = this.activeMime;

    return new Promise<RecordedClip>((resolve) => {
      active.onstop = () => {
        const blob = new Blob(this.chunks, { type: mimeType });
        this.cleanup();
        resolve({
          blob,
          mimeType,
          durationSeconds,
          createdAtMs: Date.now(),
        });
      };
      active.stop();
    });
  }

  /** Abort and release offscreen capture resources. */
  cleanup(): void {
    if (this.compositeRaf !== 0) {
      cancelAnimationFrame(this.compositeRaf);
      this.compositeRaf = 0;
    }
    if (this.captureStream) {
      for (const track of this.captureStream.getTracks()) {
        track.stop();
      }
      this.captureStream = null;
    }
    this.recorder = null;
    this.chunks = [];
  }
}

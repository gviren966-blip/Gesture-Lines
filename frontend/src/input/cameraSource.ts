import { CONFIG } from '@/core/config';
import {
  InputErrorCode,
  type InputError,
  type InputErrorCallback,
  type InputSource,
} from '@/input/inputSource';

/**
 * Coordinate space: RAW unmirrored webcam video frames.
 * Visual mirroring is applied strictly at render time via CSS `scaleX(-1)`.
 */
export interface CameraSourceOptions {
  readonly video: HTMLVideoElement;
  readonly enableAudio: boolean;
  readonly mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
}

/** Map browser `getUserMedia` exceptions to friendly typed `InputError` values. */
export function classifyCameraError(error: unknown): InputError {
  const name = error instanceof Error ? error.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        code: InputErrorCode.PermissionDenied,
        message: 'Camera access was denied. Enable camera permissions in your browser and retry.',
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return {
        code: InputErrorCode.NoDevice,
        message: 'No compatible webcam was found. Connect a camera or use a video file instead.',
      };
    case 'NotReadableError':
    case 'AbortError':
    case 'TrackStartError':
      return {
        code: InputErrorCode.DeviceLost,
        message: 'Camera could not be started because it is busy or disconnected.',
      };
    default:
      return {
        code: InputErrorCode.Unknown,
        message:
          error instanceof Error && error.message
            ? error.message
            : 'An unexpected camera error occurred.',
      };
  }
}

/** Webcam `InputSource` backed by `navigator.mediaDevices.getUserMedia`. */
export class CameraSource implements InputSource {
  readonly kind = 'camera' as const;
  readonly video: HTMLVideoElement;
  private readonly enableAudio: boolean;
  private readonly mediaDevicesOverride: Pick<MediaDevices, 'getUserMedia'> | undefined;
  private readonly listeners = new Set<InputErrorCallback>();
  private stream: MediaStream | null = null;
  private trackEndedHandlers: Array<{ track: MediaStreamTrack; handler: () => void }> = [];

  constructor(options: CameraSourceOptions) {
    this.video = options.video;
    this.enableAudio = options.enableAudio;
    this.mediaDevicesOverride = options.mediaDevices;
  }

  /** Subscribe to camera failures and unexpected track disconnects. */
  onError(cb: InputErrorCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Return the active `MediaStream`, if running. */
  getStream(): MediaStream | null {
    return this.stream;
  }

  /** Request camera (and optional audio) permission and start playback. */
  async start(): Promise<void> {
    this.stop();

    const mediaDevices =
      this.mediaDevicesOverride ??
      (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      const err: InputError = {
        code: InputErrorCode.Unsupported,
        message: 'This browser does not support webcam capture (getUserMedia).',
      };
      this.emitError(err);
      throw new Error(err.message);
    }

    const constraints: MediaStreamConstraints = {
      video: {
        width: { ideal: CONFIG.camera.width },
        height: { ideal: CONFIG.camera.height },
        facingMode: CONFIG.camera.facingMode,
      },
      audio: this.enableAudio
        ? {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        : false,
    };

    try {
      const stream = await mediaDevices.getUserMedia(constraints);
      this.stream = stream;
      this.attachTrackEndedListeners(stream);
      this.video.srcObject = stream;
      this.video.playsInline = true;
      // Mute local monitor playback so mic capture does not cause speaker feedback.
      this.video.muted = true;
      await this.video.play();
    } catch (rawError) {
      this.cleanupStream();
      const classified = classifyCameraError(rawError);
      this.emitError(classified);
      throw new Error(classified.message);
    }
  }

  /** Stop all active media tracks and detach from the `<video>` element. */
  stop(): void {
    this.cleanupStream();
    if (this.video.srcObject !== null) {
      this.video.pause();
      this.video.srcObject = null;
    }
  }

  private attachTrackEndedListeners(stream: MediaStream): void {
    for (const track of stream.getTracks()) {
      const handler = (): void => {
        this.stop();
        this.emitError({
          code: InputErrorCode.DeviceLost,
          message: 'Camera connection was lost. Reconnect your webcam and restart.',
        });
      };
      track.addEventListener('ended', handler);
      this.trackEndedHandlers.push({ track, handler });
    }
  }

  private cleanupStream(): void {
    for (const { track, handler } of this.trackEndedHandlers) {
      track.removeEventListener('ended', handler);
    }
    this.trackEndedHandlers = [];

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
  }

  private emitError(error: InputError): void {
    for (const cb of this.listeners) {
      cb(error);
    }
  }
}

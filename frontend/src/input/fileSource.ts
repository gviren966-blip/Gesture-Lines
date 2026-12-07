import {
  InputErrorCode,
  type InputError,
  type InputErrorCallback,
  type InputSource,
} from '@/input/inputSource';

/**
 * Coordinate space: RAW unmirrored frames from a user-selected video file.
 * Visual mirroring is applied strictly at render time via CSS `scaleX(-1)`.
 */
export interface FileSourceOptions {
  readonly video: HTMLVideoElement;
  readonly file: File;
}

/** Local video file `InputSource` that loops playback in the target `<video>` element. */
export class FileSource implements InputSource {
  readonly kind = 'file' as const;
  readonly video: HTMLVideoElement;
  private readonly file: File;
  private readonly listeners = new Set<InputErrorCallback>();
  private objectUrl: string | null = null;
  private videoErrorHandler: (() => void) | null = null;

  constructor(options: FileSourceOptions) {
    this.video = options.video;
    this.file = options.file;
  }

  /** Subscribe to playback or file-decoding errors. */
  onError(cb: InputErrorCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Load the local video file into `<video>` and start looped playback. */
  async start(): Promise<void> {
    this.stop();

    const url = URL.createObjectURL(this.file);
    this.objectUrl = url;
    this.video.srcObject = null;
    this.video.src = url;
    this.video.loop = true;
    this.video.playsInline = true;
    // Keep audio unmuted so its audio track can route into AudioEngine in Stage 6.
    this.video.muted = false;

    const onVideoError = (): void => {
      const error: InputError = {
        code: InputErrorCode.FileLoadFailed,
        message: 'Could not decode this video file. Choose a browser-supported MP4 or WebM clip.',
      };
      this.emitError(error);
    };
    this.videoErrorHandler = onVideoError;
    this.video.addEventListener('error', onVideoError);

    try {
      await this.video.play();
    } catch {
      const error: InputError = {
        code: InputErrorCode.FileLoadFailed,
        message: 'Unable to play the selected video file.',
      };
      this.stop();
      this.emitError(error);
      throw new Error(error.message);
    }
  }

  /** Stop looped playback, detach listeners, and revoke the object URL. */
  stop(): void {
    if (this.videoErrorHandler) {
      this.video.removeEventListener('error', this.videoErrorHandler);
      this.videoErrorHandler = null;
    }

    if (this.objectUrl !== null) {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private emitError(error: InputError): void {
    for (const cb of this.listeners) {
      cb(error);
    }
  }
}

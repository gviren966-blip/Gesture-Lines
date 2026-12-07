import { InputErrorCode, type InputError, type InputErrorCallback } from '@/input/inputSource';

/** Options for acquiring or attaching a microphone audio stream. */
export interface MicSourceOptions {
  readonly mediaDevices?: Pick<MediaDevices, 'getUserMedia'>;
}

/**
 * Microphone input helper. Prefers attaching the audio track already acquired by
 * `CameraSource` (single prompt), or opens an audio-only stream on explicit user click.
 */
export class MicSource {
  private readonly mediaDevicesOverride: Pick<MediaDevices, 'getUserMedia'> | undefined;
  private readonly listeners = new Set<InputErrorCallback>();
  private stream: MediaStream | null = null;
  private ownsStream = false;
  private trackEndedHandlers: Array<{ track: MediaStreamTrack; handler: () => void }> = [];

  constructor(options: MicSourceOptions = {}) {
    this.mediaDevicesOverride = options.mediaDevices;
  }

  /** Subscribe to mic permission or disconnect errors. */
  onError(cb: InputErrorCallback): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Return the active audio `MediaStream`, if any. */
  getStream(): MediaStream | null {
    return this.stream;
  }

  /** Return true when an audio track is currently attached and live. */
  isActive(): boolean {
    return (
      this.stream !== null && this.stream.getAudioTracks().some((t) => t.readyState === 'live')
    );
  }

  /**
   * Attach an existing `MediaStream` (e.g. from `CameraSource`) without prompting again.
   * Returns true if the stream contained an active audio track.
   */
  attachStream(sharedStream: MediaStream): boolean {
    this.stop();
    const audioTracks = sharedStream.getAudioTracks();
    if (audioTracks.length === 0) {
      return false;
    }
    this.stream = new MediaStream(audioTracks);
    this.ownsStream = false;
    this.attachEndedListeners(audioTracks);
    return true;
  }

  /** Request an audio-only microphone stream on an explicit user toggle click. */
  async start(): Promise<MediaStream> {
    this.stop();
    const mediaDevices =
      this.mediaDevicesOverride ??
      (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined);
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
      const err: InputError = {
        code: InputErrorCode.Unsupported,
        message: 'This browser does not support microphone capture.',
      };
      this.emitError(err);
      throw new Error(err.message);
    }

    try {
      const stream = await mediaDevices.getUserMedia({
        video: false,
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.stream = stream;
      this.ownsStream = true;
      this.attachEndedListeners(stream.getAudioTracks());
      return stream;
    } catch (rawErr) {
      const name = rawErr instanceof Error ? rawErr.name : '';
      const err: InputError =
        name === 'NotAllowedError' || name === 'PermissionDeniedError'
          ? {
              code: InputErrorCode.PermissionDenied,
              message: 'Microphone permission was denied. Audio-reactive visuals stay off.',
            }
          : {
              code: InputErrorCode.NoDevice,
              message: 'No microphone was found or it could not be opened.',
            };
      this.emitError(err);
      throw new Error(err.message);
    }
  }

  /** Stop owned mic tracks and detach track listeners cleanly. */
  stop(): void {
    for (const { track, handler } of this.trackEndedHandlers) {
      track.removeEventListener('ended', handler);
    }
    this.trackEndedHandlers = [];

    if (this.stream && this.ownsStream) {
      for (const track of this.stream.getAudioTracks()) {
        track.stop();
      }
    }
    this.stream = null;
    this.ownsStream = false;
  }

  private attachEndedListeners(tracks: readonly MediaStreamTrack[]): void {
    for (const track of tracks) {
      const handler = (): void => {
        this.stop();
        this.emitError({
          code: InputErrorCode.DeviceLost,
          message: 'Microphone was disconnected.',
        });
      };
      track.addEventListener('ended', handler);
      this.trackEndedHandlers.push({ track, handler });
    }
  }

  private emitError(error: InputError): void {
    for (const cb of this.listeners) {
      cb(error);
    }
  }
}

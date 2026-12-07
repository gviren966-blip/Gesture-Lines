/**
 * Shared contract for video input sources.
 *
 * Coordinate space: all `InputSource` implementations emit RAW, unmirrored
 * video frames in `<video>`. Mirroring is applied ONLY at render time via CSS
 * and converted once inside `handTracker.ts` for landmarks/handedness.
 */

/** Typed error codes emitted by camera and file input sources. */
export enum InputErrorCode {
  PermissionDenied = 'permission_denied',
  NoDevice = 'no_device',
  DeviceLost = 'device_lost',
  Unsupported = 'unsupported',
  FileLoadFailed = 'file_load_failed',
  Unknown = 'unknown',
}

/** Structured error payload emitted to `InputSource.onError` listeners. */
export interface InputError {
  readonly code: InputErrorCode;
  readonly message: string;
}

/** Listener callback invoked when an input source fails or disconnects. */
export type InputErrorCallback = (error: InputError) => void;

/** Unified interface for webcam and local video file input sources. */
export interface InputSource {
  readonly kind: 'camera' | 'file';
  readonly video: HTMLVideoElement;
  start(): Promise<void>;
  stop(): void;
  onError(cb: InputErrorCallback): () => void;
}

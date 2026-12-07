import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult,
} from '@mediapipe/tasks-vision';
import { CONFIG } from '@/core/config';
import type { TrackedHand } from '@/core/types';
import {
  HandPostProcessor,
  rawDetectionToMirrored,
  type RawHandDetection,
} from '@/vision/handPostProcessor';

export { HandPostProcessor, rawDetectionToMirrored, type RawHandDetection };

/** Frame update emitted by `HandTracker` on every newly processed video frame. */
export interface HandFrameResult {
  readonly hands: readonly TrackedHand[];
  readonly fps: number;
  readonly timestampMs: number;
}

function extractRawDetections(result: HandLandmarkerResult): RawHandDetection[] {
  return result.landmarks.map((landmarks, idx) => {
    const category = result.handedness[idx]?.[0];
    return {
      handedness: category?.categoryName ?? 'Right',
      confidence: category?.score ?? 0,
      landmarks,
    };
  });
}

/**
 * Lazy-create a MediaPipe `HandLandmarker` in VIDEO mode using the GPU delegate
 * with automatic CPU fallback when WebGL/GPU initialization fails.
 */
export async function createHandLandmarker(
  deps: {
    readonly forVisionTasks?: typeof FilesetResolver.forVisionTasks;
    readonly createFromOptions?: typeof HandLandmarker.createFromOptions;
  } = {},
): Promise<HandLandmarker> {
  const resolveVision = deps.forVisionTasks ?? FilesetResolver.forVisionTasks.bind(FilesetResolver);
  const createLandmarker =
    deps.createFromOptions ?? HandLandmarker.createFromOptions.bind(HandLandmarker);
  const vision = await resolveVision(CONFIG.tracking.wasmBaseUrl);
  const common = {
    runningMode: 'VIDEO' as const,
    numHands: CONFIG.tracking.maxHands,
    minHandDetectionConfidence: CONFIG.tracking.minDetectionConfidence,
    minHandPresenceConfidence: CONFIG.tracking.minPresenceConfidence,
    minTrackingConfidence: CONFIG.tracking.minTrackingConfidence,
  };
  try {
    return await createLandmarker(vision, {
      ...common,
      baseOptions: { modelAssetPath: CONFIG.tracking.modelUrl, delegate: 'GPU' },
    });
  } catch {
    return await createLandmarker(vision, {
      ...common,
      baseOptions: { modelAssetPath: CONFIG.tracking.modelUrl, delegate: 'CPU' },
    });
  }
}

/**
 * Lazy-loaded MediaPipe HandLandmarker wrapper running in VIDEO mode.
 * Coordinate space: feeds RAW unmirrored `<video>` frames to MediaPipe and
 * delegates once-per-frame raw->mirrored conversion to `HandPostProcessor`.
 */
export class HandTracker {
  private readonly loader: () => Promise<HandLandmarker>;
  private landmarker: HandLandmarker | null = null;
  private loadPromise: Promise<HandLandmarker> | null = null;
  private readonly postProcessor = new HandPostProcessor();
  private running = false;
  private vfcHandle: number | null = null;
  private rafHandle: number | null = null;
  private activeVideo: HTMLVideoElement | null = null;
  private visibilityHandler: (() => void) | null = null;
  private lastVideoTime = -1;
  private lastPresentedFrames = -1;
  private lastDetectMs = 0;
  private fpsWindowStartMs = 0;
  private fpsFrameCount = 0;
  private currentFps = 0;

  constructor(loader: () => Promise<HandLandmarker> = () => createHandLandmarker()) {
    this.loader = loader;
  }

  /** Lazy-load WASM and HandLandmarker model (GPU delegate with CPU fallback). */
  async load(): Promise<void> {
    await this.ensureLoaded();
  }

  /** Start frame-deduplicated hand tracking on `video`. */
  async start(
    video: HTMLVideoElement,
    onFrame: (frame: HandFrameResult) => void,
    onError: (message: string) => void,
  ): Promise<void> {
    this.stop();
    let model: HandLandmarker;
    try {
      model = await this.ensureLoaded();
    } catch {
      onError('Failed to load the hand-tracking model. Check your network connection and retry.');
      return;
    }
    this.running = true;
    this.activeVideo = video;
    this.lastVideoTime = -1;
    this.lastPresentedFrames = -1;
    this.fpsWindowStartMs = performance.now();
    this.fpsFrameCount = 0;
    this.currentFps = 0;
    this.attachVisibilityListener(model, onFrame);
    this.scheduleNext(model, onFrame);
  }

  /** Stop the detection loop and reset per-hand filter state. */
  stop(): void {
    this.running = false;
    if (this.visibilityHandler && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = null;
    this.cancelScheduledFrame();
    this.activeVideo = null;
    this.lastVideoTime = -1;
    this.lastPresentedFrames = -1;
    this.postProcessor.reset();
  }

  /** Stop tracking and release the underlying MediaPipe runtime. */
  dispose(): void {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
    this.loadPromise = null;
  }

  private cancelScheduledFrame(): void {
    if (this.activeVideo && this.vfcHandle !== null) {
      this.activeVideo.cancelVideoFrameCallback(this.vfcHandle);
    }
    if (this.rafHandle !== null) {
      cancelAnimationFrame(this.rafHandle);
    }
    this.vfcHandle = null;
    this.rafHandle = null;
  }

  private attachVisibilityListener(
    model: HandLandmarker,
    onFrame: (frame: HandFrameResult) => void,
  ): void {
    if (typeof document === 'undefined') {
      return;
    }
    const handler = (): void => {
      if (!this.running) {
        return;
      }
      if (document.visibilityState === 'hidden') {
        this.cancelScheduledFrame();
        this.postProcessor.reset();
      } else {
        this.fpsWindowStartMs = performance.now();
        this.fpsFrameCount = 0;
        this.scheduleNext(model, onFrame);
      }
    };
    this.visibilityHandler = handler;
    document.addEventListener('visibilitychange', handler);
  }

  private scheduleNext(model: HandLandmarker, onFrame: (frame: HandFrameResult) => void): void {
    const video = this.activeVideo;
    if (
      !this.running ||
      !video ||
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    ) {
      return;
    }
    const tick = (presentedFrames?: number): void => {
      if (!this.running || this.activeVideo !== video) {
        return;
      }
      this.processVideoFrame(video, model, onFrame, presentedFrames);
      this.scheduleNext(model, onFrame);
    };
    if (typeof video.requestVideoFrameCallback === 'function') {
      this.vfcHandle = video.requestVideoFrameCallback((_now, meta) => {
        tick(meta.presentedFrames);
      });
      return;
    }
    this.rafHandle = requestAnimationFrame(() => {
      tick();
    });
  }

  private processVideoFrame(
    video: HTMLVideoElement,
    model: HandLandmarker,
    onFrame: (frame: HandFrameResult) => void,
    presentedFrames?: number,
  ): void {
    if (
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.paused ||
      video.ended
    ) {
      return;
    }
    if (typeof presentedFrames === 'number') {
      if (presentedFrames === this.lastPresentedFrames) {
        return;
      }
      this.lastPresentedFrames = presentedFrames;
    } else if (video.currentTime === this.lastVideoTime) {
      return;
    } else {
      this.lastVideoTime = video.currentTime;
    }

    const nowMs = Math.round(performance.now());
    const timestampMs = Math.max(nowMs, this.lastDetectMs + 1);
    this.lastDetectMs = timestampMs;
    const hands = this.postProcessor.process(
      extractRawDetections(model.detectForVideo(video, timestampMs)),
      timestampMs,
    );
    this.updateFps(nowMs);
    onFrame({ hands, fps: this.currentFps, timestampMs });
  }

  private updateFps(nowMs: number): void {
    this.fpsFrameCount += 1;
    const elapsedMs = nowMs - this.fpsWindowStartMs;
    if (elapsedMs >= CONFIG.tracking.fpsSampleWindowMs) {
      this.currentFps = Math.round((this.fpsFrameCount * CONFIG.smoothing.msPerSecond) / elapsedMs);
      this.fpsWindowStartMs = nowMs;
      this.fpsFrameCount = 0;
    }
  }

  private ensureLoaded(): Promise<HandLandmarker> {
    if (this.landmarker) {
      return Promise.resolve(this.landmarker);
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }
    this.loadPromise = this.loader().then(
      (instance) => {
        this.landmarker = instance;
        return instance;
      },
      (err: unknown) => {
        this.loadPromise = null;
        throw err;
      },
    );
    return this.loadPromise;
  }
}

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from 'react';
import { CONFIG } from '@/core/config';
import { CameraSource } from '@/input/cameraSource';
import { FileSource } from '@/input/fileSource';
import type { InputSource } from '@/input/inputSource';
import { drawSkeletonLayer, observeCanvasSize, type CanvasSize } from '@/render/skeletonLayer';
import { StatusBar } from '@/ui/components/StatusBar';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';
import { HandTracker } from '@/vision/handTracker';

const DEFAULT_ASPECT_RATIO = CONFIG.camera.width / CONFIG.camera.height;

/**
 * Interactive video + skeleton stage.
 * Coordinate space: `<video>` is visually mirrored via CSS `scaleX(-1)` ONLY at render time;
 * `HandTracker` reads raw frames and emits mirrored normalized landmarks drawn directly onto `<canvas>`.
 */
export function VideoStage(): ReactElement {
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef<CanvasSize>({ width: 1, height: 1 });
  const sourceRef = useRef<InputSource | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const unsubErrorRef = useRef<(() => void) | null>(null);

  const [aspectRatio, setAspectRatio] = useState<number>(DEFAULT_ASPECT_RATIO);
  const { inputKind, errorMessage, setLoading, setFrameMetrics, setStopped, setError, clearError } =
    useTrackingStore();

  const clearCanvas = useCallback((): void => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (ctx) {
      const { width, height } = canvasSizeRef.current;
      ctx.clearRect(0, 0, width, height);
    }
  }, []);

  const stopPipeline = useCallback((): void => {
    trackerRef.current?.stop();
    unsubErrorRef.current?.();
    unsubErrorRef.current = null;
    sourceRef.current?.stop();
    sourceRef.current = null;
    clearCanvas();
    setStopped();
  }, [clearCanvas, setStopped]);

  const startSource = useCallback(
    async (source: InputSource, isCamera: boolean): Promise<void> => {
      stopPipeline();
      setLoading(source.kind, isCamera, false);

      const unsubError = source.onError((err) => {
        trackerRef.current?.stop();
        clearCanvas();
        setError(err.message);
      });
      unsubErrorRef.current = unsubError;
      sourceRef.current = source;

      try {
        await source.start();
      } catch (err) {
        sourceRef.current = null;
        unsubError();
        unsubErrorRef.current = null;
        const message = err instanceof Error ? err.message : 'Unable to start video input.';
        setError(message);
        return;
      }

      if (!trackerRef.current) {
        trackerRef.current = new HandTracker();
      }
      await trackerRef.current.start(
        source.video,
        (frame) => {
          setFrameMetrics(frame.hands.length, frame.fps);
          const ctx = canvasRef.current?.getContext('2d');
          if (ctx) {
            const { width, height } = canvasSizeRef.current;
            drawSkeletonLayer(ctx, frame.hands, width, height);
          }
        },
        (modelErr) => {
          stopPipeline();
          setError(modelErr);
        },
      );
    },
    [clearCanvas, setError, setFrameMetrics, setLoading, stopPipeline],
  );

  const handleStartCamera = useCallback((): void => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const camera = new CameraSource({ video, enableAudio: false });
    void startSource(camera, true);
  }, [startSource]);

  const handleSelectFile = useCallback(
    (file: File): void => {
      const video = videoRef.current;
      if (!video) {
        return;
      }
      const fileSource = new FileSource({ video, file });
      void startSource(fileSource, false);
    },
    [startSource],
  );

  useEffect(() => {
    const stageBox = stageBoxRef.current;
    const canvas = canvasRef.current;
    if (!stageBox || !canvas) {
      return;
    }
    return observeCanvasSize(canvas, stageBox, (size) => {
      canvasSizeRef.current = size;
    });
  }, []);

  useEffect(() => {
    return () => {
      trackerRef.current?.dispose();
      trackerRef.current = null;
      unsubErrorRef.current?.();
      sourceRef.current?.stop();
    };
  }, []);

  return (
    <div className="gl-shell">
      <StatusBar
        onStartCamera={handleStartCamera}
        onSelectFile={handleSelectFile}
        onStop={stopPipeline}
      />

      {errorMessage && (
        <div className="gl-error-banner" role="alert">
          <span>{errorMessage}</span>
          <button type="button" className="gl-btn gl-btn-ghost" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}

      <main className="gl-stage-host">
        <div
          ref={stageBoxRef}
          className="gl-stage-box"
          style={{ '--stage-ar': String(aspectRatio) } as CSSProperties}
        >
          <video
            ref={videoRef}
            className="gl-video-mirrored"
            playsInline
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              if (vid.videoWidth > 0 && vid.videoHeight > 0) {
                setAspectRatio(vid.videoWidth / vid.videoHeight);
              }
            }}
          />
          <canvas ref={canvasRef} className="gl-overlay-canvas" />
          {inputKind === null && (
            <div className="gl-empty-overlay">
              <p>
                Click <strong>Start camera</strong> or choose <strong>Use a video file</strong> to
                track hands in the browser. Video never leaves your device unless you record and
                upload.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

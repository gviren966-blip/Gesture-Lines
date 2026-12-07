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
import { observeCanvasSize, type CanvasSize } from '@/render/skeletonLayer';
import { useSceneStore } from '@/scene/sceneStore';
import { StatusBar } from '@/ui/components/StatusBar';
import { useSceneLoop } from '@/ui/hooks/useSceneLoop';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';
import { HandTracker } from '@/vision/handTracker';

const DEFAULT_ASPECT_RATIO = CONFIG.camera.width / CONFIG.camera.height;

/**
 * Interactive video, line, and skeleton stage.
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
  const inputKind = useTrackingStore((s) => s.inputKind);
  const errorMessage = useTrackingStore((s) => s.errorMessage);
  const { setLoading, setFrame, setStopped, setError, clearError } = useTrackingStore();

  useSceneLoop(canvasRef, canvasSizeRef);

  const stopPipeline = useCallback((): void => {
    trackerRef.current?.stop();
    unsubErrorRef.current?.();
    unsubErrorRef.current = null;
    sourceRef.current?.stop();
    sourceRef.current = null;
    useSceneStore.getState().cancelLiveLine();
    setStopped();
  }, [setStopped]);

  const startSource = useCallback(
    async (source: InputSource, isCamera: boolean): Promise<void> => {
      stopPipeline();
      setLoading(source.kind, isCamera, false);

      const unsubError = source.onError((err) => {
        trackerRef.current?.stop();
        useSceneStore.getState().cancelLiveLine();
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
          setFrame(frame.hands, frame.fps);
          useSceneStore
            .getState()
            .processHands(frame.hands, frame.timestampMs, canvasSizeRef.current);
        },
        (modelErr) => {
          stopPipeline();
          setError(modelErr);
        },
      );
    },
    [setError, setFrame, setLoading, stopPipeline],
  );

  const handleStartCamera = useCallback((): void => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    void startSource(new CameraSource({ video, enableAudio: false }), true);
  }, [startSource]);

  const handleSelectFile = useCallback(
    (file: File): void => {
      const video = videoRef.current;
      if (!video) {
        return;
      }
      void startSource(new FileSource({ video, file }), false);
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

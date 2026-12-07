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
import { AudioControls } from '@/ui/components/AudioControls';
import { StatusBar } from '@/ui/components/StatusBar';
import { useAudioController } from '@/ui/hooks/useAudioController';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useSceneLoop } from '@/ui/hooks/useSceneLoop';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';
import { HandTracker } from '@/vision/handTracker';

const DEFAULT_ASPECT_RATIO = CONFIG.camera.width / CONFIG.camera.height;

/**
 * Interactive video, line, audio, and skeleton stage.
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
  const stopRef = useRef<() => void>(() => {});

  const [aspectRatio, setAspectRatio] = useState<number>(DEFAULT_ASPECT_RATIO);
  const inputKind = useTrackingStore((s) => s.inputKind);
  const errorMessage = useTrackingStore((s) => s.errorMessage);
  const { setLoading, setFrame, setStopped, setError, clearError } = useTrackingStore();

  const audio = useAudioController(
    useCallback(() => {
      stopRef.current();
    }, []),
  );
  useSceneLoop(canvasRef, canvasSizeRef, audio);

  const stopPipeline = useCallback((): void => {
    trackerRef.current?.stop();
    unsubErrorRef.current?.();
    unsubErrorRef.current = null;
    sourceRef.current?.stop();
    sourceRef.current = null;
    audio.detachInputAudio();
    useSceneStore.getState().cancelLiveLine();
    setStopped();
  }, [audio, setStopped]);

  stopRef.current = stopPipeline;

  const startSource = useCallback(
    async (source: InputSource, isCamera: boolean): Promise<void> => {
      stopPipeline();
      await audio.unlockAudio();
      setLoading(source.kind, isCamera, false);

      const unsubError = source.onError((err) => {
        trackerRef.current?.stop();
        audio.detachInputAudio();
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
        setError(err instanceof Error ? err.message : 'Unable to start video input.');
        return;
      }

      if (source instanceof CameraSource) {
        await audio.syncCameraMic(source.getStream());
      } else {
        audio.syncFileAudio(source.video);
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
    [audio, setError, setFrame, setLoading, stopPipeline],
  );

  const handleStartCamera = useCallback((): void => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    const enableAudio = useAudioStore.getState().micReactiveEnabled;
    void startSource(new CameraSource({ video, enableAudio }), true);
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

  const handleToggleSfx = useCallback(
    (next: boolean): void => {
      void audio.unlockAudio();
      useAudioStore.getState().setSfxEnabled(next);
    },
    [audio],
  );

  const handleToggleMicReactive = useCallback(
    (next: boolean): void => {
      useAudioStore.getState().setMicReactiveEnabled(next);
      void audio.unlockAudio().then(() => {
        const src = sourceRef.current;
        if (src instanceof CameraSource) {
          void audio.syncCameraMic(src.getStream());
        } else if (src) {
          audio.syncFileAudio(src.video);
        }
      });
    },
    [audio],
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

      <AudioControls
        onToggleSfx={handleToggleSfx}
        onToggleMicReactive={handleToggleMicReactive}
        onToggleFileMute={(muted) => {
          useAudioStore.getState().setFileAudioMuted(muted);
        }}
        onToggleVoiceCommands={(next) => {
          useAudioStore.getState().setVoiceCommandsEnabled(next);
        }}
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

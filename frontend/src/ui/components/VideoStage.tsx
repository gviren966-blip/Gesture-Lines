import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactElement,
} from 'react';
import { CONFIG } from '@/core/config';
import { observeCanvasSize, type CanvasSize } from '@/render/skeletonLayer';
import { useSceneStore } from '@/scene/sceneStore';
import { ControlBar } from '@/ui/components/ControlBar';
import { OnboardingCard } from '@/ui/components/OnboardingCard';
import { RecordingPreviewCard } from '@/ui/components/RecordingPreviewCard';
import { SessionsPanel } from '@/ui/components/SessionsPanel';
import { StageStateOverlay } from '@/ui/components/StageStateOverlay';
import { StatusBar } from '@/ui/components/StatusBar';
import { ToastHost } from '@/ui/components/ToastHost';
import { useAudioController } from '@/ui/hooks/useAudioController';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useAutosave } from '@/ui/hooks/useAutosave';
import { useInputPipeline } from '@/ui/hooks/useInputPipeline';
import { useRecordingController } from '@/ui/hooks/useRecordingController';
import { useSceneLoop } from '@/ui/hooks/useSceneLoop';
import { useSessionStore } from '@/ui/hooks/useSessionStore';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

const DEFAULT_ASPECT_RATIO = CONFIG.camera.width / CONFIG.camera.height;

/** Main application shell featuring the 16:9 hero stage, control bar, and collapsible drawer. */
export function VideoStage(): ReactElement {
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const quickFileRef = useRef<HTMLInputElement | null>(null);
  const canvasSizeRef = useRef<CanvasSize>({ width: 1, height: 1 });
  const stopRef = useRef<() => void>(() => {});
  const recordToggleRef = useRef<() => void>(() => {});

  const [aspectRatio, setAspectRatio] = useState<number>(DEFAULT_ASPECT_RATIO);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);

  const micOn = useTrackingStore((s) => s.micOn);
  const sfxEnabled = useAudioStore((s) => s.sfxEnabled);
  const headphoneTipDismissed = useAudioStore((s) => s.headphoneTipDismissed);
  const lineCountCap = useSettingsStore((s) => s.lineCountCap);

  const audio = useAudioController(
    useCallback(() => {
      stopRef.current();
    }, []),
    useCallback(() => {
      recordToggleRef.current();
    }, []),
  );
  const pipeline = useInputPipeline(videoRef, canvasSizeRef, audio, stopRef);
  const recording = useRecordingController(videoRef, canvasRef, audio);
  recordToggleRef.current = recording.toggleRecording;
  useSceneLoop(canvasRef, canvasSizeRef, audio);
  useAutosave();

  useEffect(() => {
    pipeline.syncLineCap(lineCountCap);
  }, [lineCountCap, pipeline]);

  useEffect(() => {
    if (!stageBoxRef.current || !canvasRef.current) {
      return;
    }
    return observeCanvasSize(canvasRef.current, stageBoxRef.current, (size) => {
      canvasSizeRef.current = size;
    });
  }, []);

  const handleQuickFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      pipeline.selectFile(file);
    }
  };

  return (
    <div className="gl-shell">
      <StatusBar
        drawerOpen={drawerOpen}
        onToggleDrawer={() => {
          setDrawerOpen((prev) => !prev);
        }}
      />

      {micOn && sfxEnabled && !headphoneTipDismissed && (
        <div className="gl-tip-banner" role="note">
          <span>
            Tip: Headphones are recommended when mic-reactive mode and SFX speakers are both active.
          </span>
          <button
            type="button"
            className="gl-btn gl-btn-ghost"
            onClick={() => {
              useAudioStore.getState().dismissHeadphoneTip();
            }}
          >
            Got it
          </button>
        </div>
      )}

      <div className="gl-workspace">
        <main className="gl-hero-column">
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
            <StageStateOverlay
              onStartCamera={pipeline.startCamera}
              onPickFile={() => {
                quickFileRef.current?.click();
              }}
            />
            <OnboardingCard />
          </div>

          <ControlBar
            onStartCamera={pipeline.startCamera}
            onStopSource={pipeline.stop}
            onSelectFile={pipeline.selectFile}
            onToggleMicReactive={pipeline.toggleMicReactive}
            onToggleSfx={(next) => {
              void audio.unlockAudio();
              useAudioStore.getState().setSfxEnabled(next);
            }}
            onUndo={() => {
              useSceneStore.getState().undo();
            }}
            onClear={() => {
              useSceneStore.getState().clear();
            }}
            onToggleRecord={recording.toggleRecording}
            onSaveSession={() => {
              void useSessionStore.getState().saveCurrentLines(false);
            }}
            onSoundCheck={import.meta.env.DEV ? audio.playSoundCheck : undefined}
          />

          <RecordingPreviewCard />
        </main>

        {drawerOpen && <SessionsPanel />}
      </div>

      <input
        ref={quickFileRef}
        type="file"
        accept="video/*"
        className="gl-sr-only"
        onChange={handleQuickFileChange}
      />
      <ToastHost />
    </div>
  );
}

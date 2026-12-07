import { useCallback, useEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import { CameraSource, classifyCameraError } from '@/input/cameraSource';
import { FileSource } from '@/input/fileSource';
import type { InputSource } from '@/input/inputSource';
import type { CanvasSize } from '@/render/skeletonLayer';
import { useSceneStore } from '@/scene/sceneStore';
import type { AudioController } from '@/ui/hooks/useAudioController';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';
import { HandTracker } from '@/vision/handTracker';

/** Camera/file input and MediaPipe tracking pipeline hook. */
export interface InputPipelineHandle {
  readonly startCamera: () => void;
  readonly selectFile: (file: File) => void;
  readonly stop: () => void;
  readonly toggleMicReactive: (next: boolean) => void;
  readonly syncLineCap: (cap: number) => void;
}

/** Manage CameraSource/FileSource lifecycle, HandTracker loop, and audio mic/file routing. */
export function useInputPipeline(
  videoRef: RefObject<HTMLVideoElement | null>,
  canvasSizeRef: MutableRefObject<CanvasSize>,
  audio: AudioController,
  stopRef: MutableRefObject<() => void>,
): InputPipelineHandle {
  const sourceRef = useRef<InputSource | null>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const unsubErrorRef = useRef<(() => void) | null>(null);
  const { setLoading, setFrame, setStopped, setError } = useTrackingStore();

  const syncLineCap = useCallback((cap: number): void => {
    const active = useSceneStore.getState().lines.filter((line) => line.evictingAt === null);
    const excess = active.length - cap;
    for (let i = 0; i < excess; i += 1) {
      const oldest = active[i];
      if (oldest) {
        useSceneStore.getState().remove(oldest.id);
      }
    }
  }, []);

  const stop = useCallback((): void => {
    trackerRef.current?.stop();
    unsubErrorRef.current?.();
    unsubErrorRef.current = null;
    sourceRef.current?.stop();
    sourceRef.current = null;
    audio.detachInputAudio();
    useSceneStore.getState().cancelLiveLine();
    setStopped();
  }, [audio, setStopped]);

  stopRef.current = stop;

  const startSource = useCallback(
    async (source: InputSource, isCamera: boolean): Promise<void> => {
      stop();
      await audio.unlockAudio();
      setLoading(source.kind, isCamera, false);

      const unsubError = source.onError((err) => {
        trackerRef.current?.stop();
        audio.detachInputAudio();
        useSceneStore.getState().cancelLiveLine();
        setError(err.message, err.code);
      });
      unsubErrorRef.current = unsubError;
      sourceRef.current = source;

      try {
        await source.start();
      } catch (err) {
        sourceRef.current = null;
        unsubError();
        unsubErrorRef.current = null;
        const classified = classifyCameraError(err);
        setError(err instanceof Error ? err.message : classified.message, classified.code);
        return;
      }

      if (source instanceof CameraSource) {
        await audio.syncCameraMic(source.getStream());
      } else {
        audio.syncFileAudio(source.video);
      }

      trackerRef.current ??= new HandTracker();
      await trackerRef.current.start(
        source.video,
        (frame) => {
          setFrame(frame.hands, frame.fps);
          const pluckOn = useSettingsStore.getState().pluckEnabled;
          const sceneHands = pluckOn
            ? frame.hands
            : frame.hands.map((h) => ({ ...h, landmarks: [] }));
          useSceneStore
            .getState()
            .processHands(sceneHands, frame.timestampMs, canvasSizeRef.current);
          syncLineCap(useSettingsStore.getState().lineCountCap);
        },
        (modelErr) => {
          stop();
          setError(modelErr);
        },
      );
    },
    [audio, canvasSizeRef, setError, setFrame, setLoading, stop, syncLineCap],
  );

  const startCamera = useCallback((): void => {
    if (!videoRef.current) {
      return;
    }
    const enableAudio = useAudioStore.getState().micReactiveEnabled;
    void startSource(new CameraSource({ video: videoRef.current, enableAudio }), true);
  }, [startSource, videoRef]);

  const selectFile = useCallback(
    (file: File): void => {
      if (!videoRef.current) {
        return;
      }
      void startSource(new FileSource({ video: videoRef.current, file }), false);
    },
    [startSource, videoRef],
  );

  const toggleMicReactive = useCallback(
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

  const audioRef = useRef(audio);
  audioRef.current = audio;

  useEffect(() => {
    return () => {
      trackerRef.current?.dispose();
      unsubErrorRef.current?.();
      unsubErrorRef.current = null;
      sourceRef.current?.stop();
      sourceRef.current = null;
      audioRef.current.detachInputAudio();
      useSceneStore.getState().cancelLiveLine();
    };
  }, []);

  return { startCamera, selectFile, stop, toggleMicReactive, syncLineCap };
}

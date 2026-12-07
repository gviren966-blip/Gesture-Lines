import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { CONFIG } from '@/core/config';
import { isStageRecordingSupported, StageRecorder } from '@/recording/recorder';
import type { AudioController } from '@/ui/hooks/useAudioController';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';
import { useSessionStore } from '@/ui/hooks/useSessionStore';

/** Recording start/stop/toggle actions exposed to UI controls and voice commands. */
export interface RecordingController {
  readonly startRecording: () => Promise<void>;
  readonly stopRecording: () => Promise<void>;
  readonly toggleRecording: () => void;
}

/** Manage `StageRecorder` lifecycle, elapsed timer, and audio destination tapping. */
export function useRecordingController(
  videoRef: RefObject<HTMLVideoElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  audio: AudioController,
): RecordingController {
  const recorderRef = useRef<StageRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof globalThis.setInterval> | null>(null);
  const startedAtRef = useRef<number>(0);

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      globalThis.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(async (): Promise<void> => {
    clearTimer();
    const recorder = recorderRef.current;
    if (!recorder || !recorder.isRecording()) {
      useRecordingStore.getState().setRecordingState(false, 0);
      audio.releaseRecordingAudio();
      return;
    }

    try {
      const clip = await recorder.stop();
      useRecordingStore.getState().setPreviewClip(clip);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not finalize recording.';
      useSessionStore.getState().pushToast('error', msg);
    } finally {
      audio.releaseRecordingAudio();
      useRecordingStore.getState().setRecordingState(false, 0);
    }
  }, [audio, clearTimer]);

  const startRecording = useCallback(async (): Promise<void> => {
    const video = videoRef.current;
    const overlayCanvas = canvasRef.current;
    if (!video || !overlayCanvas || useRecordingStore.getState().isRecording) {
      return;
    }

    if (!isStageRecordingSupported()) {
      useSessionStore
        .getState()
        .pushToast('error', 'Recording is unavailable because this browser lacks MediaRecorder.');
      return;
    }
    recorderRef.current ??= new StageRecorder();
    try {
      const audioStream = await audio.acquireRecordingAudio();
      recorderRef.current.start({
        video,
        overlayCanvas,
        audioStream,
        onError: (msg) => {
          clearTimer();
          audio.releaseRecordingAudio();
          useRecordingStore.getState().setRecordingState(false, 0);
          useSessionStore.getState().pushToast('error', msg);
        },
      });
      startedAtRef.current = performance.now();
      useRecordingStore.getState().setRecordingState(true, 0);
      clearTimer();
      timerRef.current = globalThis.setInterval(() => {
        useRecordingStore
          .getState()
          .setRecordingElapsedMs(Math.max(0, performance.now() - startedAtRef.current));
      }, CONFIG.recording.timerTickMs);
    } catch (err) {
      audio.releaseRecordingAudio();
      useRecordingStore.getState().setRecordingState(false, 0);
      const msg = err instanceof Error ? err.message : 'Unable to start recording.';
      useSessionStore.getState().pushToast('error', msg);
    }
  }, [audio, canvasRef, clearTimer, videoRef]);

  const toggleRecording = useCallback((): void => {
    if (useRecordingStore.getState().isRecording) {
      void stopRecording();
    } else {
      void startRecording();
    }
  }, [startRecording, stopRecording]);

  useEffect(() => {
    void useRecordingStore.getState().loadRecordings();
    return () => {
      clearTimer();
      recorderRef.current?.cleanup();
      audio.releaseRecordingAudio();
      useRecordingStore.getState().stopPolling();
      useRecordingStore.getState().clearPreviewClip();
    };
  }, [audio, clearTimer]);

  return { startRecording, stopRecording, toggleRecording };
}

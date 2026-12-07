import { useCallback, useEffect, useRef } from 'react';
import { AudioEngine } from '@/audio/audioEngine';
import { MicAnalyser } from '@/audio/micAnalyser';
import { SoundEffects } from '@/audio/sfx';
import { SfxFrameBridge } from '@/audio/sfxBridge';
import { CONFIG } from '@/core/config';
import type { Line } from '@/core/types';
import { MicSource } from '@/input/micSource';
import { SpeechCommandController, type VoiceCommand } from '@/input/speechCommands';
import type { LineIntersection } from '@/scene/intersections';
import type { PluckEvent } from '@/scene/pluck';
import { useSceneStore } from '@/scene/sceneStore';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

/** Audio lifecycle and frame-event controller returned by `useAudioController`. */
export interface AudioController {
  readonly unlockAudio: () => Promise<void>;
  readonly syncCameraMic: (stream: MediaStream | null) => Promise<boolean>;
  readonly syncFileAudio: (video: HTMLVideoElement) => void;
  readonly detachInputAudio: () => void;
  readonly acquireRecordingAudio: () => Promise<MediaStream | null>;
  readonly releaseRecordingAudio: () => void;
  readonly playSoundCheck: () => void;
  readonly stepAudioFrame: (
    lines: readonly Line[],
    liveLine: CommittedLineEndpoints | null,
    intersections: readonly LineIntersection[],
    plucks: readonly PluckEvent[],
    commits: readonly Line[],
    dtSeconds: number,
    nowMs: number,
  ) => number;
}

/** Coordinate Web Audio SFX, mic/file RMS analysis, and optional speech commands. */
export function useAudioController(
  onStopSource: () => void,
  onToggleRecord?: () => void,
): AudioController {
  const engineRef = useRef<AudioEngine | null>(null);
  const sfxRef = useRef<SoundEffects | null>(null);
  const analyserRef = useRef<MicAnalyser | null>(null);
  const micRef = useRef<MicSource | null>(null);
  const speechRef = useRef<SpeechCommandController | null>(null);
  const bridgeRef = useRef(new SfxFrameBridge());
  const meterLastPublishMsRef = useRef(0);

  const sfxEnabled = useAudioStore((s) => s.sfxEnabled);
  const voiceCommandsEnabled = useAudioStore((s) => s.voiceCommandsEnabled);
  const fileAudioMuted = useAudioStore((s) => s.fileAudioMuted);
  const masterVolume = useSettingsStore((s) => s.masterVolume);
  const reverbMix = useSettingsStore((s) => s.reverbMix);
  const droneGain = useSettingsStore((s) => s.droneGain);

  const ensureNodes = useCallback(() => {
    engineRef.current ??= new AudioEngine();
    sfxRef.current ??= new SoundEffects(engineRef.current);
    analyserRef.current ??= new MicAnalyser(engineRef.current);
    micRef.current ??= new MicSource();
    return {
      engine: engineRef.current,
      sfx: sfxRef.current,
      analyser: analyserRef.current,
      mic: micRef.current,
    };
  }, []);

  const unlockAudio = useCallback(async (): Promise<void> => {
    const { engine, sfx } = ensureNodes();
    const s = useSettingsStore.getState();
    engine.setMasterVolume(s.masterVolume);
    engine.setReverbMix(s.reverbMix);
    sfx.setDroneGain(s.droneGain);
    const ctx = await engine.resume();
    const ready = ctx !== null && engine.isReady();
    useAudioStore.getState().setAudioReady(ready);
    if (ready) {
      sfx.warmCacheInIdle();
    }
  }, [ensureNodes]);

  useEffect(() => {
    sfxRef.current?.setEnabled(sfxEnabled);
  }, [sfxEnabled]);

  useEffect(() => {
    engineRef.current?.setMasterVolume(masterVolume);
  }, [masterVolume]);

  useEffect(() => {
    engineRef.current?.setReverbMix(reverbMix);
  }, [reverbMix]);

  useEffect(() => {
    sfxRef.current?.setDroneGain(droneGain);
  }, [droneGain]);

  useEffect(() => {
    analyserRef.current?.setSpeakerMuted(fileAudioMuted);
  }, [fileAudioMuted]);

  useEffect(() => {
    if (!voiceCommandsEnabled) {
      speechRef.current?.stop();
      return;
    }
    speechRef.current ??= new SpeechCommandController();
    const started = speechRef.current.start(
      (cmd: VoiceCommand) => {
        if (cmd === 'clear') {
          useSceneStore.getState().clear();
        } else if (cmd === 'undo') {
          useSceneStore.getState().undo();
        } else if (cmd === 'stop') {
          onStopSource();
        } else {
          onToggleRecord?.();
        }
      },
      () => {
        useAudioStore.getState().setVoiceCommandsEnabled(false);
      },
    );
    if (!started) {
      useAudioStore.getState().setVoiceCommandsEnabled(false);
    }
  }, [onStopSource, onToggleRecord, voiceCommandsEnabled]);

  const detachInputAudio = useCallback((): void => {
    analyserRef.current?.detach();
    micRef.current?.stop();
    useTrackingStore.getState().setMicOn(false);
    useAudioStore.getState().setMicLevel(0);
  }, []);

  const syncCameraMic = useCallback(
    async (stream: MediaStream | null): Promise<boolean> => {
      const { analyser, mic } = ensureNodes();
      if (!useAudioStore.getState().micReactiveEnabled) {
        detachInputAudio();
        return false;
      }
      await unlockAudio();
      if (stream && mic.attachStream(stream)) {
        const attached = mic.getStream();
        if (attached) {
          analyser.attachStream(attached);
          useTrackingStore.getState().setMicOn(true);
          return true;
        }
      }
      try {
        const micStream = await mic.start();
        analyser.attachStream(micStream);
        useTrackingStore.getState().setMicOn(true);
        return true;
      } catch (err) {
        useTrackingStore.getState().setMicOn(false);
        useAudioStore.getState().setMicReactiveEnabled(false);
        if (err instanceof Error) {
          useTrackingStore.getState().setError(err.message);
        }
        return false;
      }
    },
    [detachInputAudio, ensureNodes, unlockAudio],
  );

  const syncFileAudio = useCallback(
    (video: HTMLVideoElement): void => {
      const { analyser } = ensureNodes();
      micRef.current?.stop();
      useTrackingStore.getState().setMicOn(false);
      if (!useAudioStore.getState().micReactiveEnabled) {
        analyser.detach();
        return;
      }
      analyser.attachMediaElement(video, useAudioStore.getState().fileAudioMuted);
    },
    [ensureNodes],
  );

  const stepAudioFrame = useCallback(
    (
      lines: readonly Line[],
      liveLine: CommittedLineEndpoints | null,
      intersections: readonly LineIntersection[],
      plucks: readonly PluckEvent[],
      commits: readonly Line[],
      dtSeconds: number,
      nowMs: number,
    ): number => {
      if (sfxRef.current) {
        const { strumStaggerMs, pluckEnabled } = useSettingsStore.getState();
        bridgeRef.current.step(
          sfxRef.current,
          lines,
          liveLine,
          intersections,
          plucks,
          commits,
          dtSeconds,
          nowMs,
          strumStaggerMs,
          pluckEnabled,
        );
      }
      const micEnabled = useAudioStore.getState().micReactiveEnabled;
      const level = micEnabled && analyserRef.current ? analyserRef.current.sample() : 0;
      if (nowMs - meterLastPublishMsRef.current >= CONFIG.tracking.fpsSampleWindowMs / 4) {
        meterLastPublishMsRef.current = nowMs;
        useAudioStore.getState().setMicLevel(level);
      }
      return level;
    },
    [],
  );

  const acquireRecordingAudio = useCallback(async (): Promise<MediaStream | null> => {
    await unlockAudio();
    const { engine, mic } = ensureNodes();
    const micStream =
      useAudioStore.getState().micReactiveEnabled && mic.isActive() ? mic.getStream() : null;
    return engine.acquireRecordingAudioStream(micStream);
  }, [ensureNodes, unlockAudio]);

  const releaseRecordingAudio = useCallback((): void => {
    engineRef.current?.releaseRecordingMicSource();
  }, []);

  const playSoundCheck = useCallback((): void => {
    void unlockAudio().then(() => {
      sfxRef.current?.playSoundCheck();
    });
  }, [unlockAudio]);

  useEffect(() => {
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        sfxRef.current?.stopAllVoices();
        void engineRef.current?.suspendForHidden();
      } else {
        void engineRef.current?.resumeFromVisible();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      speechRef.current?.stop();
      micRef.current?.stop();
      analyserRef.current?.dispose();
      sfxRef.current?.dispose();
      engineRef.current?.dispose();
    };
  }, []);

  return {
    unlockAudio,
    syncCameraMic,
    syncFileAudio,
    detachInputAudio,
    acquireRecordingAudio,
    releaseRecordingAudio,
    playSoundCheck,
    stepAudioFrame,
  };
}

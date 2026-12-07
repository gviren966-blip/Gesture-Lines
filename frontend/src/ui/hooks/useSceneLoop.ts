import { useEffect, useRef, type RefObject } from 'react';
import { CONFIG } from '@/core/config';
import { StageRenderer, type DevPluckDebugHud } from '@/render/renderer';
import type { CanvasSize } from '@/render/skeletonLayer';
import { useSceneStore } from '@/scene/sceneStore';
import type { AudioController } from '@/ui/hooks/useAudioController';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Drive the 60 fps canvas render loop (energy decay, Stage 5 rendering, Stage 6 audio
 * synthesis/analysis, and dev timing) plus keyboard shortcuts (`Z`, `C`, `Esc`).
 */
export function useSceneLoop(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  canvasSizeRef: RefObject<CanvasSize>,
  audioController: AudioController,
): void {
  const debugOverlayOpenRef = useRef(false);

  useEffect(() => {
    const renderer = new StageRenderer();
    let rafId = 0;
    let lastTickMs = performance.now();
    let sampleWindowStartMs = lastTickMs;
    let renderAccumMs = 0;
    let renderFrames = 0;
    const recentPluckTimes: number[] = [];
    let lastStrength: number | null = null;

    const frame = (nowMs: number): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        rafId = 0;
        return;
      }
      const dtSeconds = Math.max(0, (nowMs - lastTickMs) / CONFIG.smoothing.msPerSecond);
      lastTickMs = nowMs;

      useSceneStore.getState().tick(dtSeconds, nowMs);
      const { plucks, commits } = useSceneStore.getState().consumePendingAudioEvents();

      if (import.meta.env.DEV) {
        const wallNow = performance.now();
        for (const ev of plucks) {
          recentPluckTimes.push(wallNow);
          lastStrength = ev.strength;
        }
        const cutoff = wallNow - CONFIG.smoothing.msPerSecond;
        while (recentPluckTimes.length > 0 && (recentPluckTimes[0] ?? 0) < cutoff) {
          recentPluckTimes.shift();
        }
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const size = canvasSizeRef.current;
      if (ctx && size) {
        const { lines, liveLine, nextHueIndex, intersections } = useSceneStore.getState();
        const { hands } = useTrackingStore.getState();
        const micLevel = audioController.stepAudioFrame(
          lines,
          liveLine,
          intersections,
          plucks,
          commits,
          dtSeconds,
          nowMs,
        );

        let debugHud: DevPluckDebugHud | null = null;
        if (import.meta.env.DEV && debugOverlayOpenRef.current) {
          const vibratingIds = lines
            .filter((line) => (line.vibrationPeakAmpPx ?? 0) > 0 && line.energy > 0)
            .map((line) => line.id.slice(0, 6));
          debugHud = {
            plucksPerSec: recentPluckTimes.length,
            lastStrength,
            vibratingCount: vibratingIds.length,
            vibratingSummary: vibratingIds.join(', '),
          };
        }

        const elapsedRenderMs = renderer.render(ctx, {
          lines,
          liveLine,
          liveHueIndex: nextHueIndex,
          intersections,
          hands,
          plucks,
          showSkeleton: useSettingsStore.getState().showSkeleton,
          micLevel,
          debugHud,
          width: size.width,
          height: size.height,
          dtSeconds,
          nowMs,
        });

        if (import.meta.env.DEV) {
          renderAccumMs += elapsedRenderMs;
          renderFrames += 1;
          if (nowMs - sampleWindowStartMs >= CONFIG.tracking.fpsSampleWindowMs) {
            useTrackingStore.getState().setRenderMs(renderAccumMs / renderFrames);
            sampleWindowStartMs = nowMs;
            renderAccumMs = 0;
            renderFrames = 0;
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return;
      }
      if (rafId === 0) {
        lastTickMs = performance.now();
        rafId = requestAnimationFrame(frame);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    if (document.visibilityState !== 'hidden') {
      rafId = requestAnimationFrame(frame);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
      }
      renderer.reset();
    };
  }, [audioController, canvasRef, canvasSizeRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey || isEditableTarget(event.target)) {
        return;
      }
      const key = event.key;
      const lower = key.toLowerCase();
      if (lower === CONFIG.shortcuts.undo) {
        useSceneStore.getState().undo();
      } else if (lower === CONFIG.shortcuts.clear) {
        useSceneStore.getState().clear();
      } else if (key === CONFIG.shortcuts.cancel) {
        useSceneStore.getState().cancelLiveLine();
      } else if (import.meta.env.DEV && lower === CONFIG.shortcuts.debugOverlay) {
        debugOverlayOpenRef.current = !debugOverlayOpenRef.current;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}

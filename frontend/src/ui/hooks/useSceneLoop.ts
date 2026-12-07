import { useEffect, type RefObject } from 'react';
import { CONFIG } from '@/core/config';
import { drawSimpleLinesLayer } from '@/render/lineLayer';
import { drawSkeletonLayer, type CanvasSize } from '@/render/skeletonLayer';
import { useSceneStore } from '@/scene/sceneStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Drive the 60 fps canvas render loop (energy decay, simple 2 px lines, and skeleton)
 * plus keyboard shortcuts (`Z` = undo, `C` = clear, `Esc` = cancel live line).
 */
export function useSceneLoop(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  canvasSizeRef: RefObject<CanvasSize>,
): void {
  useEffect(() => {
    let rafId = 0;
    let lastTickMs = performance.now();

    const frame = (nowMs: number): void => {
      const dtSeconds = Math.max(0, (nowMs - lastTickMs) / CONFIG.smoothing.msPerSecond);
      lastTickMs = nowMs;

      const scene = useSceneStore.getState();
      scene.tick(dtSeconds, nowMs);

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const size = canvasSizeRef.current;
      if (ctx && size) {
        const { lines, liveLine } = useSceneStore.getState();
        const { hands } = useTrackingStore.getState();
        ctx.clearRect(0, 0, size.width, size.height);
        drawSimpleLinesLayer(ctx, lines, liveLine, size.width, size.height, nowMs);
        drawSkeletonLayer(ctx, hands, size.width, size.height, false);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [canvasRef, canvasSizeRef]);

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
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}

import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark, TrackedHand } from '@/core/types';
import { drawSkeletonLayer, HAND_BONE_CONNECTIONS } from '@/render/skeletonLayer';

function makeTrackedHand(isPinching: boolean): TrackedHand {
  const landmarks: Landmark[] = Array.from({ length: 21 }, (_, idx) => ({
    x: 0.2 + idx * 0.01,
    y: 0.3 + idx * 0.01,
    z: 0,
  }));
  return {
    id: 'hand-1',
    hand: 'right',
    landmarks,
    thumbTip: { x: 0.24, y: 0.34 },
    indexTip: { x: 0.28, y: 0.38 },
    pinchMidpoint: { x: 0.26, y: 0.36 },
    pinchRatio: isPinching ? 0.2 : 0.5,
    isPinching,
    confidence: 0.95,
  };
}

describe('skeletonLayer', () => {
  it('draws separate thumb/index rings when open and merges into one pinch ring when pinching', () => {
    const strokeStyles: Array<string | CanvasGradient | CanvasPattern> = [];
    const fillStyles: Array<string | CanvasGradient | CanvasPattern> = [];
    const arcMock = vi.fn();
    const ctx = {
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: arcMock,
      stroke: vi.fn(() => {
        strokeStyles.push(ctx.strokeStyle);
      }),
      fill: vi.fn(() => {
        fillStyles.push(ctx.fillStyle);
      }),
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 0,
      lineCap: 'butt',
      lineJoin: 'miter',
    } as unknown as CanvasRenderingContext2D;

    drawSkeletonLayer(ctx, [makeTrackedHand(false)], 640, 360);
    expect(HAND_BONE_CONNECTIONS).toHaveLength(21);
    expect(strokeStyles).toEqual([
      CONFIG.theme.skeletonBoneColor,
      CONFIG.theme.pinchRingColor,
      CONFIG.theme.pinchRingColor,
    ]);
    expect(fillStyles).toHaveLength(21);
    expect(fillStyles[0]).toBe(CONFIG.theme.skeletonJointColor);

    strokeStyles.length = 0;
    fillStyles.length = 0;
    drawSkeletonLayer(ctx, [makeTrackedHand(true)], 640, 360);
    expect(strokeStyles).toEqual([CONFIG.theme.skeletonBoneColor, CONFIG.theme.pinchRingColor]);
    expect(arcMock).toHaveBeenLastCalledWith(
      0.26 * 640,
      0.36 * 360,
      CONFIG.skeleton.pinchRingRadiusPx,
      0,
      Math.PI * 2,
    );
  });
});

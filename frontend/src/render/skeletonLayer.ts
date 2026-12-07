import { CONFIG } from '@/core/config';
import type { TrackedHand } from '@/core/types';

/**
 * Coordinate space: MIRRORED normalized [0, 1] coordinates emitted by `HandTracker`.
 * Points map directly onto canvas CSS pixels (`x * width`, `y * height`) with no second flip.
 */

/** Standard 21-landmark MediaPipe hand skeleton bone pairs. */
export const HAND_BONE_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

/** CSS pixel dimensions of a canvas aligned to its host video container. */
export interface CanvasSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Keep `canvas` sized to `target`'s displayed box scaled by `devicePixelRatio`.
 * Returns a cleanup callback that disconnects observers and listeners.
 */
export function observeCanvasSize(
  canvas: HTMLCanvasElement,
  target: HTMLElement,
  onResize?: (size: CanvasSize) => void,
): () => void {
  const sync = (): void => {
    const rect = target.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    onResize?.({ width, height });
  };

  sync();
  const observer = new ResizeObserver(() => {
    sync();
  });
  observer.observe(target);
  window.addEventListener('resize', sync);

  return () => {
    observer.disconnect();
    window.removeEventListener('resize', sync);
  };
}

/**
 * Draw tracked 21-landmark skeletons: thin green bones, red joint dots,
 * and an orange ring around the pinch midpoint while pinching.
 */
export function drawSkeletonLayer(
  ctx: CanvasRenderingContext2D,
  hands: readonly TrackedHand[],
  width: number,
  height: number,
  clear = true,
): void {
  if (clear) {
    ctx.clearRect(0, 0, width, height);
  }
  if (hands.length === 0) {
    return;
  }

  for (const hand of hands) {
    drawBones(ctx, hand, width, height);
    drawJoints(ctx, hand, width, height);
    if (hand.isPinching) {
      drawPinchRing(ctx, hand, width, height);
    }
  }
}

function drawBones(
  ctx: CanvasRenderingContext2D,
  hand: TrackedHand,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.strokeStyle = CONFIG.theme.skeletonBoneColor;
  ctx.lineWidth = CONFIG.skeleton.boneWidthPx;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();

  for (const [startIdx, endIdx] of HAND_BONE_CONNECTIONS) {
    const a = hand.landmarks[startIdx];
    const b = hand.landmarks[endIdx];
    if (!a || !b) {
      continue;
    }
    ctx.moveTo(a.x * width, a.y * height);
    ctx.lineTo(b.x * width, b.y * height);
  }

  ctx.stroke();
  ctx.restore();
}

function drawJoints(
  ctx: CanvasRenderingContext2D,
  hand: TrackedHand,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.fillStyle = CONFIG.theme.skeletonJointColor;
  const radius = CONFIG.skeleton.jointRadiusPx;
  const fullCircle = Math.PI * 2;

  for (const lm of hand.landmarks) {
    ctx.beginPath();
    ctx.arc(lm.x * width, lm.y * height, radius, 0, fullCircle);
    ctx.fill();
  }
  ctx.restore();
}

function drawPinchRing(
  ctx: CanvasRenderingContext2D,
  hand: TrackedHand,
  width: number,
  height: number,
): void {
  ctx.save();
  ctx.strokeStyle = CONFIG.theme.pinchRingColor;
  ctx.lineWidth = CONFIG.skeleton.pinchRingWidthPx;
  ctx.beginPath();
  ctx.arc(
    hand.pinchMidpoint.x * width,
    hand.pinchMidpoint.y * height,
    CONFIG.skeleton.pinchRingRadiusPx,
    0,
    Math.PI * 2,
  );
  ctx.stroke();
  ctx.restore();
}

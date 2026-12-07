import { CONFIG } from '@/core/config';
import { dist, lerp } from '@/core/math/vec';
import type { Landmark, Vec2 } from '@/core/types';

/**
 * Coordinate space: operates on MIRRORED normalized [0, 1] landmarks
 * (distances and ratios are invariant under horizontal mirroring).
 */
export const HAND_LANDMARK_INDEX = {
  wrist: 0,
  thumbTip: 4,
  indexTip: 8,
  middleMcp: 9,
} as const;

const MIDPOINT_T = 0.5;

/** Pinch hysteresis thresholds expressed as thumb-index distance divided by palm size. */
export interface PinchThresholds {
  readonly enterRatio: number;
  readonly exitRatio: number;
}

/** Pure output of pinch detection for a single hand frame. */
export interface PinchState {
  readonly isPinching: boolean;
  readonly pinchPoint: Vec2;
  readonly ratio: number;
}

/**
 * Detect thumb-index pinch state with hysteresis to prevent threshold flicker.
 * Enters pinch below `enterRatio` and exits only above `exitRatio`.
 */
export function detectPinch(
  landmarks: readonly Landmark[],
  wasPinching: boolean,
  thresholds: PinchThresholds = CONFIG.pinch,
): PinchState {
  const wrist = landmarks[HAND_LANDMARK_INDEX.wrist];
  const thumbTip = landmarks[HAND_LANDMARK_INDEX.thumbTip];
  const indexTip = landmarks[HAND_LANDMARK_INDEX.indexTip];
  const middleMcp = landmarks[HAND_LANDMARK_INDEX.middleMcp];

  if (!wrist || !thumbTip || !indexTip || !middleMcp) {
    return {
      isPinching: false,
      pinchPoint: { x: 0, y: 0 },
      ratio: Number.POSITIVE_INFINITY,
    };
  }

  const pinchPoint = lerp(thumbTip, indexTip, MIDPOINT_T);
  const palmSize = dist(wrist, middleMcp);
  if (palmSize <= CONFIG.math.epsilon) {
    return {
      isPinching: false,
      pinchPoint,
      ratio: Number.POSITIVE_INFINITY,
    };
  }

  const ratio = dist(thumbTip, indexTip) / palmSize;
  const isPinching = wasPinching ? ratio <= thresholds.exitRatio : ratio < thresholds.enterRatio;

  return { isPinching, pinchPoint, ratio };
}

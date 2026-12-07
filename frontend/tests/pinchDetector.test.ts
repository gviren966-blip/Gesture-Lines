import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark } from '@/core/types';
import { detectPinch } from '@/vision/pinchDetector';

function makeHandLandmarks(pinchDistance: number, palmSize = 0.2): Landmark[] {
  const landmarks: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[0] = { x: 0.5, y: 0.5 + palmSize, z: 0 };
  landmarks[9] = { x: 0.5, y: 0.5, z: 0 };
  landmarks[4] = { x: 0.4, y: 0.3, z: 0 };
  landmarks[8] = { x: 0.4 + pinchDistance, y: 0.3, z: 0 };
  return landmarks;
}

describe('pinchDetector', () => {
  it('computes midpoint and enters pinch below enterRatio', () => {
    const lm = makeHandLandmarks(0.04, 0.2); // ratio = 0.20 < 0.25
    const result = detectPinch(lm, false);
    expect(result.isPinching).toBe(true);
    expect(result.ratio).toBeCloseTo(0.2, 6);
    expect(result.pinchPoint.x).toBeCloseTo(0.42, 6);
    expect(result.pinchPoint.y).toBeCloseTo(0.3, 6);
  });

  it('applies hysteresis so jitter inside [enterRatio, exitRatio] does not flicker', () => {
    const palmSize = 0.2;
    const sequenceRatios = [0.3, 0.26, 0.24, 0.26, 0.34, 0.27, 0.33, 0.25, 0.36, 0.34, 0.26];
    const expectedStates = [false, false, true, true, true, true, true, true, false, false, false];

    let pinching = false;
    const actualStates = sequenceRatios.map((ratio) => {
      const state = detectPinch(makeHandLandmarks(ratio * palmSize, palmSize), pinching);
      pinching = state.isPinching;
      return state.isPinching;
    });

    expect(actualStates).toEqual(expectedStates);
    expect(CONFIG.pinch.enterRatio).toBeLessThan(CONFIG.pinch.exitRatio);
  });

  it('guards degenerate zero palm size and missing landmarks without NaN', () => {
    const lm = makeHandLandmarks(0, 0);
    const result = detectPinch(lm, true);
    expect(result.isPinching).toBe(false);
    expect(Number.isNaN(result.ratio)).toBe(false);

    const empty = detectPinch([], false);
    expect(empty.isPinching).toBe(false);
    expect(empty.ratio).toBe(Number.POSITIVE_INFINITY);
  });
});

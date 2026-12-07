import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { TrackedHand } from '@/core/types';
import { createLine } from '@/scene/lineModel';
import { PluckDetector } from '@/scene/pluck';

function handWithTip(id: string, x: number, y: number): TrackedHand {
  return {
    id,
    hand: 'right',
    landmarks: [],
    thumbTip: { x, y },
    indexTip: { x, y },
    pinchMidpoint: { x, y },
    pinchRatio: 0.6,
    isPinching: false,
    confidence: 0.95,
  };
}

describe('PluckDetector', () => {
  it('emits pluck with position along line when a moving fingertip crosses a line', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    // Frame 1: above the line at x = 0.5 (midpoint along line => positionT = 0.5).
    expect(detector.step([handWithTip('h1', 0.5, 0.4)], [line], 1000)).toEqual([]);

    // Frame 2 (16ms later): sweeps fast across the line to y = 0.6.
    const events = detector.step([handWithTip('h1', 0.5, 0.6)], [line], 1016);
    expect(events).toHaveLength(1);
    expect(events[0]?.lineId).toBe('l1');
    expect(events[0]?.positionT).toBeCloseTo(0.5, 6);
  });

  it('ignores resting or slow fingertips below velocity threshold', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    detector.step([handWithTip('h1', 0.5, 0.5)], [line], 1000);
    // Tiny drift over 100ms -> speed 0.01 / 0.1s = 0.1 < 0.35.
    const events = detector.step([handWithTip('h1', 0.5, 0.501)], [line], 1100);
    expect(events).toEqual([]);
  });

  it('debounces consecutive plucks per line for >= 250ms', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    detector.step([handWithTip('h1', 0.4, 0.4)], [line], 1000);
    expect(detector.step([handWithTip('h1', 0.4, 0.6)], [line], 1016)).toHaveLength(1);

    // Cross again 100ms later (< 250ms): debounced.
    expect(detector.step([handWithTip('h1', 0.4, 0.4)], [line], 1116)).toEqual([]);

    // Cross after >= 250ms: allowed again.
    const second = detector.step(
      [handWithTip('h1', 0.4, 0.6)],
      [line],
      1016 + CONFIG.pluck.debounceMs,
    );
    expect(second).toHaveLength(1);
  });

  it('emits nothing when pluckEnabled option is false', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');
    const disabled = {
      enabled: false,
      hitThresholdNorm: CONFIG.pluck.hitThresholdNorm,
      minSpeedNormPerSec: CONFIG.pluck.minSpeedNormPerSec,
      debounceMs: CONFIG.pluck.debounceMs,
    };

    detector.step([handWithTip('h1', 0.5, 0.4)], [line], 1000, disabled);
    expect(detector.step([handWithTip('h1', 0.5, 0.6)], [line], 1016, disabled)).toEqual([]);
  });
});

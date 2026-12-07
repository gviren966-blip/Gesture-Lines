import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark, TrackedHand, Vec2 } from '@/core/types';
import { createLine } from '@/scene/lineModel';
import { PluckDetector } from '@/scene/pluck';

function makeHand(id: string, overrides: Readonly<Record<number, Vec2>>): TrackedHand {
  const landmarks: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  for (const [idxStr, pos] of Object.entries(overrides)) {
    landmarks[Number(idxStr)] = { x: pos.x, y: pos.y, z: 0 };
  }
  const thumb = overrides[4] ?? { x: 0, y: 0 };
  const index = overrides[8] ?? { x: 0, y: 0 };
  return {
    id,
    hand: 'right',
    landmarks,
    thumbTip: thumb,
    indexTip: index,
    pinchMidpoint: index,
    pinchRatio: 0.6,
    isPinching: false,
    confidence: 0.95,
  };
}

describe('PluckDetector', () => {
  it('detects all five configured fingertips and reports normalized speed and positionAlongLine', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    for (const finger of CONFIG.pluck.fingertips) {
      detector.reset();
      detector.step([makeHand('h1', { [finger]: { x: 0.5, y: 0.4 } })], [line], 1000);
      const events = detector.step(
        [makeHand('h1', { [finger]: { x: 0.5, y: 0.6 } })],
        [line],
        1016,
      );
      expect(events).toHaveLength(1);
      expect(events[0]?.lineId).toBe('l1');
      expect(events[0]?.fingerIndex).toBe(finger);
      expect(events[0]?.positionAlongLine).toBeCloseTo(0.5, 6);
      expect(events[0]?.speed).toBeGreaterThan(0);
      expect(events[0]?.speed).toBeLessThanOrEqual(1);
      expect(events[0]?.timestamp).toBe(1016);
    }
  });

  it('ignores resting or slow fingertips below velocity threshold', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.5 } })], [line], 1000);
    const events = detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.501 } })], [line], 1100);
    expect(events).toEqual([]);
  });

  it('debounces consecutive plucks per line for >= 250ms', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    detector.step([makeHand('h1', { 8: { x: 0.4, y: 0.4 } })], [line], 1000);
    expect(detector.step([makeHand('h1', { 8: { x: 0.4, y: 0.6 } })], [line], 1016)).toHaveLength(
      1,
    );
    expect(detector.step([makeHand('h1', { 8: { x: 0.4, y: 0.4 } })], [line], 1116)).toEqual([]);

    const second = detector.step(
      [makeHand('h1', { 8: { x: 0.4, y: 0.6 } })],
      [line],
      1016 + CONFIG.pluck.debounceMs,
    );
    expect(second).toHaveLength(1);
  });

  it('emits events for two lines crossed by a single finger sweep in one frame', () => {
    const detector = new PluckDetector();
    const l1 = createLine({ x: 0.1, y: 0.4 }, { x: 0.9, y: 0.4 }, 0, 100, 'l1');
    const l2 = createLine({ x: 0.1, y: 0.6 }, { x: 0.9, y: 0.6 }, 1, 100, 'l2');

    detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.3 } })], [l1, l2], 1000);
    const events = detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.7 } })], [l1, l2], 1020);
    expect(events.map((e) => e.lineId)).toEqual(['l1', 'l2']);
    expect(events.every((e) => e.fingerIndex === 8)).toBe(true);
  });

  it('emits one event per finger when two fingers cross the same line in one frame', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 0, 100, 'l1');

    detector.step(
      [makeHand('h1', { 8: { x: 0.3, y: 0.4 }, 12: { x: 0.7, y: 0.4 } })],
      [line],
      1000,
    );
    const events = detector.step(
      [makeHand('h1', { 8: { x: 0.3, y: 0.6 }, 12: { x: 0.7, y: 0.6 } })],
      [line],
      1016,
    );
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.fingerIndex)).toEqual([8, 12]);
    expect(events[0]?.positionAlongLine).toBeCloseTo(0.25, 6);
    expect(events[1]?.positionAlongLine).toBeCloseTo(0.75, 6);
  });

  it('emits nothing when pluckEnabled is false', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');
    const disabled = {
      enabled: false,
      fingertips: CONFIG.pluck.fingertips,
      hitThresholdNorm: CONFIG.pluck.hitThresholdNorm,
      minSpeedNormPerSec: CONFIG.pluck.minSpeedNormPerSec,
      maxSpeedNormPerSec: CONFIG.pluck.maxSpeedNormPerSec,
      debounceMs: CONFIG.pluck.debounceMs,
    };

    detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.4 } })], [line], 1000, disabled);
    expect(
      detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.6 } })], [line], 1016, disabled),
    ).toEqual([]);
  });
});

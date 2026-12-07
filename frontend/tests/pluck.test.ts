import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark, TrackedHand, Vec2 } from '@/core/types';
import { createLine } from '@/scene/lineModel';
import { PluckDetector } from '@/scene/pluck';
import { rawDetectionToMirrored } from '@/vision/handPostProcessor';

const VIEWPORT = { width: 1280, height: 720 };

function makeHand(
  id: string,
  overrides: Readonly<Record<number, Vec2>>,
  isPinching = false,
): TrackedHand {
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
    pinchRatio: isPinching ? 0.18 : 0.6,
    isPinching,
    confidence: 0.95,
  };
}

describe('PluckDetector (swept pixel-space detection)', () => {
  it('detects a fast swipe across a line in pixel space for fingers 8, 12, 16, 20', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');
    expect(CONFIG.pluck.fingertips).toEqual([8, 12, 16, 20]);

    for (const finger of CONFIG.pluck.fingertips) {
      detector.reset();
      detector.step([makeHand('h1', { [finger]: { x: 0.5, y: 0.1 } })], [line], 1000, VIEWPORT);
      // Fast sweep skipping completely past the line in a single frame.
      const events = detector.step(
        [makeHand('h1', { [finger]: { x: 0.5, y: 0.9 } })],
        [line],
        1016,
        VIEWPORT,
      );
      expect(events).toHaveLength(1);
      expect(events[0]?.lineId).toBe('l1');
      expect(events[0]?.fingerIndex).toBe(finger);
      expect(events[0]?.positionAlongLine).toBeCloseTo(0.5, 6);
      expect(events[0]?.strength).toBeGreaterThanOrEqual(CONFIG.pluck.minStrength);
      expect(events[0]?.strength).toBeLessThanOrEqual(1);
    }
  });

  it('triggers a slow touch within touchRadiusPx with minimum strength >= 0.25', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 100, 'l1');

    // Move gently from ~25px above to ~10px above (< touchRadiusPx = 20px), without crossing.
    detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.5 - 25 / 720 } })], [line], 1000, VIEWPORT);
    const events = detector.step(
      [makeHand('h1', { 8: { x: 0.5, y: 0.5 - 10 / 720 } })],
      [line],
      1100,
      VIEWPORT,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.strength).toBeCloseTo(CONFIG.pluck.minStrength, 6);
  });

  it('crosses two lines in one swipe and ignores fingers that never touch', () => {
    const detector = new PluckDetector();
    const l1 = createLine({ x: 0.1, y: 0.4 }, { x: 0.9, y: 0.4 }, 0, 100, 'l1');
    const l2 = createLine({ x: 0.1, y: 0.6 }, { x: 0.9, y: 0.6 }, 1, 100, 'l2');

    // Never touches: moving parallel far above both lines.
    detector.step([makeHand('h1', { 8: { x: 0.2, y: 0.1 } })], [l1, l2], 900, VIEWPORT);
    expect(
      detector.step([makeHand('h1', { 8: { x: 0.8, y: 0.1 } })], [l1, l2], 920, VIEWPORT),
    ).toEqual([]);

    detector.reset();
    detector.step([makeHand('h1', { 8: { x: 0.5, y: 0.3 } })], [l1, l2], 1000, VIEWPORT);
    const events = detector.step(
      [makeHand('h1', { 8: { x: 0.5, y: 0.7 } })],
      [l1, l2],
      1020,
      VIEWPORT,
    );
    expect(events.map((e) => e.lineId)).toEqual(['l1', 'l2']);
  });

  it('excludes pinching hands so stretching never plucks by accident', () => {
    const detector = new PluckDetector();
    const line = createLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 0, 100, 'l1');

    detector.step(
      [makeHand('h1', { 8: { x: 0.5, y: 0.3 }, 12: { x: 0.5, y: 0.3 } }, true)],
      [line],
      1000,
      VIEWPORT,
    );
    const duringPinch = detector.step(
      [makeHand('h1', { 8: { x: 0.5, y: 0.7 }, 12: { x: 0.5, y: 0.7 } }, true)],
      [line],
      1016,
      VIEWPORT,
    );
    expect(duringPinch).toEqual([]);

    // Releasing pinch on a frame far away resets stale pinch trail rather than sweeping across.
    const releaseFrame = detector.step(
      [makeHand('h1', { 8: { x: 0.5, y: 0.9 } }, false)],
      [line],
      1032,
      VIEWPORT,
    );
    expect(releaseFrame).toEqual([]);
  });

  it('works cleanly in mirrored space from raw landmarks and debounces per (line, finger)', () => {
    const detector = new PluckDetector();
    const rightLine = createLine({ x: 0.65, y: 0.5 }, { x: 0.95, y: 0.5 }, 0, 100, 'l1');

    const rawFrame = (y: number) => {
      const rawLm: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0.2, y, z: 0 }));
      return rawDetectionToMirrored({ handedness: 'Right', confidence: 0.95, landmarks: rawLm });
    };

    const m1 = rawFrame(0.3);
    const m2 = rawFrame(0.7);
    detector.step(
      [makeHand('h1', { 8: m1.landmarks[8] ?? { x: 0, y: 0 } })],
      [rightLine],
      1000,
      VIEWPORT,
    );
    const hit1 = detector.step(
      [
        makeHand('h1', {
          8: m2.landmarks[8] ?? { x: 0, y: 0 },
          12: m1.landmarks[12] ?? { x: 0, y: 0 },
        }),
      ],
      [rightLine],
      1016,
      VIEWPORT,
    );
    expect(hit1).toHaveLength(1);
    expect(hit1[0]?.fingerIndex).toBe(8);

    // Same finger < 120ms is debounced; different finger 12 fires independently.
    const hit2 = detector.step(
      [makeHand('h1', { 8: { x: 0.8, y: 0.3 }, 12: { x: 0.8, y: 0.7 } })],
      [rightLine],
      1032,
      VIEWPORT,
    );
    expect(hit2.map((e) => e.fingerIndex)).toEqual([12]);

    // After debounceMs (120ms), finger 8 plucks again.
    const hit3 = detector.step(
      [makeHand('h1', { 8: { x: 0.8, y: 0.7 } })],
      [rightLine],
      1016 + CONFIG.pluck.debounceMs,
      VIEWPORT,
    );
    expect(hit3.map((e) => e.fingerIndex)).toEqual([8]);
  });
});

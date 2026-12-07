import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark } from '@/core/types';
import {
  HandPostProcessor,
  rawDetectionToMirrored,
  type RawHandDetection,
} from '@/vision/handTracker';

function makeRawHand(
  wristX: number,
  wristY: number,
  handedness: 'Left' | 'Right',
): RawHandDetection {
  const landmarks: Landmark[] = Array.from({ length: 21 }, (_, idx) => ({
    x: wristX + idx * 0.002,
    y: wristY - idx * 0.005,
    z: 0,
  }));
  landmarks[0] = { x: wristX, y: wristY, z: 0 };
  landmarks[9] = { x: wristX, y: wristY - 0.2, z: 0 };
  landmarks[4] = { x: wristX + 0.01, y: wristY - 0.1, z: 0 };
  landmarks[8] = { x: wristX + 0.03, y: wristY - 0.1, z: 0 };
  return { handedness, confidence: 0.95, landmarks };
}

describe('handTracker post-processing', () => {
  it('mirrors X coordinates and handedness once in rawDetectionToMirrored', () => {
    const raw = makeRawHand(0.2, 0.7, 'Left');
    const mirrored = rawDetectionToMirrored(raw);
    expect(mirrored.hand).toBe('right');
    expect(mirrored.landmarks[0]?.x).toBeCloseTo(0.8, 6);
    expect(mirrored.landmarks[0]?.y).toBeCloseTo(0.7, 6);
  });

  it('retains stable hand IDs across frames and smooths landmark jumps', () => {
    const processor = new HandPostProcessor(500);
    const first = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000);
    expect(first).toHaveLength(1);
    const id1 = first[0]?.id;

    // Slight movement + jitter should preserve ID and damp the step.
    const second = processor.process([makeRawHand(0.25, 0.7, 'Left')], 1016);
    expect(second[0]?.id).toBe(id1);
    expect(second[0]?.landmarks[0]?.x).toBeLessThan(0.8);
    expect(second[0]?.landmarks[0]?.x).toBeGreaterThan(0.75);
  });

  it('resets hand slot and filters after absence exceeding filterResetTimeoutMs', () => {
    const timeout = CONFIG.tracking.filterResetTimeoutMs;
    const processor = new HandPostProcessor(timeout);

    const frame1 = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000);
    const firstId = frame1[0]?.id;

    // Disappear for longer than timeout -> next detection gets a fresh slot/filter.
    const frame2 = processor.process([], 1000 + timeout + 50);
    expect(frame2).toHaveLength(0);

    const frame3 = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000 + timeout + 100);
    expect(frame3).toHaveLength(1);
    expect(frame3[0]?.id).not.toBe(firstId);
    // Fresh One Euro filter passes first sample straight through without lag.
    expect(frame3[0]?.landmarks[0]?.x).toBeCloseTo(0.8, 6);
  });
});

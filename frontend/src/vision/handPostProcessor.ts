import { CONFIG } from '@/core/config';
import { OneEuroFilter } from '@/core/math/oneEuro';
import { dist } from '@/core/math/vec';
import type { Hand, Landmark, TrackedHand, Vec2 } from '@/core/types';
import { detectPinch, HAND_LANDMARK_INDEX } from '@/vision/pinchDetector';

/**
 * Coordinate space boundary:
 * - MediaPipe evaluates RAW unmirrored `<video>` frames directly.
 * - `rawDetectionToMirrored` converts landmarks (`x -> 1 - x`) and handedness
 *   (`Left <-> Right`) ONCE, in one place, into MIRRORED normalized [0, 1] display space.
 * - All exported `TrackedHand` values are in MIRRORED normalized [0, 1] space.
 */
export interface RawHandDetection {
  readonly handedness: string;
  readonly confidence: number;
  readonly landmarks: readonly Landmark[];
}

interface LandmarkFilterTriple {
  readonly x: OneEuroFilter;
  readonly y: OneEuroFilter;
  readonly z: OneEuroFilter;
}

interface HandSlot {
  readonly id: string;
  lastSeenMs: number;
  anchor: Vec2;
  isPinching: boolean;
  filters: LandmarkFilterTriple[];
}

function mirrorHandedness(rawLabel: string): Hand {
  // MediaPipe evaluates raw unflipped video; swap Left/Right to match the mirrored user view.
  return rawLabel.toLowerCase() === 'left' ? 'right' : 'left';
}

/** Convert a raw MediaPipe detection once into mirrored display space. */
export function rawDetectionToMirrored(raw: RawHandDetection): {
  hand: Hand;
  confidence: number;
  landmarks: Landmark[];
} {
  return {
    hand: mirrorHandedness(raw.handedness),
    confidence: raw.confidence,
    landmarks: raw.landmarks.map((lm) => ({ x: 1 - lm.x, y: lm.y, z: lm.z })),
  };
}

function createLandmarkFilters(count: number): LandmarkFilterTriple[] {
  return Array.from({ length: count }, () => ({
    x: new OneEuroFilter(),
    y: new OneEuroFilter(),
    z: new OneEuroFilter(),
  }));
}

/**
 * Pure per-hand tracking post-processor: converts raw detections to mirrored space,
 * assigns stable IDs, smooths landmarks with One Euro filters, and expires stale slots.
 */
export class HandPostProcessor {
  private readonly slots = new Map<string, HandSlot>();
  private nextSlotId = 1;
  private readonly resetTimeoutMs: number;

  constructor(resetTimeoutMs = CONFIG.tracking.filterResetTimeoutMs) {
    this.resetTimeoutMs = resetTimeoutMs;
  }

  /** Process raw frame detections at `timestampMs` into smoothed `TrackedHand[]`. */
  process(detections: readonly RawHandDetection[], timestampMs: number): TrackedHand[] {
    for (const [id, slot] of this.slots) {
      if (timestampMs - slot.lastSeenMs > this.resetTimeoutMs) {
        this.slots.delete(id);
      }
    }

    const usedSlotIds = new Set<string>();
    const output: TrackedHand[] = [];

    for (const raw of detections) {
      const mirrored = rawDetectionToMirrored(raw);
      const wrist = mirrored.landmarks[HAND_LANDMARK_INDEX.wrist] ?? { x: 0, y: 0, z: 0 };
      const slot = this.matchOrCreateSlot(
        wrist,
        mirrored.landmarks.length,
        timestampMs,
        usedSlotIds,
      );

      if (slot.filters.length !== mirrored.landmarks.length) {
        slot.filters = createLandmarkFilters(mirrored.landmarks.length);
      }

      const smoothed = mirrored.landmarks.map((lm, idx) => {
        const filter = slot.filters[idx];
        if (!filter) {
          return lm;
        }
        return {
          x: filter.x.filter(lm.x, timestampMs),
          y: filter.y.filter(lm.y, timestampMs),
          z: filter.z.filter(lm.z, timestampMs),
        };
      });

      const pinch = detectPinch(smoothed, slot.isPinching);
      slot.isPinching = pinch.isPinching;
      slot.anchor = smoothed[HAND_LANDMARK_INDEX.wrist] ?? wrist;
      slot.lastSeenMs = timestampMs;

      const thumbTip = smoothed[HAND_LANDMARK_INDEX.thumbTip] ?? pinch.pinchPoint;
      const indexTip = smoothed[HAND_LANDMARK_INDEX.indexTip] ?? pinch.pinchPoint;
      output.push({
        id: slot.id,
        hand: mirrored.hand,
        landmarks: smoothed,
        thumbTip: { x: thumbTip.x, y: thumbTip.y },
        indexTip: { x: indexTip.x, y: indexTip.y },
        pinchMidpoint: pinch.pinchPoint,
        pinchRatio: pinch.ratio,
        isPinching: pinch.isPinching,
        confidence: mirrored.confidence,
      });
    }
    return output;
  }

  /** Clear all cached hand slots and One Euro filters. */
  reset(): void {
    this.slots.clear();
  }

  private matchOrCreateSlot(
    anchor: Vec2,
    landmarkCount: number,
    timestampMs: number,
    usedSlotIds: Set<string>,
  ): HandSlot {
    let bestSlot: HandSlot | null = null;
    let bestDist: number = CONFIG.tracking.handMatchMaxDist;
    for (const slot of this.slots.values()) {
      if (usedSlotIds.has(slot.id)) {
        continue;
      }
      const d = dist(slot.anchor, anchor);
      if (d <= bestDist) {
        bestDist = d;
        bestSlot = slot;
      }
    }

    if (bestSlot) {
      usedSlotIds.add(bestSlot.id);
      return bestSlot;
    }

    const id = `hand-${String(this.nextSlotId)}`;
    this.nextSlotId += 1;
    const created: HandSlot = {
      id,
      lastSeenMs: timestampMs,
      anchor,
      isPinching: false,
      filters: createLandmarkFilters(landmarkCount),
    };
    this.slots.set(id, created);
    usedSlotIds.add(id);
    return created;
  }
}

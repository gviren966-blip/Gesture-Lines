import { CONFIG } from '@/core/config';
import { pointToSegmentDistance, segmentIntersection } from '@/core/math/geometry';
import { dist, dot, lerp, sub } from '@/core/math/vec';
import type { Line, TrackedHand, Vec2 } from '@/core/types';

/** Event emitted when a fast-moving index fingertip plucks a committed line. */
export interface PluckEvent {
  readonly lineId: string;
  readonly handId: string;
  readonly positionT: number;
  readonly point: Vec2;
  readonly timestampMs: number;
}

/** Tunable thresholds for pure pluck detection. */
export interface PluckOptions {
  readonly enabled: boolean;
  readonly hitThresholdNorm: number;
  readonly minSpeedNormPerSec: number;
  readonly debounceMs: number;
}

interface TipSample {
  readonly pos: Vec2;
  readonly timestampMs: number;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function projectionParameter(point: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const lenSq = dot(ab, ab);
  if (lenSq <= CONFIG.math.epsilon) {
    return 0;
  }
  return clampUnit(dot(sub(point, a), ab) / lenSq);
}

/**
 * Pure fingertip pluck detector (no DOM or store side effects).
 * Coordinate space: MIRRORED normalized [0, 1] coordinates.
 */
export class PluckDetector {
  private readonly prevTipByHand = new Map<string, TipSample>();
  private readonly lastPluckByLine = new Map<string, number>();

  /**
   * Check whether any moving index fingertip (landmark 8) crossed or brushed an active line.
   * Returns emitted `PluckEvent[]` debounced per line.
   */
  step(
    hands: readonly TrackedHand[],
    lines: readonly Line[],
    timestampMs: number,
    options: PluckOptions = {
      enabled: CONFIG.pluck.pluckEnabled,
      hitThresholdNorm: CONFIG.pluck.hitThresholdNorm,
      minSpeedNormPerSec: CONFIG.pluck.minSpeedNormPerSec,
      debounceMs: CONFIG.pluck.debounceMs,
    },
  ): PluckEvent[] {
    if (!options.enabled) {
      this.prevTipByHand.clear();
      return [];
    }

    const activeHandIds = new Set(hands.map((h) => h.id));
    for (const key of this.prevTipByHand.keys()) {
      if (!activeHandIds.has(key)) {
        this.prevTipByHand.delete(key);
      }
    }

    const activeLines = lines.filter((line) => line.evictingAt === null);
    const events: PluckEvent[] = [];

    for (const hand of hands) {
      const tip = hand.indexTip;
      const prev = this.prevTipByHand.get(hand.id);
      this.prevTipByHand.set(hand.id, { pos: tip, timestampMs });

      if (!prev) {
        continue;
      }
      const dtSeconds = (timestampMs - prev.timestampMs) / CONFIG.smoothing.msPerSecond;
      if (dtSeconds <= CONFIG.math.epsilon) {
        continue;
      }

      const speed = dist(tip, prev.pos) / dtSeconds;
      if (speed < options.minSpeedNormPerSec) {
        continue;
      }

      for (const line of activeLines) {
        const lastPluck = this.lastPluckByLine.get(line.id);
        if (lastPluck !== undefined && timestampMs - lastPluck < options.debounceMs) {
          continue;
        }

        const crossing = segmentIntersection(prev.pos, tip, line.a, line.b);
        const nearTip = pointToSegmentDistance(tip, line.a, line.b) <= options.hitThresholdNorm;
        if (!crossing && !nearTip) {
          continue;
        }

        const hitPoint = crossing ?? tip;
        const positionT = projectionParameter(hitPoint, line.a, line.b);
        this.lastPluckByLine.set(line.id, timestampMs);
        events.push({
          lineId: line.id,
          handId: hand.id,
          positionT,
          point: lerp(line.a, line.b, positionT),
          timestampMs,
        });
      }
    }

    return events;
  }

  /** Clear tracked fingertip velocity and per-line debounce history. */
  reset(): void {
    this.prevTipByHand.clear();
    this.lastPluckByLine.clear();
  }
}

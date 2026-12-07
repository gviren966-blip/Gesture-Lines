import { CONFIG } from '@/core/config';
import { pointToSegmentDistance, segmentIntersection } from '@/core/math/geometry';
import { dist, dot, lerp, sub } from '@/core/math/vec';
import type { Line, TrackedHand, Vec2 } from '@/core/types';

/** Event emitted when a moving fingertip crosses or brushes a committed line. */
export interface PluckEvent {
  readonly lineId: string;
  readonly handId: string;
  readonly fingerIndex: number;
  readonly positionAlongLine: number;
  readonly speed: number;
  readonly point: Vec2;
  readonly timestamp: number;
}

/** Tunable thresholds for pure fingertip pluck detection. */
export interface PluckOptions {
  readonly enabled: boolean;
  readonly fingertips: readonly number[];
  readonly hitThresholdNorm: number;
  readonly minSpeedNormPerSec: number;
  readonly maxSpeedNormPerSec: number;
  readonly debounceMs: number;
}

interface TipSample {
  readonly pos: Vec2;
  readonly timestamp: number;
}

const DEFAULT_PLUCK_OPTIONS: PluckOptions = {
  enabled: CONFIG.pluck.pluckEnabled,
  fingertips: CONFIG.pluck.fingertips,
  hitThresholdNorm: CONFIG.pluck.hitThresholdNorm,
  minSpeedNormPerSec: CONFIG.pluck.minSpeedNormPerSec,
  maxSpeedNormPerSec: CONFIG.pluck.maxSpeedNormPerSec,
  debounceMs: CONFIG.pluck.debounceMs,
};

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
 * Pure fingertip pluck detector for all configured fingertips across both hands.
 * Coordinate space: MIRRORED normalized [0, 1] coordinates.
 */
export class PluckDetector {
  private readonly prevTipByFinger = new Map<string, TipSample>();
  private readonly lastPluckByLine = new Map<string, number>();

  /**
   * Detect `(line, finger)` crossings at `timestamp` and emit one `PluckEvent` per hit.
   * Applies per-line debounce across frames while allowing multiple fingers or lines in one frame.
   */
  step(
    hands: readonly TrackedHand[],
    lines: readonly Line[],
    timestamp: number,
    options: PluckOptions = DEFAULT_PLUCK_OPTIONS,
  ): PluckEvent[] {
    if (!options.enabled) {
      this.prevTipByFinger.clear();
      return [];
    }

    const activeHandIds = new Set(hands.map((h) => h.id));
    for (const key of this.prevTipByFinger.keys()) {
      const handId = key.split(':')[0] ?? '';
      if (!activeHandIds.has(handId)) {
        this.prevTipByFinger.delete(key);
      }
    }

    const activeLines = lines.filter((line) => line.evictingAt === null);
    const events: PluckEvent[] = [];
    const pluckedLineIdsThisFrame = new Set<string>();

    for (const hand of hands) {
      for (const fingerIndex of options.fingertips) {
        const landmark = hand.landmarks[fingerIndex];
        if (!landmark) {
          continue;
        }
        const tip: Vec2 = { x: landmark.x, y: landmark.y };
        const fingerKey = `${hand.id}:${String(fingerIndex)}`;
        const prev = this.prevTipByFinger.get(fingerKey);
        this.prevTipByFinger.set(fingerKey, { pos: tip, timestamp });

        if (!prev) {
          continue;
        }
        const dtSeconds = (timestamp - prev.timestamp) / CONFIG.smoothing.msPerSecond;
        if (dtSeconds <= CONFIG.math.epsilon) {
          continue;
        }

        const rawSpeed = dist(tip, prev.pos) / dtSeconds;
        if (rawSpeed < options.minSpeedNormPerSec) {
          continue;
        }
        const normalizedSpeed = clampUnit(rawSpeed / options.maxSpeedNormPerSec);

        for (const line of activeLines) {
          const lastPluck = this.lastPluckByLine.get(line.id);
          if (lastPluck !== undefined && timestamp - lastPluck < options.debounceMs) {
            continue;
          }

          const crossing = segmentIntersection(prev.pos, tip, line.a, line.b);
          const nearTip = pointToSegmentDistance(tip, line.a, line.b) <= options.hitThresholdNorm;
          if (!crossing && !nearTip) {
            continue;
          }

          const hitPoint = crossing ?? tip;
          const positionAlongLine = projectionParameter(hitPoint, line.a, line.b);
          pluckedLineIdsThisFrame.add(line.id);
          events.push({
            lineId: line.id,
            handId: hand.id,
            fingerIndex,
            positionAlongLine,
            speed: normalizedSpeed,
            point: lerp(line.a, line.b, positionAlongLine),
            timestamp,
          });
        }
      }
    }

    for (const lineId of pluckedLineIdsThisFrame) {
      this.lastPluckByLine.set(lineId, timestamp);
    }
    return events;
  }

  /** Clear tracked fingertip velocity and per-line debounce history. */
  reset(): void {
    this.prevTipByFinger.clear();
    this.lastPluckByLine.clear();
  }
}

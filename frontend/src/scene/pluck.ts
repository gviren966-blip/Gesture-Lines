import { CONFIG } from '@/core/config';
import { pointToSegmentDistance, segmentIntersection } from '@/core/math/geometry';
import { dist, dot, lerp, sub } from '@/core/math/vec';
import type { Line, TrackedHand, Vec2 } from '@/core/types';
import type { ViewportSize } from '@/vision/gestureMachine';

/** Event emitted when a non-pinching fingertip sweeps across or touches a committed line. */
export interface PluckEvent {
  readonly lineId: string;
  readonly handId: string;
  readonly fingerIndex: number;
  readonly positionAlongLine: number;
  readonly strength: number;
  readonly point: Vec2;
  readonly timestamp: number;
}

/** Tunable thresholds for pixel-space swept fingertip pluck detection. */
export interface PluckOptions {
  readonly enabled: boolean;
  readonly fingertips: readonly number[];
  readonly touchRadiusPx: number;
  readonly maxSpeedPxPerSec: number;
  readonly minStrength: number;
  readonly debounceMs: number;
}

interface TipSamplePx {
  readonly posPx: Vec2;
  readonly timestamp: number;
}

const DEFAULT_VIEWPORT: ViewportSize = {
  width: CONFIG.camera.width,
  height: CONFIG.camera.height,
};

const DEFAULT_PLUCK_OPTIONS: PluckOptions = {
  enabled: CONFIG.pluck.pluckEnabled,
  fingertips: CONFIG.pluck.fingertips,
  touchRadiusPx: CONFIG.pluck.touchRadiusPx,
  maxSpeedPxPerSec: CONFIG.pluck.maxSpeedPxPerSec,
  minStrength: CONFIG.pluck.minStrength,
  debounceMs: CONFIG.pluck.debounceMs,
};

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function projectionParameter(point: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const lenSq = dot(ab, ab);
  if (lenSq <= CONFIG.math.epsilon) {
    return 0.5;
  }
  return clampUnit(dot(sub(point, a), ab) / lenSq);
}

/**
 * Pixel-space swept fingertip pluck detector.
 * Coordinate space: MIRRORED normalized [0, 1] inputs mapped cleanly into canvas pixel space
 * (`x * width, y * height`) so diagonal geometry & proximity thresholds respect aspect ratio.
 */
export class PluckDetector {
  private readonly prevTipByFinger = new Map<string, TipSamplePx>();
  private readonly lastPluckByLineFinger = new Map<string, number>();

  /**
   * Detect `(line, finger)` swept crossings or slow touches at `timestamp`.
   * Excludes any hand currently pinching/stretching, applies per `(line, finger)` 120 ms debounce,
   * and returns strength clamped in `[minStrength, 1]`.
   */
  step(
    hands: readonly TrackedHand[],
    lines: readonly Line[],
    timestamp: number,
    viewport: ViewportSize = DEFAULT_VIEWPORT,
    options: PluckOptions = DEFAULT_PLUCK_OPTIONS,
  ): PluckEvent[] {
    if (!options.enabled) {
      this.prevTipByFinger.clear();
      return [];
    }

    const width = Math.max(1, viewport.width);
    const height = Math.max(1, viewport.height);

    const activeHandIds = new Set(hands.map((h) => h.id));
    for (const key of this.prevTipByFinger.keys()) {
      const handId = key.split(':')[0] ?? '';
      if (!activeHandIds.has(handId)) {
        this.prevTipByFinger.delete(key);
      }
    }

    const activeLines = lines.filter((line) => line.evictingAt === null);
    const events: PluckEvent[] = [];

    for (const hand of hands) {
      // Never allow pinching/stretching hands to pluck by accident, and clear stale trail on release.
      if (hand.isPinching) {
        this.clearHandHistory(hand.id);
        continue;
      }

      for (const fingerIndex of options.fingertips) {
        const landmark = hand.landmarks[fingerIndex];
        if (!landmark) {
          continue;
        }
        const currPx: Vec2 = { x: landmark.x * width, y: landmark.y * height };
        const fingerKey = `${hand.id}:${String(fingerIndex)}`;
        const prev = this.prevTipByFinger.get(fingerKey);
        this.prevTipByFinger.set(fingerKey, { posPx: currPx, timestamp });

        if (!prev || timestamp <= prev.timestamp) {
          continue;
        }

        const dtSeconds = (timestamp - prev.timestamp) / CONFIG.smoothing.msPerSecond;
        const speedPxPerSec = dist(currPx, prev.posPx) / dtSeconds;
        const rawStrength = speedPxPerSec / options.maxSpeedPxPerSec;
        const strength = Math.max(options.minStrength, Math.min(1, rawStrength));

        for (const line of activeLines) {
          const debounceKey = `${line.id}:${String(fingerIndex)}`;
          const lastPluck = this.lastPluckByLineFinger.get(debounceKey);
          if (lastPluck !== undefined && timestamp - lastPluck < options.debounceMs) {
            continue;
          }

          const lineAPx: Vec2 = { x: line.a.x * width, y: line.a.y * height };
          const lineBPx: Vec2 = { x: line.b.x * width, y: line.b.y * height };
          const crossingPx = segmentIntersection(prev.posPx, currPx, lineAPx, lineBPx);
          const nearTouch =
            !crossingPx && pointToSegmentDistance(currPx, lineAPx, lineBPx) < options.touchRadiusPx;
          if (!crossingPx && !nearTouch) {
            continue;
          }

          const hitPx = crossingPx ?? currPx;
          const positionAlongLine = projectionParameter(hitPx, lineAPx, lineBPx);
          this.lastPluckByLineFinger.set(debounceKey, timestamp);
          events.push({
            lineId: line.id,
            handId: hand.id,
            fingerIndex,
            positionAlongLine,
            strength,
            point: lerp(line.a, line.b, positionAlongLine),
            timestamp,
          });
        }
      }
    }

    return events;
  }

  /** Clear tracked fingertip history and per `(line, finger)` debounce map. */
  reset(): void {
    this.prevTipByFinger.clear();
    this.lastPluckByLineFinger.clear();
  }

  private clearHandHistory(handId: string): void {
    const prefix = `${handId}:`;
    for (const key of this.prevTipByFinger.keys()) {
      if (key.startsWith(prefix)) {
        this.prevTipByFinger.delete(key);
      }
    }
  }
}

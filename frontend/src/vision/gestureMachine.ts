import { CONFIG } from '@/core/config';
import { dist } from '@/core/math/vec';
import type { GesturePhase, TrackedHand, Vec2 } from '@/core/types';

/** Viewport pixel dimensions used solely to enforce `lines.minLengthPx` on commit. */
export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/** Normalized [0, 1] line endpoints produced on stretch commit. */
export interface CommittedLineEndpoints {
  readonly a: Vec2;
  readonly b: Vec2;
}

/** Typed events emitted by `GestureMachine`. */
export type GestureEvent =
  | { readonly type: 'stretchStart' }
  | { readonly type: 'stretchUpdate'; readonly a: Vec2; readonly b: Vec2 }
  | { readonly type: 'commit'; readonly line: CommittedLineEndpoints }
  | { readonly type: 'cancel' };

/** Output returned by `GestureMachine.step` for a single frame. */
export interface GestureStepResult {
  readonly phase: GesturePhase;
  readonly liveLine: CommittedLineEndpoints | null;
  readonly events: readonly GestureEvent[];
}

function orderLeftToRight(p1: Vec2, p2: Vec2): CommittedLineEndpoints {
  return p1.x <= p2.x ? { a: p1, b: p2 } : { a: p2, b: p1 };
}

function pixelLength(endpoints: CommittedLineEndpoints, viewport: ViewportSize): number {
  return dist(
    { x: endpoints.a.x * viewport.width, y: endpoints.a.y * viewport.height },
    { x: endpoints.b.x * viewport.width, y: endpoints.b.y * viewport.height },
  );
}

/**
 * Pure two-hand pinch-to-stretch state machine (no DOM or store side effects).
 * Coordinate space: MIRRORED normalized [0, 1] display space from `TrackedHand[]`.
 * Transitions: `IDLE -> ARMED_ONE -> STRETCHING -> COMMIT -> IDLE`.
 */
export class GestureMachine {
  private phase: GesturePhase = 'IDLE';
  private bothPinchFrames = 0;
  private liveLine: CommittedLineEndpoints | null = null;
  private missingHandSinceMs: number | null = null;

  /** Return the current machine phase (`IDLE`, `ARMED_ONE`, or `STRETCHING`). */
  getPhase(): GesturePhase {
    return this.phase;
  }

  /** Advance the state machine by one frame of tracked hands. */
  step(
    hands: readonly TrackedHand[],
    timestampMs: number,
    viewport: ViewportSize,
  ): GestureStepResult {
    if (this.phase === 'STRETCHING') {
      return this.stepStretching(hands, timestampMs, viewport);
    }

    const pinching = hands.filter((h) => h.isPinching);
    if (pinching.length >= 2 && pinching[0] && pinching[1]) {
      this.bothPinchFrames += 1;
      if (this.bothPinchFrames >= CONFIG.gesture.minPinchHoldFrames) {
        const endpoints = orderLeftToRight(pinching[0].pinchMidpoint, pinching[1].pinchMidpoint);
        this.phase = 'STRETCHING';
        this.liveLine = endpoints;
        this.missingHandSinceMs = null;
        return {
          phase: this.phase,
          liveLine: endpoints,
          events: [
            { type: 'stretchStart' },
            { type: 'stretchUpdate', a: endpoints.a, b: endpoints.b },
          ],
        };
      }
      this.phase = 'ARMED_ONE';
      return { phase: this.phase, liveLine: null, events: [] };
    }

    this.bothPinchFrames = 0;
    this.phase = pinching.length === 1 ? 'ARMED_ONE' : 'IDLE';
    return { phase: this.phase, liveLine: null, events: [] };
  }

  /** Explicitly cancel any active stretch (e.g., via Esc shortcut) without committing. */
  cancel(): GestureStepResult {
    const wasStretching = this.phase === 'STRETCHING';
    this.resetToIdle();
    return {
      phase: this.phase,
      liveLine: null,
      events: wasStretching ? [{ type: 'cancel' }] : [],
    };
  }

  private stepStretching(
    hands: readonly TrackedHand[],
    timestampMs: number,
    viewport: ViewportSize,
  ): GestureStepResult {
    const released = hands.some((h) => !h.isPinching);
    if (released) {
      return this.finishStretch(viewport);
    }

    const pinching = hands.filter((h) => h.isPinching);
    if (pinching.length >= 2 && pinching[0] && pinching[1]) {
      this.missingHandSinceMs = null;
      const endpoints = orderLeftToRight(pinching[0].pinchMidpoint, pinching[1].pinchMidpoint);
      this.liveLine = endpoints;
      return {
        phase: this.phase,
        liveLine: endpoints,
        events: [{ type: 'stretchUpdate', a: endpoints.a, b: endpoints.b }],
      };
    }

    // A hand vanished without opening its pinch: allow brief dropout, else cancel.
    if (this.missingHandSinceMs === null) {
      this.missingHandSinceMs = timestampMs;
    }
    if (timestampMs - this.missingHandSinceMs > CONFIG.gesture.handLostCancelMs) {
      this.resetToIdle();
      return { phase: this.phase, liveLine: null, events: [{ type: 'cancel' }] };
    }

    return { phase: this.phase, liveLine: this.liveLine, events: [] };
  }

  private finishStretch(viewport: ViewportSize): GestureStepResult {
    const candidate = this.liveLine;
    this.phase = 'COMMIT';
    const shouldCommit =
      candidate !== null && pixelLength(candidate, viewport) >= CONFIG.lines.minLengthPx;

    this.resetToIdle();
    if (shouldCommit) {
      return {
        phase: this.phase,
        liveLine: null,
        events: [{ type: 'commit', line: candidate }],
      };
    }
    // Discard short lines silently without emitting commit or cancel.
    return { phase: this.phase, liveLine: null, events: [] };
  }

  private resetToIdle(): void {
    this.phase = 'IDLE';
    this.bothPinchFrames = 0;
    this.liveLine = null;
    this.missingHandSinceMs = null;
  }
}

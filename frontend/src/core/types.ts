import type { GuitarNoteAssignment } from '@/core/audio/guitarTuning';

/**
 * 2D Cartesian point or vector in pixel or normalized coordinates.
 */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/**
 * 3D hand landmark reported by hand tracking.
 */
export interface Landmark {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Handedness identifier.
 */
export type Hand = 'left' | 'right';

/**
 * Tracked hand state derived from a video frame in mirrored normalized [0, 1] display space.
 */
export interface TrackedHand {
  readonly id: string;
  readonly hand: Hand;
  readonly landmarks: readonly Landmark[];
  readonly thumbTip: Vec2;
  readonly indexTip: Vec2;
  readonly pinchMidpoint: Vec2;
  readonly pinchRatio: number;
  readonly isPinching: boolean;
  readonly confidence: number;
}

/**
 * Visual styling properties of a rendered ruler line.
 */
export interface LineStyle {
  readonly color: string;
  readonly paletteIndex: number;
  readonly thicknessPx: number;
  readonly tickSpacingPx: number;
  readonly majorTickEvery: number;
}

/**
 * Resolution-independent line stretched between two normalized [0, 1] endpoints
 * in mirrored display space.
 */
export interface Line {
  readonly id: string;
  readonly a: Vec2;
  readonly b: Vec2;
  readonly hueIndex: number;
  readonly energy: number;
  readonly createdAt: number;
  readonly evictingAt: number | null;
  readonly guitarNote?: GuitarNoteAssignment;
  readonly vibrationPeakAmpPx?: number;
  readonly vibrationPeakPos?: number;
  readonly vibrationElapsedSec?: number;
}

/**
 * Spark particle emitted by intersections or plucks.
 */
export interface Particle {
  readonly pos: Vec2;
  readonly vel: Vec2;
  readonly color: string;
  readonly ageMs: number;
  readonly lifeMs: number;
  readonly sizePx: number;
}

/**
 * States of the two-hand pinch-to-stretch gesture state machine.
 */
export type GesturePhase = 'IDLE' | 'ARMED_ONE' | 'STRETCHING' | 'COMMIT';

/**
 * Persisted line payload exchanged with the backend API.
 */
export interface LineDTO {
  readonly id: string;
  readonly sessionId: string;
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly color: string;
  readonly paletteIndex: number;
  readonly createdAt: string;
}

/**
 * Persisted workspace session returned by the backend API.
 */
export interface Session {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lines?: readonly LineDTO[];
}

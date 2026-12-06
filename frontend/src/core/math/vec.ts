import { CONFIG } from '@/core/config';
import type { Vec2 } from '@/core/types';

/**
 * Add two 2D vectors component-wise.
 */
export function add(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x + b.x, y: a.y + b.y };
}

/**
 * Subtract vector `b` from vector `a`.
 */
export function sub(a: Vec2, b: Vec2): Vec2 {
  return { x: a.x - b.x, y: a.y - b.y };
}

/**
 * Multiply a 2D vector by a scalar.
 */
export function scale(v: Vec2, factor: number): Vec2 {
  return { x: v.x * factor, y: v.y * factor };
}

/**
 * Compute the dot product of two 2D vectors.
 */
export function dot(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

/**
 * Compute the Euclidean length of a 2D vector.
 */
export function length(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

/**
 * Linearly interpolate between `a` and `b` by parameter `t`.
 */
export function lerp(a: Vec2, b: Vec2, t: number): Vec2 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

/**
 * Compute the Euclidean distance between two 2D points.
 */
export function dist(a: Vec2, b: Vec2): number {
  return length(sub(b, a));
}

/**
 * Return a unit vector in the direction of `v`, or the zero vector if length is near zero.
 */
export function normalize(v: Vec2): Vec2 {
  const mag = length(v);
  if (mag <= CONFIG.math.epsilon) {
    return { x: 0, y: 0 };
  }
  return { x: v.x / mag, y: v.y / mag };
}

/**
 * Return the 90-degree counter-clockwise perpendicular vector to `v`.
 */
export function perp(v: Vec2): Vec2 {
  return { x: -v.y, y: v.x };
}

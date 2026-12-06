import { CONFIG } from '@/core/config';
import { dist, dot, lerp, sub } from '@/core/math/vec';
import type { Vec2 } from '@/core/types';

function cross2D(a: Vec2, b: Vec2): number {
  return a.x * b.y - a.y * b.x;
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Compute the intersection point of closed line segments `[a1, a2]` and `[b1, b2]`.
 * Returns `null` when the segments do not intersect or are parallel/collinear.
 */
export function segmentIntersection(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const denom = cross2D(r, s);
  const eps = CONFIG.math.epsilon;

  // Treat parallel and collinear segments as non-crossing so single-point crossings stay unique.
  if (Math.abs(denom) <= eps) {
    return null;
  }

  const delta = sub(b1, a1);
  const t = cross2D(delta, s) / denom;
  const u = cross2D(delta, r) / denom;

  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) {
    return null;
  }

  return lerp(a1, a2, clampUnit(t));
}

/**
 * Compute the minimum Euclidean distance from point `p` to closed segment `[a, b]`.
 */
export function pointToSegmentDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const lenSq = dot(ab, ab);

  if (lenSq <= CONFIG.math.epsilon) {
    return dist(p, a);
  }

  const t = clampUnit(dot(sub(p, a), ab) / lenSq);
  const projection = lerp(a, b, t);
  return dist(p, projection);
}

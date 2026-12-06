import { describe, expect, it } from 'vitest';
import { add, dist, dot, length, lerp, normalize, perp, scale, sub } from '@/core/math/vec';

describe('vec math utilities', () => {
  it('adds and subtracts vectors', () => {
    expect(add({ x: 3, y: -2 }, { x: 1, y: 5 })).toEqual({ x: 4, y: 3 });
    expect(sub({ x: 3, y: -2 }, { x: 1, y: 5 })).toEqual({ x: 2, y: -7 });
  });

  it('scales and computes dot product and length', () => {
    expect(scale({ x: 2, y: -3 }, 4)).toEqual({ x: 8, y: -12 });
    expect(dot({ x: 2, y: 3 }, { x: 4, y: -1 })).toBe(5);
    expect(length({ x: 3, y: 4 })).toBe(5);
  });

  it('linearly interpolates between points', () => {
    const a = { x: 10, y: 20 };
    const b = { x: 30, y: 60 };
    expect(lerp(a, b, 0)).toEqual(a);
    expect(lerp(a, b, 0.5)).toEqual({ x: 20, y: 40 });
    expect(lerp(a, b, 1)).toEqual(b);
  });

  it('computes Euclidean distance', () => {
    expect(dist({ x: 1, y: 2 }, { x: 4, y: 6 })).toBe(5);
    expect(dist({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });

  it('normalizes non-zero vectors and guards zero vectors', () => {
    const unit = normalize({ x: 3, y: 4 });
    expect(unit.x).toBeCloseTo(0.6, 8);
    expect(unit.y).toBeCloseTo(0.8, 8);
    expect(length(unit)).toBeCloseTo(1, 8);

    expect(normalize({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('computes a perpendicular vector preserving length', () => {
    const v = { x: 5, y: -2 };
    const p = perp(v);
    expect(dot(v, p)).toBe(0);
    expect(length(p)).toBeCloseTo(length(v), 8);
    expect(p).toEqual({ x: 2, y: 5 });
  });
});

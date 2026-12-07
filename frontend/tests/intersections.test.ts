import { describe, expect, it } from 'vitest';
import { computeLineIntersections, createIntersectionCache } from '@/scene/intersections';
import { createLine } from '@/scene/lineModel';

describe('intersections', () => {
  it('computes pairwise crossings across active lines and ignores evicting lines', () => {
    const l1 = createLine({ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }, 0, 100, 'l1');
    const l2 = createLine({ x: 0.1, y: 0.9 }, { x: 0.9, y: 0.1 }, 1, 100, 'l2');
    const l3 = {
      ...createLine({ x: 0.5, y: 0.0 }, { x: 0.5, y: 1.0 }, 2, 100, 'l3'),
      evictingAt: 200,
    };

    const hits = computeLineIntersections([l1, l2, l3]);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.lineAId).toBe('l1');
    expect(hits[0]?.lineBId).toBe('l2');
    expect(hits[0]?.point.x).toBeCloseTo(0.5, 6);
    expect(hits[0]?.point.y).toBeCloseTo(0.5, 6);
  });

  it('caches intersection results across energy-only updates and recomputes when lines change', () => {
    const cache = createIntersectionCache();
    const l1 = createLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 0, 100, 'l1');
    const l2 = createLine({ x: 0.5, y: 0.1 }, { x: 0.5, y: 0.9 }, 1, 100, 'l2');

    const first = cache.get([l1, l2]);
    expect(first).toHaveLength(1);

    // Energy decay creates new line objects with unchanged endpoints -> exact cached reference.
    const decayed = cache.get([
      { ...l1, energy: 0.4 },
      { ...l2, energy: 0.2 },
    ]);
    expect(decayed).toBe(first);

    // Adding a third crossing line invalidates the cache.
    const l3 = createLine({ x: 0.2, y: 0.1 }, { x: 0.2, y: 0.9 }, 2, 200, 'l3');
    const updated = cache.get([l1, l2, l3]);
    expect(updated).not.toBe(first);
    expect(updated).toHaveLength(2);
  });
});

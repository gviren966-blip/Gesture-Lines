import { describe, expect, it } from 'vitest';
import { pointToSegmentDistance, segmentIntersection } from '@/core/math/geometry';

describe('geometry utilities', () => {
  describe('segmentIntersection', () => {
    it('finds the intersection of crossing segments', () => {
      const hit = segmentIntersection(
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
        { x: 10, y: 0 },
      );
      expect(hit).not.toBeNull();
      expect(hit?.x).toBeCloseTo(5, 8);
      expect(hit?.y).toBeCloseTo(5, 8);
    });

    it('detects T-junction endpoint intersection', () => {
      const hit = segmentIntersection(
        { x: 0, y: 5 },
        { x: 10, y: 5 },
        { x: 4, y: 5 },
        { x: 4, y: 12 },
      );
      expect(hit).not.toBeNull();
      expect(hit?.x).toBeCloseTo(4, 8);
      expect(hit?.y).toBeCloseTo(5, 8);
    });

    it('returns null for non-intersecting segments whose infinite lines cross', () => {
      const hit = segmentIntersection(
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 5, y: -2 },
        { x: 5, y: 2 },
      );
      expect(hit).toBeNull();
    });

    it('returns null for parallel and collinear overlapping segments', () => {
      expect(
        segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 2 }, { x: 10, y: 2 }),
      ).toBeNull();
      expect(
        segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 0 }, { x: 15, y: 0 }),
      ).toBeNull();
    });
  });

  describe('pointToSegmentDistance', () => {
    it('computes perpendicular distance when projection falls inside the segment', () => {
      expect(pointToSegmentDistance({ x: 5, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(
        4,
        8,
      );
    });

    it('clamps to endpoints when projection falls outside the segment', () => {
      expect(pointToSegmentDistance({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(
        5,
        8,
      );
      expect(pointToSegmentDistance({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(
        5,
        8,
      );
    });

    it('returns zero when point lies directly on the segment', () => {
      expect(pointToSegmentDistance({ x: 3, y: 3 }, { x: 0, y: 0 }, { x: 6, y: 6 })).toBeCloseTo(
        0,
        8,
      );
    });

    it('handles zero-length degenerate segments cleanly', () => {
      expect(pointToSegmentDistance({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBeCloseTo(
        5,
        8,
      );
    });
  });
});

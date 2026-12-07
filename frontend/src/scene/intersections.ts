import { segmentIntersection } from '@/core/math/geometry';
import type { Line, Vec2 } from '@/core/types';

/** Intersection point between two active committed lines in normalized [0, 1] space. */
export interface LineIntersection {
  readonly lineAId: string;
  readonly lineBId: string;
  readonly point: Vec2;
}

/** Compute all pairwise segment intersections across active (non-evicting) lines. */
export function computeLineIntersections(lines: readonly Line[]): LineIntersection[] {
  const active = lines.filter((line) => line.evictingAt === null);
  const hits: LineIntersection[] = [];

  for (let i = 0; i < active.length; i += 1) {
    const lineA = active[i];
    if (!lineA) {
      continue;
    }
    for (let j = i + 1; j < active.length; j += 1) {
      const lineB = active[j];
      if (!lineB) {
        continue;
      }
      const point = segmentIntersection(lineA.a, lineA.b, lineB.a, lineB.b);
      if (point) {
        hits.push({ lineAId: lineA.id, lineBId: lineB.id, point });
      }
    }
  }
  return hits;
}

function geometrySignature(lines: readonly Line[]): string {
  return lines
    .filter((line) => line.evictingAt === null)
    .map(
      (line) =>
        `${line.id}:${String(line.a.x)},${String(line.a.y)},${String(line.b.x)},${String(line.b.y)}`,
    )
    .join('|');
}

/** Memoized intersection cache that recomputes only when line geometry changes. */
export interface IntersectionCache {
  get(lines: readonly Line[]): readonly LineIntersection[];
  reset(): void;
}

/** Create a pure intersection cache ignoring per-frame line energy changes. */
export function createIntersectionCache(): IntersectionCache {
  let cachedSig = '';
  let cachedResult: readonly LineIntersection[] = [];

  return {
    get(lines: readonly Line[]): readonly LineIntersection[] {
      const sig = geometrySignature(lines);
      if (sig === cachedSig) {
        return cachedResult;
      }
      cachedSig = sig;
      cachedResult = computeLineIntersections(lines);
      return cachedResult;
    },
    reset(): void {
      cachedSig = '';
      cachedResult = [];
    },
  };
}

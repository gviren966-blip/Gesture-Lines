import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { pointToSegmentDistance } from '@/core/math/geometry';
import {
  buildLightningArc,
  buildVibratingStringPoints,
  drawLightningArc,
  quantizeArcSeed,
} from '@/render/lightning';

describe('lightning and string vibration', () => {
  it('buildLightningArc is deterministic per seed and empty at energy 0', () => {
    const a = { x: 100, y: 200 };
    const b = { x: 500, y: 200 };

    expect(buildLightningArc(a, b, 0, 42)).toEqual({ main: [], branches: [] });

    const arc1 = buildLightningArc(a, b, 0.9, 123);
    const arc2 = buildLightningArc(a, b, 0.9, 123);
    const arc3 = buildLightningArc(a, b, 0.9, 124);

    expect(arc1).toEqual(arc2);
    expect(arc1.main.length).toBe(2 ** CONFIG.energy.arcIterations + 1);
    expect(arc1.main).not.toEqual(arc3.main);
    expect(quantizeArcSeed(1000, 7)).toBe(quantizeArcSeed(1010, 7));
    expect(quantizeArcSeed(1000, 7)).not.toBe(quantizeArcSeed(1050, 7));
  });

  it('buildVibratingStringPoints returns 24 displaced points when energized and straight line at 0', () => {
    const a = { x: 50, y: 100 };
    const b = { x: 450, y: 100 };

    const straight = buildVibratingStringPoints(a, b, 0, 0.1);
    expect(straight).toEqual([a, b]);

    const wave = buildVibratingStringPoints(a, b, 1, 0.04);
    expect(wave).toHaveLength(CONFIG.energy.stringWavePoints);
    expect(wave[0]).toEqual(a);
    expect(wave[wave.length - 1]).toEqual(b);

    const maxDeviation = Math.max(...wave.map((pt) => pointToSegmentDistance(pt, a, b)));
    expect(maxDeviation).toBeGreaterThan(0.5);

    const later = buildVibratingStringPoints(a, b, 1, 1.5);
    const laterDeviation = Math.max(...later.map((pt) => pointToSegmentDistance(pt, a, b)));
    expect(laterDeviation).toBeLessThan(maxDeviation);
  });

  it('drawLightningArc skips drawing at energy 0 and uses 3 lighter passes when energized', () => {
    const ops: string[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(() => {
        ops.push(ctx.globalCompositeOperation);
      }),
      globalCompositeOperation: 'source-over',
      lineCap: 'butt',
      lineJoin: 'miter',
      shadowColor: '',
      shadowBlur: 0,
      strokeStyle: '',
      lineWidth: 0,
    } as unknown as CanvasRenderingContext2D;

    drawLightningArc(ctx, { main: [], branches: [] }, 1, 0);
    expect(ops).toEqual([]);

    const arc = buildLightningArc({ x: 10, y: 20 }, { x: 200, y: 20 }, 0.8, 77);
    drawLightningArc(ctx, arc, 1, 0.8);
    expect(ops).toEqual(['lighter', 'lighter', 'lighter']);
  });
});

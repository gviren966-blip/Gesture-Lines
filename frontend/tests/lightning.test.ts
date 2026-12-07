import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { pointToSegmentDistance } from '@/core/math/geometry';
import {
  buildLightningArc,
  buildVibratingStringPoints,
  drawLightningArc,
  quantizeArcSeed,
} from '@/render/lightning';

describe('lightning and 32-point string vibration', () => {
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

  it('buildVibratingStringPoints renders 32 points with peak at positionAlongLine and decays to straight line', () => {
    const a = { x: 50, y: 100 };
    const b = { x: 450, y: 100 };

    expect(buildVibratingStringPoints(a, b, 0, 0.1)).toEqual([a, b]);

    // At freqHz = 9 Hz, t = 1/(4*9) = ~0.0278s reaches peak sin(2*pi*9*t) = 1.
    const peakTimeSec = 1 / (4 * CONFIG.vibration.freqHz);
    const leftPluckWave = buildVibratingStringPoints(
      a,
      b,
      CONFIG.vibration.maxAmpPx,
      peakTimeSec,
      0.2,
    );
    expect(leftPluckWave).toHaveLength(CONFIG.vibration.wavePoints);
    expect(leftPluckWave[0]).toEqual(a);
    expect(leftPluckWave[leftPluckWave.length - 1]).toEqual(b);

    let peakIdx = 0;
    let peakDev = 0;
    leftPluckWave.forEach((pt, idx) => {
      const dev = pointToSegmentDistance(pt, a, b);
      if (dev > peakDev) {
        peakDev = dev;
        peakIdx = idx;
      }
    });
    expect(peakDev).toBeGreaterThan(10);
    // Peak should occur near 20% along the 32-point polyline rather than 50%.
    expect(peakIdx / (leftPluckWave.length - 1)).toBeLessThan(0.32);

    const later = buildVibratingStringPoints(a, b, CONFIG.vibration.maxAmpPx, 3.0, 0.2);
    const laterDeviation = Math.max(...later.map((pt) => pointToSegmentDistance(pt, a, b)));
    expect(laterDeviation).toBeLessThan(peakDev);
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

import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { createLine } from '@/scene/lineModel';
import { ParticlePool } from '@/render/particles';

describe('ParticlePool', () => {
  it('caps active particles at maxParticles without allocating past capacity', () => {
    const pool = new ParticlePool(10);
    pool.emitBurst({ x: 100, y: 100 }, 25);
    expect(pool.getCapacity()).toBe(10);
    expect(pool.getActiveCount()).toBe(10);

    // Stepping past sparkLifeMs retires expired sparks.
    pool.step(CONFIG.particles.sparkLifeMs / 500);
    expect(pool.getActiveCount()).toBe(0);
  });

  it('emits along lines and intersections only when line energy > 0.2', () => {
    const pool = new ParticlePool(100);
    const calmLine = {
      ...createLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 0, 100, 'l1'),
      energy: 0.1,
    };
    const hotLine = {
      ...createLine({ x: 0.5, y: 0.1 }, { x: 0.5, y: 0.9 }, 1, 100, 'l2'),
      energy: 0.9,
    };

    pool.emitFromEnergizedLines([calmLine], 800, 600, 0.5);
    expect(pool.getActiveCount()).toBe(0);

    pool.emitFromEnergizedLines([hotLine], 800, 600, 0.25);
    const afterLineCount = pool.getActiveCount();
    expect(afterLineCount).toBeGreaterThan(0);

    pool.emitFromIntersections(
      [{ lineAId: 'l1', lineBId: 'l2', point: { x: 0.5, y: 0.5 } }],
      [calmLine, hotLine],
      800,
      600,
      0.25,
    );
    expect(pool.getActiveCount()).toBeGreaterThan(afterLineCount);
  });

  it('draws active sparks with additive blending', () => {
    const pool = new ParticlePool(20);
    pool.emitBurst({ x: 50, y: 50 }, 3);

    const fillMock = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: fillMock,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
    } as unknown as CanvasRenderingContext2D;

    pool.draw(ctx);
    expect(ctx.globalCompositeOperation).toBe('lighter');
    expect(fillMock).toHaveBeenCalledTimes(3);
  });
});

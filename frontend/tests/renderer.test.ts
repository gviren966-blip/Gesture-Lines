import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { StageRenderer } from '@/render/renderer';
import { createLine } from '@/scene/lineModel';

function makeMockCtx(): CanvasRenderingContext2D {
  return {
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 0,
    lineCap: 'butt',
    lineJoin: 'miter',
    shadowColor: '',
    shadowBlur: 0,
    globalCompositeOperation: 'source-over',
  } as unknown as CanvasRenderingContext2D;
}

describe('StageRenderer', () => {
  it('emits endpoint commit bursts on fresh lines and clears on reset', () => {
    const renderer = new StageRenderer();
    const ctx = makeMockCtx();
    const freshLine = createLine({ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }, 0, 1000, 'l1');

    const renderMs = renderer.render(ctx, {
      lines: [freshLine],
      liveLine: null,
      liveHueIndex: 1,
      intersections: [],
      hands: [],
      width: 1000,
      height: 600,
      dtSeconds: 0.016,
      nowMs: 1016,
    });

    expect(renderMs).toBeGreaterThanOrEqual(0);
    expect(renderer.getActiveParticleCount()).toBeGreaterThanOrEqual(
      CONFIG.particles.commitBurstCount * 2,
    );

    renderer.reset();
    expect(renderer.getActiveParticleCount()).toBe(0);
  });
});

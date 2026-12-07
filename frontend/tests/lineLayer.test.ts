import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { drawSimpleLinesLayer } from '@/render/lineLayer';
import { createLine } from '@/scene/lineModel';

describe('lineLayer (Stage 4 simple segments)', () => {
  it('draws committed lines as solid 2px white and liveLine as dashed 2px white', () => {
    const dashHistory: number[][] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn((dash: number[]) => {
        dashHistory.push(dash);
      }),
      strokeStyle: '',
      lineWidth: 0,
      lineCap: 'butt',
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;

    const committed = createLine({ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.8 }, 2, 1000, 'l1');
    drawSimpleLinesLayer(
      ctx,
      [committed],
      { a: { x: 0.2, y: 0.3 }, b: { x: 0.7, y: 0.4 } },
      1000,
      500,
      1050,
    );

    expect(ctx.strokeStyle).toBe(CONFIG.theme.simpleLineColor);
    expect(ctx.lineWidth).toBe(CONFIG.lines.simpleLineWidthPx);
    expect(dashHistory).toEqual([[], [...CONFIG.lines.previewDashPx]]);
  });
});

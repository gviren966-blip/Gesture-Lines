import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { drawLinesLayer } from '@/render/lineLayer';
import { getBlendedLineRgba, getWhiteRgba } from '@/render/theme';
import { createLine } from '@/scene/lineModel';

function createLineTestCtx(onStroke: (ctx: CanvasRenderingContext2D) => void): {
  ctx: CanvasRenderingContext2D;
  clipMock: ReturnType<typeof vi.fn>;
  fillMock: ReturnType<typeof vi.fn>;
} {
  const clipMock = vi.fn();
  const fillMock = vi.fn();
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: clipMock,
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: fillMock,
    stroke: vi.fn(() => {
      onStroke(ctx);
    }),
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
  return { ctx, clipMock, fillMock };
}

describe('lineLayer (Stage 5 ruler lines and live arc)', () => {
  it('draws near-white calm ruler line at rest and clips safely past viewport', () => {
    const strokes: string[] = [];
    const { ctx, clipMock, fillMock } = createLineTestCtx((c) => {
      strokes.push(typeof c.strokeStyle === 'string' ? c.strokeStyle : '');
    });

    const calmLine = {
      ...createLine({ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }, 2, 1000, 'l1'),
      a: { x: -0.2, y: 0.5 },
      b: { x: 1.2, y: 0.5 },
      energy: 0,
    };

    drawLinesLayer(ctx, {
      lines: [calmLine],
      liveLine: null,
      liveHueIndex: 0,
      liveEnergy: 0.8,
      excitedAtByLineId: new Map(),
      width: 1000,
      height: 500,
      nowMs: 1200,
    });

    expect(clipMock).toHaveBeenCalledTimes(1);
    expect(strokes[0]).toBe(getBlendedLineRgba(2, 0, CONFIG.lines.restOpacity));
    expect(fillMock).toHaveBeenCalledTimes(2);
  });

  it('draws dashed white live line and additive lightning arc while stretching', () => {
    const dashHistory: number[][] = [];
    const ops: string[] = [];
    const { ctx } = createLineTestCtx((c) => {
      const strokeText = typeof c.strokeStyle === 'string' ? c.strokeStyle : '';
      ops.push(`${c.globalCompositeOperation}:${strokeText}`);
    });
    ctx.setLineDash = vi.fn((dash: number[]) => {
      dashHistory.push(dash);
    });

    drawLinesLayer(ctx, {
      lines: [],
      liveLine: { a: { x: 0.2, y: 0.5 }, b: { x: 0.8, y: 0.5 } },
      liveHueIndex: 1,
      liveEnergy: 0.85,
      excitedAtByLineId: new Map(),
      width: 1000,
      height: 500,
      nowMs: 1200,
    });

    expect(dashHistory).toEqual([[...CONFIG.lines.previewDashPx], []]);
    expect(ops[0]).toBe(`source-over:${getWhiteRgba(CONFIG.lines.restOpacity)}`);
    expect(ops.slice(1).every((entry) => entry.startsWith('lighter:'))).toBe(true);
  });
});

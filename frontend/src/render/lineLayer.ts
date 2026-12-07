import { CONFIG } from '@/core/config';
import type { Line } from '@/core/types';
import { lineOpacity } from '@/scene/lineModel';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

/**
 * Stage 4 minimal line renderer: draws simple 2 px white segments (solid for
 * committed lines, dashed for active preview) so gesture/scene logic can be verified.
 * Coordinate space: MIRRORED normalized [0, 1] -> canvas CSS pixels.
 */
export function drawSimpleLinesLayer(
  ctx: CanvasRenderingContext2D,
  lines: readonly Line[],
  liveLine: CommittedLineEndpoints | null,
  width: number,
  height: number,
  nowMs: number,
): void {
  if (lines.length === 0 && liveLine === null) {
    return;
  }

  ctx.save();
  ctx.strokeStyle = CONFIG.theme.simpleLineColor;
  ctx.lineWidth = CONFIG.lines.simpleLineWidthPx;
  ctx.lineCap = 'round';

  for (const line of lines) {
    const alpha = lineOpacity(line, nowMs);
    if (alpha <= 0) {
      continue;
    }
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(line.a.x * width, line.a.y * height);
    ctx.lineTo(line.b.x * width, line.b.y * height);
    ctx.stroke();
  }

  if (liveLine) {
    ctx.globalAlpha = 1;
    ctx.setLineDash([...CONFIG.lines.previewDashPx]);
    ctx.beginPath();
    ctx.moveTo(liveLine.a.x * width, liveLine.a.y * height);
    ctx.lineTo(liveLine.b.x * width, liveLine.b.y * height);
    ctx.stroke();
  }

  ctx.restore();
}

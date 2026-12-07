import { CONFIG } from '@/core/config';
import { add, dist, normalize, perp, scale, sub } from '@/core/math/vec';
import type { Line, Vec2 } from '@/core/types';
import {
  buildLightningArc,
  buildVibratingStringPoints,
  drawLightningArc,
  hashLineSeed,
  quantizeArcSeed,
} from '@/render/lightning';
import { getBlendedLineRgba, getWhiteRgba } from '@/render/theme';
import { lineOpacity } from '@/scene/lineModel';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

/** Input frame metadata required to render committed ruler lines and the live preview. */
export interface LineLayerParams {
  readonly lines: readonly Line[];
  readonly liveLine: CommittedLineEndpoints | null;
  readonly liveHueIndex: number;
  readonly liveEnergy: number;
  readonly micLevel?: number;
  readonly excitedAtByLineId: ReadonlyMap<string, number>;
  readonly width: number;
  readonly height: number;
  readonly nowMs: number;
}

const TICK_FADE_BANDS = 4;
const HALF = 0.5;
const LIVE_SEED_SALT = 918273;

/**
 * Draw committed glowing pastel ruler lines (1.5 px base, standing-wave vibration,
 * faded ticks, bar+diamond end caps, additive lightning) and the live dashed preview.
 * Coordinate space: MIRRORED normalized [0, 1] -> clipped canvas CSS pixels.
 */
export function drawLinesLayer(ctx: CanvasRenderingContext2D, params: LineLayerParams): void {
  const {
    lines,
    liveLine,
    liveHueIndex,
    liveEnergy,
    micLevel = 0,
    excitedAtByLineId,
    width,
    height,
    nowMs,
  } = params;
  if (lines.length === 0 && liveLine === null) {
    return;
  }

  const jitterScale = 1 + Math.max(0, micLevel) * CONFIG.audio.micJitterBoost;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();

  for (const line of lines) {
    drawCommittedRulerLine(ctx, line, excitedAtByLineId, width, height, nowMs, jitterScale);
  }

  if (liveLine) {
    drawLiveStretchLine(ctx, liveLine, liveHueIndex, liveEnergy, width, height, nowMs, jitterScale);
  }

  ctx.restore();
}

function drawCommittedRulerLine(
  ctx: CanvasRenderingContext2D,
  line: Line,
  excitedAtByLineId: ReadonlyMap<string, number>,
  width: number,
  height: number,
  nowMs: number,
  jitterScale: number,
): void {
  const pxA: Vec2 = { x: line.a.x * width, y: line.a.y * height };
  const pxB: Vec2 = { x: line.b.x * width, y: line.b.y * height };
  const lenPx = dist(pxA, pxB);
  if (lenPx <= CONFIG.math.epsilon) {
    return;
  }

  const fadeAlpha = lineOpacity(line, nowMs);
  const alpha = CONFIG.lines.restOpacity * fadeAlpha;
  if (alpha <= CONFIG.math.epsilon) {
    return;
  }

  const unitAxis = normalize(sub(pxB, pxA));
  const unitPerp = perp(unitAxis);
  const excitedAtMs = excitedAtByLineId.get(line.id) ?? line.createdAt;
  const elapsedSec =
    line.vibrationElapsedSec ?? Math.max(0, (nowMs - excitedAtMs) / CONFIG.smoothing.msPerSecond);
  const vibAmpPx = line.energy <= CONFIG.math.epsilon ? 0 : (line.vibrationPeakAmpPx ?? 0);
  const vibPeakPos = line.vibrationPeakPos ?? HALF;
  const strokeColor = getBlendedLineRgba(line.hueIndex, line.energy, alpha);

  // 1. Base ruler line (32-point standing wave when plucked, straight segment at rest).
  const wavePoints = buildVibratingStringPoints(pxA, pxB, vibAmpPx, elapsedSec, vibPeakPos);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = CONFIG.lines.defaultThicknessPx;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  const firstPt = wavePoints[0];
  if (firstPt) {
    ctx.moveTo(firstPt.x, firstPt.y);
    for (let i = 1; i < wavePoints.length; i += 1) {
      const pt = wavePoints[i];
      if (pt) {
        ctx.lineTo(pt.x, pt.y);
      }
    }
  }
  ctx.stroke();

  // 2. Perpendicular ruler ticks fading near endpoints + bar and diamond end caps.
  drawRulerTicks(ctx, pxA, unitAxis, unitPerp, lenPx, line.hueIndex, line.energy, alpha);
  drawEndCap(ctx, pxA, unitAxis, unitPerp, strokeColor);
  drawEndCap(ctx, pxB, unitAxis, unitPerp, strokeColor);

  // 3. Additive 3-pass lightning arc while line carries excitation energy.
  if (line.energy > CONFIG.math.epsilon) {
    const seed = quantizeArcSeed(nowMs, hashLineSeed(line.id));
    const arc = buildLightningArc(
      pxA,
      pxB,
      line.energy,
      seed,
      CONFIG.energy.arcIterations,
      jitterScale,
    );
    drawLightningArc(ctx, arc, line.hueIndex, line.energy, fadeAlpha);
  }
}

function drawRulerTicks(
  ctx: CanvasRenderingContext2D,
  pxA: Vec2,
  unitAxis: Vec2,
  unitPerp: Vec2,
  lenPx: number,
  hueIndex: number,
  energy: number,
  baseAlpha: number,
): void {
  const spacing = CONFIG.lines.tickSpacingPx;
  const maxTickPos = lenPx - spacing;
  if (maxTickPos < spacing) {
    return;
  }

  ctx.lineWidth = CONFIG.lines.tickWidthPx;
  ctx.lineCap = 'round';

  // Quantize end-fade into 4 bands to minimize stroke() calls per frame across 24 lines.
  for (let band = 1; band <= TICK_FADE_BANDS; band += 1) {
    const bandAlpha = baseAlpha * (band / TICK_FADE_BANDS);
    ctx.strokeStyle = getBlendedLineRgba(hueIndex, energy, bandAlpha);
    ctx.beginPath();
    let hasSegments = false;

    for (let pos = spacing, idx = 1; pos <= maxTickPos; pos += spacing, idx += 1) {
      const nearestEnd = Math.min(pos, lenPx - pos);
      const fade = Math.min(1, nearestEnd / CONFIG.lines.tickEndFadePx);
      const targetBand = Math.max(1, Math.min(TICK_FADE_BANDS, Math.ceil(fade * TICK_FADE_BANDS)));
      if (targetBand !== band) {
        continue;
      }

      const isMajor = idx % CONFIG.lines.majorTickEvery === 0;
      const halfLen =
        (isMajor ? CONFIG.lines.majorTickLengthPx : CONFIG.lines.minorTickLengthPx) * HALF;
      const center = add(pxA, scale(unitAxis, pos));
      const p0 = add(center, scale(unitPerp, -halfLen));
      const p1 = add(center, scale(unitPerp, halfLen));
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      hasSegments = true;
    }

    if (hasSegments) {
      ctx.stroke();
    }
  }
}

function drawEndCap(
  ctx: CanvasRenderingContext2D,
  endpoint: Vec2,
  unitAxis: Vec2,
  unitPerp: Vec2,
  strokeColor: string,
): void {
  const barHalf = CONFIG.lines.endCapBarLengthPx * HALF;
  const r = CONFIG.lines.endCapDiamondRadiusPx;

  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = CONFIG.lines.defaultThicknessPx;

  const barStart = add(endpoint, scale(unitPerp, -barHalf));
  const barEnd = add(endpoint, scale(unitPerp, barHalf));
  ctx.beginPath();
  ctx.moveTo(barStart.x, barStart.y);
  ctx.lineTo(barEnd.x, barEnd.y);
  ctx.stroke();

  const top = add(endpoint, scale(unitPerp, r));
  const right = add(endpoint, scale(unitAxis, r));
  const bottom = add(endpoint, scale(unitPerp, -r));
  const left = add(endpoint, scale(unitAxis, -r));
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(right.x, right.y);
  ctx.lineTo(bottom.x, bottom.y);
  ctx.lineTo(left.x, left.y);
  ctx.closePath();
  ctx.fill();
}

function drawLiveStretchLine(
  ctx: CanvasRenderingContext2D,
  liveLine: CommittedLineEndpoints,
  hueIndex: number,
  liveEnergy: number,
  width: number,
  height: number,
  nowMs: number,
  jitterScale: number,
): void {
  const pxA: Vec2 = { x: liveLine.a.x * width, y: liveLine.a.y * height };
  const pxB: Vec2 = { x: liveLine.b.x * width, y: liveLine.b.y * height };
  if (dist(pxA, pxB) <= CONFIG.math.epsilon) {
    return;
  }

  ctx.strokeStyle = getWhiteRgba(CONFIG.lines.restOpacity);
  ctx.lineWidth = CONFIG.lines.simpleLineWidthPx;
  ctx.lineCap = 'round';
  ctx.setLineDash([...CONFIG.lines.previewDashPx]);
  ctx.beginPath();
  ctx.moveTo(pxA.x, pxA.y);
  ctx.lineTo(pxB.x, pxB.y);
  ctx.stroke();
  ctx.setLineDash([]);

  const arc = buildLightningArc(
    pxA,
    pxB,
    liveEnergy,
    quantizeArcSeed(nowMs, LIVE_SEED_SALT),
    CONFIG.energy.arcIterations,
    jitterScale,
  );
  drawLightningArc(ctx, arc, hueIndex, liveEnergy, 1);
}

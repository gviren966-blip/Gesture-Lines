import { CONFIG } from '@/core/config';
import { add, dist, lerp, normalize, perp, scale, sub } from '@/core/math/vec';
import type { Vec2 } from '@/core/types';
import { getPaletteRgba, getWhiteRgba } from '@/render/theme';

/** Deterministic jagged lightning geometry with optional secondary branches. */
export interface LightningArc {
  readonly main: readonly Vec2[];
  readonly branches: readonly (readonly Vec2[])[];
}

const HALF = 0.5;
const JITTER_ATTENUATION = 0.55;
const BRANCH_MAX_ITER_FRACTION = 2;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function createSeededRng(seed: number): () => number {
  let state = (seed | 0) ^ 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Quantize millisecond time into an integer seed refreshed ~30 times per second. */
export function quantizeArcSeed(nowMs: number, lineSeedOffset: number): number {
  const bucket = Math.floor((nowMs * CONFIG.energy.arcReseedHz) / CONFIG.smoothing.msPerSecond);
  return (bucket * 2654435761 + lineSeedOffset) | 0;
}

/** Hash a string ID once into a stable 32-bit integer seed offset. */
export function hashLineSeed(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash | 0;
}

const PEAK_MIN = 0.08;
const PEAK_MAX = 0.92;
const MIN_VIBRATION_AMP_PX = 0.05;

/**
 * Pure 32-point damped standing wave along segment `[a, b]`:
 * `amp * sin(pi * u(t)) * sin(2 * pi * freqHz * elapsedSec) * exp(-elapsedSec / decay)`
 * where `u(t)` places the peak amplitude at `peakPos` (`positionAlongLine`) while
 * keeping endpoints pinned at 0. Returns a straight `[a, b]` segment when inactive.
 */
export function buildVibratingStringPoints(
  a: Vec2,
  b: Vec2,
  ampPx: number,
  elapsedSec: number,
  peakPos = HALF,
  pointCount: number = CONFIG.vibration.wavePoints,
): Vec2[] {
  const timeSec = Math.max(0, elapsedSec);
  const decayingAmp = ampPx * Math.exp(-timeSec / CONFIG.vibration.decaySeconds);
  if (ampPx <= CONFIG.math.epsilon || decayingAmp < MIN_VIBRATION_AMP_PX || pointCount < 2) {
    return [a, b];
  }

  const axis = sub(b, a);
  const unitPerp = normalize(perp(axis));
  if (unitPerp.x === 0 && unitPerp.y === 0) {
    return [a, b];
  }

  const clampedPeak = Math.max(PEAK_MIN, Math.min(PEAK_MAX, peakPos));
  const omega = Math.PI * 2 * CONFIG.vibration.freqHz;
  const wave = decayingAmp * Math.sin(omega * timeSec);

  const points: Vec2[] = [];
  const lastIdx = pointCount - 1;
  for (let i = 0; i < pointCount; i += 1) {
    const t = i / lastIdx;
    const u =
      t <= clampedPeak
        ? HALF * (t / clampedPeak)
        : HALF + HALF * ((t - clampedPeak) / (1 - clampedPeak));
    const displacement = wave * Math.sin(Math.PI * u);
    points.push(add(lerp(a, b, t), scale(unitPerp, displacement)));
  }
  return points;
}

/**
 * Pure midpoint-displacement lightning arc between `a` and `b`.
 * Deterministic for a given `seed`. Returns empty geometry at `energy <= 0`.
 */
export function buildLightningArc(
  a: Vec2,
  b: Vec2,
  energy: number,
  seed: number,
  iterations = CONFIG.energy.arcIterations,
  jitterScale = 1,
): LightningArc {
  const safeEnergy = clampUnit(energy);
  const span = dist(a, b);
  if (safeEnergy <= CONFIG.math.epsilon || span <= CONFIG.math.epsilon) {
    return { main: [], branches: [] };
  }

  const rng = createSeededRng(seed);
  const unitAxis = normalize(sub(b, a));
  const unitPerp = perp(unitAxis);
  let points: Vec2[] = [a, b];
  const branches: Vec2[][] = [];

  for (let iter = 0; iter < iterations; iter += 1) {
    const jitter =
      CONFIG.energy.arcJitterPx * safeEnergy * jitterScale * Math.pow(JITTER_ATTENUATION, iter);
    const subdivided: Vec2[] = [points[0] ?? a];

    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i];
      const p1 = points[i + 1];
      if (!p0 || !p1) {
        continue;
      }
      const mid = lerp(p0, p1, HALF);
      const offset = (rng() * 2 - 1) * jitter;
      const displaced = add(mid, scale(unitPerp, offset));
      subdivided.push(displaced, p1);

      if (iter < BRANCH_MAX_ITER_FRACTION && rng() < CONFIG.energy.arcBranchProbability) {
        const sign = rng() < HALF ? -1 : 1;
        const branchLen = span * CONFIG.energy.arcBranchLengthRatio * safeEnergy * (HALF + rng());
        const branchDir = normalize(add(scale(unitAxis, HALF), scale(unitPerp, sign)));
        const tip = add(displaced, scale(branchDir, branchLen));
        const elbow = add(lerp(displaced, tip, HALF), scale(unitPerp, (rng() - HALF) * jitter));
        branches.push([displaced, elbow, tip]);
      }
    }
    points = subdivided;
  }

  return { main: points, branches };
}

function tracePolyline(ctx: CanvasRenderingContext2D, points: readonly Vec2[]): void {
  const first = points[0];
  if (!first || points.length < 2) {
    return;
  }
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i];
    if (pt) {
      ctx.lineTo(pt.x, pt.y);
    }
  }
}

/**
 * Draw an energized lightning arc in 3 additive passes (`globalCompositeOperation = "lighter"`):
 * wide blurred glow, medium colored core, and thin white-hot center + branches.
 */
export function drawLightningArc(
  ctx: CanvasRenderingContext2D,
  arc: LightningArc,
  hueIndex: number,
  energy: number,
  alphaScale = 1,
): void {
  const safeEnergy = clampUnit(energy);
  if (safeEnergy <= CONFIG.math.epsilon || arc.main.length < 2) {
    return;
  }

  const glowColor = getPaletteRgba(hueIndex, CONFIG.energy.arcGlowAlpha * safeEnergy * alphaScale);
  const coreColor = getPaletteRgba(hueIndex, safeEnergy * alphaScale);
  const hotColor = getWhiteRgba(safeEnergy * alphaScale);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1: wide soft glow
  ctx.shadowColor = coreColor;
  ctx.shadowBlur = CONFIG.energy.arcGlowBlurPx * safeEnergy;
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = CONFIG.energy.arcGlowWidthPx;
  ctx.beginPath();
  tracePolyline(ctx, arc.main);
  ctx.stroke();

  // Pass 2: medium colored core
  ctx.shadowBlur = 0;
  ctx.strokeStyle = coreColor;
  ctx.lineWidth = CONFIG.energy.arcCoreWidthPx;
  ctx.beginPath();
  tracePolyline(ctx, arc.main);
  ctx.stroke();

  // Pass 3: thin white-hot core and branches
  ctx.strokeStyle = hotColor;
  ctx.lineWidth = CONFIG.energy.arcHotWidthPx;
  ctx.beginPath();
  tracePolyline(ctx, arc.main);
  for (const branch of arc.branches) {
    tracePolyline(ctx, branch);
  }
  ctx.stroke();

  ctx.restore();
}

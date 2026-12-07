import type { LineInput, LineRead } from '@/api/client';
import { assignGuitarNote, type GuitarNoteAssignment } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';
import type { Line, Vec2 } from '@/core/types';

/**
 * Coordinate space: MIRRORED normalized [0, 1] coordinates so committed lines
 * remain invariant across window and canvas resizes.
 */
let fallbackLineCounter = 0;

const MIN_VISIBLE_VIBRATION_PX = 0.05;

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function clampPoint(p: Vec2): Vec2 {
  return { x: clampUnit(p.x), y: clampUnit(p.y) };
}

function generateLineId(nowMs: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackLineCounter += 1;
  return `line-${String(nowMs)}-${String(fallbackLineCounter)}`;
}

/** Return the cycled pastel palette hex color for `hueIndex`. */
export function lineColorForHue(hueIndex: number): string {
  const palette = CONFIG.theme.linePalette;
  const safeIdx = ((hueIndex % palette.length) + palette.length) % palette.length;
  return palette[safeIdx] ?? palette[0];
}

/** Construct a newly committed normalized `Line` with full initial energy (`1`) and a permanent guitar note. */
export function createLine(
  a: Vec2,
  b: Vec2,
  hueIndex: number,
  nowMs: number,
  id = generateLineId(nowMs),
  guitarNote?: GuitarNoteAssignment,
): Line {
  const clampedA = clampPoint(a);
  const clampedB = clampPoint(b);
  return {
    id,
    a: clampedA,
    b: clampedB,
    hueIndex,
    energy: 1,
    createdAt: nowMs,
    evictingAt: null,
    guitarNote: guitarNote ?? assignGuitarNote([], clampedA, clampedB),
    vibrationPeakAmpPx: 0,
    vibrationPeakPos: 0.5,
    vibrationElapsedSec: 0,
  };
}

/** Compute line opacity in [0, 1], fading out over `lines.evictFadeMs` when evicted. */
export function lineOpacity(line: Line, nowMs: number): number {
  if (line.evictingAt === null) {
    return 1;
  }
  const elapsed = Math.max(0, nowMs - line.evictingAt);
  return Math.max(0, 1 - elapsed / CONFIG.lines.evictFadeMs);
}

/**
 * Append `newLine` while enforcing `maxLines`.
 * When the cap is exceeded, the oldest active lines enter fade-out eviction.
 */
export function appendLineWithEviction(
  lines: readonly Line[],
  newLine: Line,
  nowMs: number,
  maxLines = CONFIG.lines.maxLines,
): Line[] {
  const activeCount = lines.filter((item) => item.evictingAt === null).length;
  let overflow = Math.max(0, activeCount + 1 - maxLines);

  const updated = lines.map((item) => {
    if (overflow > 0 && item.evictingAt === null) {
      overflow -= 1;
      return { ...item, evictingAt: nowMs };
    }
    return item;
  });

  updated.push(newLine);
  return updated;
}

/**
 * Advance line excitation energy decay, standing-wave vibration time, and evicted fade-outs.
 * Returns the original array reference when no line changed.
 */
export function stepLines(lines: readonly Line[], dtSeconds: number, nowMs: number): Line[] {
  if (lines.length === 0) {
    return lines as Line[];
  }
  const decayStep = dtSeconds / CONFIG.energy.decaySeconds;
  let changed = false;
  const next: Line[] = [];

  for (const line of lines) {
    if (line.evictingAt !== null && nowMs - line.evictingAt >= CONFIG.lines.evictFadeMs) {
      changed = true;
      continue;
    }

    const nextEnergy = decayStep > 0 ? Math.max(0, line.energy - decayStep) : line.energy;
    const peakAmp = line.vibrationPeakAmpPx ?? 0;
    let nextPeakAmp = peakAmp;
    let nextVibElapsed = line.vibrationElapsedSec ?? 0;

    if (peakAmp > 0 && dtSeconds > 0) {
      nextVibElapsed += dtSeconds;
      const decayedAmp = peakAmp * Math.exp(-nextVibElapsed / CONFIG.vibration.decaySeconds);
      if (decayedAmp < MIN_VISIBLE_VIBRATION_PX || nextEnergy <= CONFIG.math.epsilon) {
        nextPeakAmp = 0;
        nextVibElapsed = 0;
      }
    }

    if (
      nextEnergy !== line.energy ||
      nextPeakAmp !== peakAmp ||
      nextVibElapsed !== (line.vibrationElapsedSec ?? 0)
    ) {
      changed = true;
      next.push({
        ...line,
        energy: nextEnergy,
        vibrationPeakAmpPx: nextPeakAmp,
        vibrationElapsedSec: nextVibElapsed,
      });
    } else {
      next.push(line);
    }
  }

  return changed ? next : (lines as Line[]);
}

/** Convert active (non-evicting) lines into backend `LineInput` DTOs. */
export function linesToDTO(lines: readonly Line[]): LineInput[] {
  return lines
    .filter((line) => line.evictingAt === null)
    .map((line) => ({
      ax: clampUnit(line.a.x),
      ay: clampUnit(line.a.y),
      bx: clampUnit(line.b.x),
      by: clampUnit(line.b.y),
      hue_index: line.hueIndex,
    }));
}

/** Hydrate normalized `Line` models from backend `LineRead` DTOs with permanent guitar assignments. */
export function linesFromDTO(dtos: readonly LineRead[]): Line[] {
  const hydrated: Line[] = [];
  for (const dto of dtos) {
    const parsedTime = Date.parse(dto.created_at);
    const a = { x: clampUnit(dto.ax), y: clampUnit(dto.ay) };
    const b = { x: clampUnit(dto.bx), y: clampUnit(dto.by) };
    const note = assignGuitarNote(hydrated, a, b);
    hydrated.push({
      id: dto.id,
      a,
      b,
      hueIndex: dto.hue_index,
      energy: 0,
      createdAt: Number.isFinite(parsedTime) ? parsedTime : 0,
      evictingAt: null,
      guitarNote: note,
      vibrationPeakAmpPx: 0,
      vibrationPeakPos: 0.5,
      vibrationElapsedSec: 0,
    });
  }
  return hydrated;
}

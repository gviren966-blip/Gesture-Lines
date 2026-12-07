import { CONFIG } from '@/core/config';
import { dist } from '@/core/math/vec';
import type { Line, TrackedHand } from '@/core/types';
import { drawLinesLayer } from '@/render/lineLayer';
import { ParticlePool } from '@/render/particles';
import { drawSkeletonLayer } from '@/render/skeletonLayer';
import type { LineIntersection } from '@/scene/intersections';
import type { PluckEvent } from '@/scene/pluck';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

/** Dev-only pluck and vibration telemetry rendered on canvas when toggled via `D`. */
export interface DevPluckDebugHud {
  readonly plucksPerSec: number;
  readonly lastStrength: number | null;
  readonly vibratingCount: number;
  readonly vibratingSummary: string;
}

/** Frame snapshot passed into `StageRenderer.render`. */
export interface StageRenderInput {
  readonly lines: readonly Line[];
  readonly liveLine: CommittedLineEndpoints | null;
  readonly liveHueIndex: number;
  readonly intersections: readonly LineIntersection[];
  readonly hands: readonly TrackedHand[];
  readonly showSkeleton?: boolean;
  readonly micLevel?: number;
  readonly plucks?: readonly PluckEvent[];
  readonly debugHud?: DevPluckDebugHud | null;
  readonly width: number;
  readonly height: number;
  readonly dtSeconds: number;
  readonly nowMs: number;
}

const FRESH_COMMIT_ENERGY_MIN = 0.8;
const PLUCK_JUMP_THRESHOLD = 0.1;

/**
 * Single-canvas stage renderer orchestrating committed ruler lines, lightning arcs,
 * zero-allocation spark particles, and hand skeletons while measuring frame render time.
 */
export class StageRenderer {
  private readonly particlePool = new ParticlePool();
  private readonly seenLineIds = new Set<string>();
  private readonly prevEnergyByLineId = new Map<string, number>();
  private readonly excitedAtByLineId = new Map<string, number>();
  private prevLiveLine: CommittedLineEndpoints | null = null;

  /** Expose active particle count for tests and diagnostics. */
  getActiveParticleCount(): number {
    return this.particlePool.getActiveCount();
  }

  /** Render one complete overlay frame and return elapsed render time in milliseconds. */
  render(ctx: CanvasRenderingContext2D, input: StageRenderInput): number {
    const startMs = performance.now();
    const {
      lines,
      liveLine,
      liveHueIndex,
      intersections,
      hands,
      showSkeleton = true,
      micLevel = 0,
      plucks = [],
      debugHud = null,
      width,
      height,
      dtSeconds,
      nowMs,
    } = input;

    this.syncLineExcitation(lines, width, height, nowMs);
    const liveEnergy = this.computeLiveEnergy(liveLine, dtSeconds);

    for (const ev of plucks) {
      this.particlePool.emitBurst(
        { x: ev.point.x * width, y: ev.point.y * height },
        Math.max(4, Math.round(6 * ev.strength)),
        ev.strength,
      );
    }

    this.particlePool.emitFromEnergizedLines(lines, width, height, dtSeconds, micLevel);
    this.particlePool.emitFromIntersections(
      intersections,
      lines,
      width,
      height,
      dtSeconds,
      micLevel,
    );
    this.particlePool.step(dtSeconds);

    ctx.clearRect(0, 0, width, height);
    drawLinesLayer(ctx, {
      lines,
      liveLine,
      liveHueIndex,
      liveEnergy,
      micLevel,
      excitedAtByLineId: this.excitedAtByLineId,
      width,
      height,
      nowMs,
    });
    this.particlePool.draw(ctx);
    if (showSkeleton) {
      drawSkeletonLayer(ctx, hands, width, height, false);
    }
    if (debugHud) {
      drawDevDebugHud(ctx, debugHud);
    }

    return performance.now() - startMs;
  }

  /** Clear cached particle and excitation tracking state. */
  reset(): void {
    this.particlePool.clear();
    this.seenLineIds.clear();
    this.prevEnergyByLineId.clear();
    this.excitedAtByLineId.clear();
    this.prevLiveLine = null;
  }

  private syncLineExcitation(
    lines: readonly Line[],
    width: number,
    height: number,
    nowMs: number,
  ): void {
    if (lines.length === 0) {
      this.seenLineIds.clear();
      this.prevEnergyByLineId.clear();
      this.excitedAtByLineId.clear();
      return;
    }

    const activeIds = new Set(lines.map((item) => item.id));
    for (const id of this.seenLineIds) {
      if (!activeIds.has(id)) {
        this.seenLineIds.delete(id);
        this.prevEnergyByLineId.delete(id);
        this.excitedAtByLineId.delete(id);
      }
    }

    for (const line of lines) {
      const isNew = !this.seenLineIds.has(line.id);
      if (isNew) {
        this.seenLineIds.add(line.id);
        this.excitedAtByLineId.set(line.id, nowMs);
        if (line.energy >= FRESH_COMMIT_ENERGY_MIN) {
          this.particlePool.emitBurst(
            { x: line.a.x * width, y: line.a.y * height },
            CONFIG.particles.commitBurstCount,
          );
          this.particlePool.emitBurst(
            { x: line.b.x * width, y: line.b.y * height },
            CONFIG.particles.commitBurstCount,
          );
        }
      } else {
        const prevEnergy = this.prevEnergyByLineId.get(line.id) ?? 0;
        if (line.energy > prevEnergy + PLUCK_JUMP_THRESHOLD) {
          this.excitedAtByLineId.set(line.id, nowMs);
        }
      }
      this.prevEnergyByLineId.set(line.id, line.energy);
    }
  }

  private computeLiveEnergy(liveLine: CommittedLineEndpoints | null, dtSeconds: number): number {
    if (!liveLine) {
      this.prevLiveLine = null;
      return 0;
    }
    let speedNormPerSec = 0;
    if (this.prevLiveLine && dtSeconds > CONFIG.math.epsilon) {
      const move = Math.max(
        dist(liveLine.a, this.prevLiveLine.a),
        dist(liveLine.b, this.prevLiveLine.b),
      );
      speedNormPerSec = move / dtSeconds;
    }
    this.prevLiveLine = liveLine;
    const speedRatio = Math.min(1, speedNormPerSec / CONFIG.lines.liveSpeedScaleNormPerSec);
    return Math.min(1, CONFIG.lines.liveBaseEnergy + CONFIG.lines.liveSpeedBoost * speedRatio);
  }
}

function drawDevDebugHud(ctx: CanvasRenderingContext2D, hud: DevPluckDebugHud): void {
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') {
    return;
  }
  const strengthText = hud.lastStrength !== null ? hud.lastStrength.toFixed(2) : '—';
  const lines = [
    `Plucks/s: ${String(hud.plucksPerSec)}  Last strength: ${strengthText}`,
    `Vibrating (${String(hud.vibratingCount)}): ${hud.vibratingSummary || 'none'}`,
  ];
  ctx.save();
  ctx.font = '12px ui-monospace, SFMono-Regular, Consolas, monospace';
  ctx.fillStyle = 'rgba(10, 14, 22, 0.78)';
  ctx.fillRect(12, 12, 340, 46);
  ctx.fillStyle = '#a8ffe4';
  ctx.fillText(lines[0] ?? '', 20, 30);
  ctx.fillStyle = '#f2f5ff';
  ctx.fillText(lines[1] ?? '', 20, 48);
  ctx.restore();
}

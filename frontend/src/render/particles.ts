import { CONFIG } from '@/core/config';
import type { Line, Vec2 } from '@/core/types';
import { getWhiteRgba } from '@/render/theme';
import type { LineIntersection } from '@/scene/intersections';

interface ParticleSlot {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  sizePx: number;
}

const FULL_CIRCLE = Math.PI * 2;
const HALF = 0.5;

/**
 * Fixed-size pre-allocated spark pool performing zero per-frame object or string allocations.
 */
export class ParticlePool {
  private readonly slots: ParticleSlot[];
  private readonly capacity: number;
  private scanCursor = 0;
  private lineEmitCarry = 0;
  private intersectionEmitCarry = 0;
  private activeCount = 0;

  constructor(capacity: number = CONFIG.particles.maxParticles) {
    this.capacity = Math.max(1, capacity);
    this.slots = Array.from({ length: this.capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      ageMs: 0,
      lifeMs: CONFIG.particles.sparkLifeMs,
      sizePx: CONFIG.particles.sparkRadiusPx,
    }));
  }

  /** Return the current count of live spark particles in the pool. */
  getActiveCount(): number {
    return this.activeCount;
  }

  /** Return the fixed pool capacity (`particles.maxParticles`). */
  getCapacity(): number {
    return this.capacity;
  }

  /** Spawn a burst of `count` tiny white sparks radiating outward from `originPx`. */
  emitBurst(originPx: Vec2, count: number, speedScale = 1): void {
    for (let i = 0; i < count; i += 1) {
      this.spawnOne(originPx.x, originPx.y, speedScale);
    }
  }

  /** Emit sparks along active lines with energy above `particles.energyThreshold`. */
  emitFromEnergizedLines(
    lines: readonly Line[],
    width: number,
    height: number,
    dtSeconds: number,
    micLevel = 0,
  ): void {
    if (dtSeconds <= 0) {
      return;
    }
    const micBoost = 1 + Math.max(0, micLevel) * CONFIG.audio.micSparkBoost;
    const threshold = CONFIG.particles.energyThreshold;
    for (const line of lines) {
      if (line.evictingAt !== null) {
        continue;
      }
      const peakAmp = line.vibrationPeakAmpPx ?? 0;
      const vibElapsed = line.vibrationElapsedSec ?? 0;
      const vibNorm =
        peakAmp > 0
          ? Math.min(
              1,
              (peakAmp / CONFIG.vibration.maxAmpPx) *
                Math.exp(-vibElapsed / CONFIG.vibration.decaySeconds),
            )
          : 0;
      const activity = Math.max(line.energy, vibNorm);
      if (activity <= threshold) {
        continue;
      }
      this.lineEmitCarry += CONFIG.particles.lineEmitRatePerSec * activity * micBoost * dtSeconds;
      while (this.lineEmitCarry >= 1) {
        this.lineEmitCarry -= 1;
        const t = Math.random();
        const x = (line.a.x + (line.b.x - line.a.x) * t) * width;
        const y = (line.a.y + (line.b.y - line.a.y) * t) * height;
        this.spawnOne(x, y, activity);
      }
    }
  }

  /** Emit sparks at intersections where either crossing line has energy above threshold. */
  emitFromIntersections(
    intersections: readonly LineIntersection[],
    lines: readonly Line[],
    width: number,
    height: number,
    dtSeconds: number,
    micLevel = 0,
  ): void {
    if (dtSeconds <= 0 || intersections.length === 0) {
      return;
    }
    const micBoost = 1 + Math.max(0, micLevel) * CONFIG.audio.micSparkBoost;
    const threshold = CONFIG.particles.energyThreshold;
    for (const hit of intersections) {
      const lineA = lines.find((item) => item.id === hit.lineAId);
      const lineB = lines.find((item) => item.id === hit.lineBId);
      const peakEnergy = Math.max(lineA?.energy ?? 0, lineB?.energy ?? 0);
      if (peakEnergy <= threshold) {
        continue;
      }
      this.intersectionEmitCarry +=
        CONFIG.particles.intersectionEmitRatePerSec * peakEnergy * micBoost * dtSeconds;
      while (this.intersectionEmitCarry >= 1) {
        this.intersectionEmitCarry -= 1;
        this.spawnOne(hit.point.x * width, hit.point.y * height, peakEnergy);
      }
    }
  }

  /** Advance particle positions, drag, and lifetimes without allocating. */
  step(dtSeconds: number): void {
    if (dtSeconds <= 0 || this.activeCount === 0) {
      return;
    }
    const dtMs = dtSeconds * CONFIG.smoothing.msPerSecond;
    const drag = Math.max(0, 1 - CONFIG.particles.sparkDragPerSec * dtSeconds);
    let live = 0;

    for (let i = 0; i < this.capacity; i += 1) {
      const slot = this.slots[i];
      if (!slot || !slot.active) {
        continue;
      }
      slot.ageMs += dtMs;
      if (slot.ageMs >= slot.lifeMs) {
        slot.active = false;
        continue;
      }
      slot.x += slot.vx * dtSeconds;
      slot.y += slot.vy * dtSeconds;
      slot.vx *= drag;
      slot.vy *= drag;
      live += 1;
    }
    this.activeCount = live;
  }

  /** Draw all active white spark particles using precomputed RGBA strings. */
  draw(ctx: CanvasRenderingContext2D): void {
    if (this.activeCount === 0) {
      return;
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < this.capacity; i += 1) {
      const slot = this.slots[i];
      if (!slot || !slot.active) {
        continue;
      }
      const alpha = Math.max(0, 1 - slot.ageMs / slot.lifeMs);
      ctx.fillStyle = getWhiteRgba(alpha);
      ctx.beginPath();
      ctx.arc(slot.x, slot.y, slot.sizePx, 0, FULL_CIRCLE);
      ctx.fill();
    }

    ctx.restore();
  }

  /** Reset all pooled slots to inactive without reallocating memory. */
  clear(): void {
    for (let i = 0; i < this.capacity; i += 1) {
      const slot = this.slots[i];
      if (slot) {
        slot.active = false;
      }
    }
    this.activeCount = 0;
    this.lineEmitCarry = 0;
    this.intersectionEmitCarry = 0;
  }

  private spawnOne(x: number, y: number, speedScale: number): void {
    const slot = this.acquireSlot();
    const angle = Math.random() * FULL_CIRCLE;
    const minS = CONFIG.particles.sparkMinSpeedPx;
    const maxS = CONFIG.particles.sparkMaxSpeedPx;
    const speed = (minS + Math.random() * (maxS - minS)) * Math.max(HALF, speedScale);

    if (!slot.active) {
      this.activeCount += 1;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = Math.cos(angle) * speed;
    slot.vy = Math.sin(angle) * speed;
    slot.ageMs = 0;
    const jitter = CONFIG.particles.sparkLifeJitterRatio;
    slot.lifeMs = CONFIG.particles.sparkLifeMs * (1 - jitter + Math.random() * jitter * 2);
    slot.sizePx = CONFIG.particles.sparkRadiusPx;
  }

  private acquireSlot(): ParticleSlot {
    for (let checked = 0; checked < this.capacity; checked += 1) {
      const idx = (this.scanCursor + checked) % this.capacity;
      const candidate = this.slots[idx];
      if (candidate && !candidate.active) {
        this.scanCursor = (idx + 1) % this.capacity;
        return candidate;
      }
    }
    const overwriteIdx = this.scanCursor;
    this.scanCursor = (overwriteIdx + 1) % this.capacity;
    const fallback = this.slots[overwriteIdx];
    if (!fallback) {
      throw new Error('ParticlePool invariant failed: empty slot pool.');
    }
    return fallback;
  }
}

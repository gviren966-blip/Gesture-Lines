import type { SoundEffects } from '@/audio/sfx';
import { xToStereoPan } from '@/audio/sfx';
import { CONFIG } from '@/core/config';
import { dist } from '@/core/math/vec';
import type { Line, TrackedHand } from '@/core/types';
import type { LineIntersection } from '@/scene/intersections';
import type { PluckEvent } from '@/scene/pluck';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

const COMMIT_ENERGY_MIN = 0.8;
const PLUCK_JUMP_MIN = 0.1;

/**
 * Stateful frame-diff bridge translating tracked hands, committed lines, plucks,
 * and crossings into Web Audio SFX calls without touching logic modules.
 */
export class SfxFrameBridge {
  private readonly prevPinchByHand = new Map<string, boolean>();
  private readonly seenLines = new Set<string>();
  private readonly prevEnergy = new Map<string, number>();

  /** Dispatch pinch, stretch glide, commit zap, strummed plucks, drone, and spark sweep. */
  step(
    sfx: SoundEffects,
    hands: readonly TrackedHand[],
    lines: readonly Line[],
    liveLine: CommittedLineEndpoints | null,
    intersections: readonly LineIntersection[],
    lastPluck: PluckEvent | null,
    nowMs: number,
    strumStaggerMs: number = CONFIG.audio.strumStaggerMs,
    pluckSfxEnabled = true,
  ): void {
    for (const hand of hands) {
      const prev = this.prevPinchByHand.get(hand.id) ?? false;
      if (!prev && hand.isPinching) {
        sfx.playPinchClick();
      }
      this.prevPinchByHand.set(hand.id, hand.isPinching);
    }

    if (liveLine) {
      sfx.updateStretchTone(dist(liveLine.a, liveLine.b));
    } else {
      sfx.stopStretchTone();
    }

    const activeIds = new Set(lines.map((l) => l.id));
    for (const id of this.seenLines) {
      if (!activeIds.has(id)) {
        this.seenLines.delete(id);
        this.prevEnergy.delete(id);
      }
    }

    const pluckedLines: Line[] = [];
    let totalEnergy = 0;
    for (const line of lines) {
      totalEnergy += line.energy;
      if (!this.seenLines.has(line.id)) {
        this.seenLines.add(line.id);
        if (line.energy >= COMMIT_ENERGY_MIN) {
          sfx.playCommitZap();
        }
      } else if (line.energy > (this.prevEnergy.get(line.id) ?? 0) + PLUCK_JUMP_MIN) {
        pluckedLines.push(line);
      }
      this.prevEnergy.set(line.id, line.energy);
    }

    const speed = lastPluck?.speed ?? 0.7;
    if (pluckSfxEnabled) {
      pluckedLines.forEach((line, idx) => {
        const midX = (line.a.x + line.b.x) * 0.5;
        sfx.playPluck({
          lengthNorm: dist(line.a, line.b),
          pan: xToStereoPan(lastPluck?.lineId === line.id ? lastPluck.point.x : midX),
          speed,
          delayMs: idx * strumStaggerMs,
        });
      });
    }

    sfx.updateDrone(totalEnergy);
    const hotCrossings = intersections.filter((hit) => {
      const a = lines.find((l) => l.id === hit.lineAId);
      const b = lines.find((l) => l.id === hit.lineBId);
      return Math.max(a?.energy ?? 0, b?.energy ?? 0) > CONFIG.particles.energyThreshold;
    }).length;
    if (hotCrossings >= CONFIG.audio.sparkSweepMinCrossings) {
      sfx.playSparkSweep(nowMs);
    }
  }
}

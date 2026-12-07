import type { SoundEffects } from '@/audio/sfx';
import { xToStereoPan } from '@/audio/sfx';
import { assignGuitarNote } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';
import { dist } from '@/core/math/vec';
import type { Line } from '@/core/types';
import type { LineIntersection } from '@/scene/intersections';
import type { PluckEvent } from '@/scene/pluck';
import type { CommittedLineEndpoints } from '@/vision/gestureMachine';

/**
 * Stateful frame bridge translating drained pluck/commit queues, live stretch endpoints,
 * energized intersections, and total line energy into guitar-tuned Web Audio SFX.
 */
export class SfxFrameBridge {
  private prevLiveLine: CommittedLineEndpoints | null = null;

  /** Dispatch stretch portamento, soft commit plucks, left-to-right strums, drone, and spark riser. */
  step(
    sfx: SoundEffects,
    lines: readonly Line[],
    liveLine: CommittedLineEndpoints | null,
    intersections: readonly LineIntersection[],
    plucks: readonly PluckEvent[],
    commits: readonly Line[],
    dtSeconds: number,
    nowMs: number,
    strumStaggerMs: number = CONFIG.audio.strumStaggerMs,
    pluckSfxEnabled = true,
  ): void {
    if (liveLine) {
      let stretchSpeed = 0;
      if (this.prevLiveLine && dtSeconds > CONFIG.math.epsilon) {
        const moved = Math.max(
          dist(liveLine.a, this.prevLiveLine.a),
          dist(liveLine.b, this.prevLiveLine.b),
        );
        stretchSpeed = moved / dtSeconds;
      }
      this.prevLiveLine = liveLine;
      sfx.updateStretchTone(dist(liveLine.a, liveLine.b), stretchSpeed);
    } else {
      this.prevLiveLine = null;
      sfx.stopStretchTone();
    }

    for (const committed of commits) {
      const note = committed.guitarNote ?? assignGuitarNote([], committed.a, committed.b);
      const midX = (committed.a.x + committed.b.x) * 0.5;
      sfx.playCommitPluck(note, xToStereoPan(midX));
    }

    if (pluckSfxEnabled && plucks.length > 0) {
      const lineById = new Map(lines.map((line) => [line.id, line]));
      const ordered = [...plucks].sort((a, b) => a.point.x - b.point.x);
      ordered.forEach((ev, idx) => {
        const line = lineById.get(ev.lineId);
        if (!line) {
          return;
        }
        const note = line.guitarNote ?? assignGuitarNote([], line.a, line.b);
        sfx.playPluck({
          note,
          positionAlongLine: ev.positionAlongLine,
          pan: xToStereoPan(ev.point.x),
          strength: ev.strength,
          delayMs: idx * strumStaggerMs,
        });
      });
    }

    let totalEnergy = 0;
    const lineEnergyById = new Map<string, number>();
    for (const line of lines) {
      totalEnergy += line.energy;
      lineEnergyById.set(line.id, line.energy);
    }
    sfx.updateDrone(totalEnergy);

    const hotCrossings = intersections.filter((hit) => {
      const eA = lineEnergyById.get(hit.lineAId) ?? 0;
      const eB = lineEnergyById.get(hit.lineBId) ?? 0;
      return Math.max(eA, eB) > CONFIG.particles.energyThreshold;
    }).length;
    if (hotCrossings >= CONFIG.audio.sparkRiserMinCrossings) {
      (sfx as { playSparkRiser?: (t: number) => void }).playSparkRiser?.(nowMs);
    }
  }
}

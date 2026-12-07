import { pluckDecaySecondsForFreq, renderPluckBuffer } from '@/audio/karplusStrong';
import { getGuitarScaleNotes, type GuitarNoteAssignment } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';

/** Velocity layer variant cached per `(stringIndex, fret)`. */
export type VelocityLayer = 'soft' | 'hard';

const ROUND_ROBIN_COUNT = 3;

interface WarmTask {
  readonly note: GuitarNoteAssignment;
  readonly layer: VelocityLayer;
  readonly rr: number;
}

function hashVariantSeed(
  note: GuitarNoteAssignment,
  layer: VelocityLayer,
  rrIndex: number,
): number {
  const layerSalt = layer === 'hard' ? 31337 : 977;
  return (note.stringIndex + 1) * 7919 + (note.fret + 1) * 104729 + layerSalt + rrIndex * 48611;
}

/**
 * Lazy `requestIdleCallback` cache storing 2 velocity layers × 3 round-robin Karplus-Strong
 * `AudioBuffer` variants per `(stringIndex, fret)` so live plucks never block or allocate.
 */
export class GuitarBufferCache {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly rrCursors = new Map<string, number>();
  private sampleRate = 0;
  private idleHandle: number | null = null;
  private viaTimeout = false;

  /** Rotate and return the next round-robin index `[0, 2]` for `note`. */
  nextRoundRobin(note: GuitarNoteAssignment): number {
    const key = `${String(note.stringIndex)}:${String(note.fret)}`;
    const idx = this.rrCursors.get(key) ?? 0;
    this.rrCursors.set(key, (idx + 1) % ROUND_ROBIN_COUNT);
    return idx;
  }

  /** Return cached `(note, layer, rr)` `AudioBuffer` or render & store it once cleanly. */
  getOrRender(
    ctx: AudioContext,
    note: GuitarNoteAssignment,
    layer: VelocityLayer,
    rrIndex: number,
    decaySeconds: number,
  ): AudioBuffer {
    if (this.sampleRate !== ctx.sampleRate) {
      this.buffers.clear();
      this.sampleRate = ctx.sampleRate;
    }
    const key = `${String(note.stringIndex)}:${String(note.fret)}:${layer}:${String(rrIndex)}`;
    const cached = this.buffers.get(key);
    if (cached) {
      return cached;
    }
    const brightness = layer === 'hard' ? 0.9 : 0.25;
    const samples = renderPluckBuffer(
      note.frequencyHz,
      ctx.sampleRate,
      decaySeconds,
      CONFIG.audio.ksDamping,
      CONFIG.audio.ksPickPosition,
      hashVariantSeed(note, layer, rrIndex),
      brightness,
    );
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.buffers.set(key, buffer);
    return buffer;
  }

  /** Lazily warm all soft/hard round-robin buffers during browser idle time after first click. */
  warmInIdle(getContext: () => AudioContext | null): void {
    if (!getContext() || this.idleHandle !== null) {
      return;
    }
    const queue = this.buildWarmQueue();
    let index = 0;

    const step = (hasBudget: () => boolean): void => {
      this.idleHandle = null;
      const ctx = getContext();
      if (!ctx) {
        return;
      }
      while (index < queue.length && hasBudget()) {
        const task = queue[index];
        index += 1;
        if (task) {
          const decay = pluckDecaySecondsForFreq(task.note.frequencyHz);
          this.getOrRender(ctx, task.note, task.layer, task.rr, decay);
        }
      }
      if (index < queue.length) {
        this.scheduleSlice(step);
      }
    };

    this.scheduleSlice(step);
  }

  /** Cancel idle pre-warming and clear all cached buffers and cursors. */
  clear(): void {
    this.cancelIdle();
    this.buffers.clear();
    this.rrCursors.clear();
    this.sampleRate = 0;
  }

  private buildWarmQueue(): WarmTask[] {
    const notes = [...getGuitarScaleNotes()].sort(
      (a, b) => a.fret - b.fret || a.stringIndex - b.stringIndex,
    );
    const tasks: WarmTask[] = [];
    for (const note of notes.slice(0, CONFIG.lines.maxLines)) {
      for (let rr = 0; rr < ROUND_ROBIN_COUNT; rr += 1) {
        tasks.push({ note, layer: 'soft', rr });
        tasks.push({ note, layer: 'hard', rr });
      }
    }
    return tasks;
  }

  private scheduleSlice(run: (hasBudget: () => boolean) => void): void {
    const win =
      typeof window !== 'undefined'
        ? (window as {
            requestIdleCallback?: (cb: (deadline: IdleDeadline) => void) => number;
          })
        : null;
    if (win && typeof win.requestIdleCallback === 'function') {
      this.viaTimeout = false;
      this.idleHandle = win.requestIdleCallback((deadline) => {
        run(() => deadline.timeRemaining() > 3);
      });
      return;
    }
    this.viaTimeout = true;
    this.idleHandle = globalThis.setTimeout(() => {
      let count = 0;
      run(() => {
        count += 1;
        return count <= 2;
      });
    }, 16) as unknown as number;
  }

  private cancelIdle(): void {
    if (this.idleHandle === null) {
      return;
    }
    if (this.viaTimeout) {
      globalThis.clearTimeout(this.idleHandle);
    } else if (
      typeof window !== 'undefined' &&
      typeof (window as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback ===
        'function'
    ) {
      (window as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(this.idleHandle);
    }
    this.idleHandle = null;
  }
}

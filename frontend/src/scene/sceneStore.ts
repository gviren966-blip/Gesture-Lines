import { create } from 'zustand';
import type { LineInput, LineRead } from '@/api/client';
import { assignGuitarNote } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';
import type { GesturePhase, Line, TrackedHand, Vec2 } from '@/core/types';
import { createIntersectionCache, type LineIntersection } from '@/scene/intersections';
import {
  appendLineWithEviction,
  createLine,
  linesFromDTO,
  linesToDTO,
  stepLines,
} from '@/scene/lineModel';
import { PluckDetector, type PluckEvent } from '@/scene/pluck';
import {
  GestureMachine,
  type CommittedLineEndpoints,
  type ViewportSize,
} from '@/vision/gestureMachine';

/** Zustand store state for committed ruler lines, live preview, intersections, and gestures. */
export interface SceneStoreState {
  readonly lines: readonly Line[];
  readonly liveLine: CommittedLineEndpoints | null;
  readonly intersections: readonly LineIntersection[];
  readonly gesturePhase: GesturePhase;
  readonly lastPluck: PluckEvent | null;
  readonly nextHueIndex: number;
  add: (a: Vec2, b: Vec2, nowMs?: number) => Line;
  remove: (id: string) => void;
  undo: () => void;
  clear: () => void;
  loadFromDTO: (dtos: readonly LineRead[]) => void;
  toDTO: () => LineInput[];
  exciteLine: (id: string, strength?: number, positionAlongLine?: number) => void;
  tick: (dtSeconds: number, nowMs: number) => void;
  processHands: (
    hands: readonly TrackedHand[],
    timestampMs: number,
    viewport: ViewportSize,
    pluckEnabled?: boolean,
  ) => void;
  consumePendingAudioEvents: () => {
    readonly plucks: readonly PluckEvent[];
    readonly commits: readonly Line[];
  };
  cancelLiveLine: () => void;
}

const intersectionCache = createIntersectionCache();
const gestureMachine = new GestureMachine();
const pluckDetector = new PluckDetector();
let pendingPlucks: PluckEvent[] = [];
let pendingCommits: Line[] = [];

/** Shared Zustand store holding all scene lines and gesture state (free of DOM/render logic). */
export const useSceneStore = create<SceneStoreState>((set, get) => ({
  lines: [],
  liveLine: null,
  intersections: [],
  gesturePhase: 'IDLE',
  lastPluck: null,
  nextHueIndex: 0,

  add: (a, b, nowMs = performance.now()) => {
    const { lines, nextHueIndex } = get();
    const note = assignGuitarNote(lines, a, b);
    const created = createLine(a, b, nextHueIndex, nowMs, undefined, note);
    const updated = appendLineWithEviction(lines, created, nowMs);
    pendingCommits.push(created);
    set({
      lines: updated,
      intersections: intersectionCache.get(updated),
      nextHueIndex: nextHueIndex + 1,
    });
    return created;
  },

  remove: (id) => {
    const updated = get().lines.filter((line) => line.id !== id);
    set({
      lines: updated,
      intersections: intersectionCache.get(updated),
    });
  },

  undo: () => {
    const { lines } = get();
    const activeIndex = [...lines].reverse().findIndex((line) => line.evictingAt === null);
    if (activeIndex < 0) {
      return;
    }
    const targetIdx = lines.length - 1 - activeIndex;
    const updated = lines.filter((_, idx) => idx !== targetIdx);
    set({
      lines: updated,
      intersections: intersectionCache.get(updated),
    });
  },

  clear: () => {
    gestureMachine.cancel();
    pluckDetector.reset();
    intersectionCache.reset();
    pendingPlucks = [];
    pendingCommits = [];
    set({
      lines: [],
      liveLine: null,
      intersections: [],
      gesturePhase: 'IDLE',
      lastPluck: null,
      nextHueIndex: 0,
    });
  },

  loadFromDTO: (dtos) => {
    gestureMachine.cancel();
    pluckDetector.reset();
    pendingPlucks = [];
    pendingCommits = [];
    const loaded = linesFromDTO(dtos);
    const maxHue = loaded.reduce((acc, item) => Math.max(acc, item.hueIndex + 1), 0);
    set({
      lines: loaded,
      liveLine: null,
      intersections: intersectionCache.get(loaded),
      gesturePhase: 'IDLE',
      lastPluck: null,
      nextHueIndex: maxHue,
    });
  },

  toDTO: () => linesToDTO(get().lines),

  exciteLine: (id, strength = 1, positionAlongLine = 0.5) => {
    const clampedStrength = Math.max(CONFIG.pluck.minStrength, Math.min(1, strength));
    const updated = get().lines.map((line) =>
      line.id === id
        ? {
            ...line,
            energy: Math.max(line.energy, 0.55 + 0.45 * clampedStrength),
            vibrationPeakAmpPx: CONFIG.vibration.maxAmpPx * clampedStrength,
            vibrationPeakPos: Math.max(0, Math.min(1, positionAlongLine)),
            vibrationElapsedSec: 0,
          }
        : line,
    );
    set({ lines: updated });
  },

  tick: (dtSeconds, nowMs) => {
    const { lines } = get();
    const stepped = stepLines(lines, dtSeconds, nowMs);
    if (stepped === lines) {
      return;
    }
    set({
      lines: stepped,
      intersections: intersectionCache.get(stepped),
    });
  },

  processHands: (hands, timestampMs, viewport, pluckEnabled = CONFIG.pluck.pluckEnabled) => {
    const step = gestureMachine.step(hands, timestampMs, viewport);
    const committedEvents = step.events.filter((ev) => ev.type === 'commit');

    for (const ev of committedEvents) {
      get().add(ev.line.a, ev.line.b, timestampMs);
    }

    const currentLines = get().lines;
    const plucks = pluckDetector.step(hands, currentLines, timestampMs, viewport, {
      enabled: pluckEnabled,
      fingertips: CONFIG.pluck.fingertips,
      touchRadiusPx: CONFIG.pluck.touchRadiusPx,
      maxSpeedPxPerSec: CONFIG.pluck.maxSpeedPxPerSec,
      minStrength: CONFIG.pluck.minStrength,
      debounceMs: CONFIG.pluck.debounceMs,
    });

    let nextLines = currentLines;
    if (plucks.length > 0) {
      pendingPlucks.push(...plucks);
      const hitByLineId = new Map<string, PluckEvent>();
      for (const pluck of plucks) {
        const existing = hitByLineId.get(pluck.lineId);
        if (!existing || pluck.strength >= existing.strength) {
          hitByLineId.set(pluck.lineId, pluck);
        }
      }
      nextLines = currentLines.map((line) => {
        const hit = hitByLineId.get(line.id);
        if (!hit) {
          return line;
        }
        return {
          ...line,
          energy: Math.max(line.energy, 0.55 + 0.45 * hit.strength),
          vibrationPeakAmpPx: CONFIG.vibration.maxAmpPx * hit.strength,
          vibrationPeakPos: hit.positionAlongLine,
          vibrationElapsedSec: 0,
        };
      });
    }

    const prev = get();
    if (
      plucks.length === 0 &&
      nextLines === prev.lines &&
      step.liveLine === prev.liveLine &&
      step.phase === prev.gesturePhase
    ) {
      return;
    }

    set({
      lines: nextLines,
      liveLine: step.liveLine,
      gesturePhase: step.phase,
      lastPluck: plucks[plucks.length - 1] ?? prev.lastPluck,
    });
  },

  consumePendingAudioEvents: () => {
    if (pendingPlucks.length === 0 && pendingCommits.length === 0) {
      return { plucks: [], commits: [] };
    }
    const result = { plucks: pendingPlucks, commits: pendingCommits };
    pendingPlucks = [];
    pendingCommits = [];
    return result;
  },

  cancelLiveLine: () => {
    const step = gestureMachine.cancel();
    set({
      liveLine: step.liveLine,
      gesturePhase: step.phase,
    });
  },
}));

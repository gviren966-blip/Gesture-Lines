import { create } from 'zustand';
import type { LineInput, LineRead } from '@/api/client';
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
  exciteLine: (id: string) => void;
  tick: (dtSeconds: number, nowMs: number) => void;
  processHands: (
    hands: readonly TrackedHand[],
    timestampMs: number,
    viewport: ViewportSize,
  ) => void;
  cancelLiveLine: () => void;
}

const intersectionCache = createIntersectionCache();
const gestureMachine = new GestureMachine();
const pluckDetector = new PluckDetector();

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
    const created = createLine(a, b, nextHueIndex, nowMs);
    const updated = appendLineWithEviction(lines, created, nowMs);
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

  exciteLine: (id) => {
    const updated = get().lines.map((line) => (line.id === id ? { ...line, energy: 1 } : line));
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

  processHands: (hands, timestampMs, viewport) => {
    const step = gestureMachine.step(hands, timestampMs, viewport);
    const committedEvents = step.events.filter((ev) => ev.type === 'commit');

    for (const ev of committedEvents) {
      get().add(ev.line.a, ev.line.b, timestampMs);
    }

    const currentLines = get().lines;
    const plucks = pluckDetector.step(hands, currentLines, timestampMs);
    let nextLines = currentLines;
    if (plucks.length > 0) {
      const pluckedIds = new Set(plucks.map((p) => p.lineId));
      nextLines = currentLines.map((line) =>
        pluckedIds.has(line.id) ? { ...line, energy: 1 } : line,
      );
    }

    const prev = get();
    if (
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

  cancelLiveLine: () => {
    const step = gestureMachine.cancel();
    set({
      liveLine: step.liveLine,
      gesturePhase: step.phase,
    });
  },
}));

import { beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { Landmark, TrackedHand } from '@/core/types';
import { lineColorForHue, lineOpacity } from '@/scene/lineModel';
import { useSceneStore } from '@/scene/sceneStore';

function hand(
  id: string,
  side: 'left' | 'right',
  x: number,
  y: number,
  isPinching: boolean,
): TrackedHand {
  const landmarks: Landmark[] = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  landmarks[8] = { x, y, z: 0 };
  return {
    id,
    hand: side,
    landmarks,
    thumbTip: { x, y },
    indexTip: { x, y },
    pinchMidpoint: { x, y },
    pinchRatio: isPinching ? 0.18 : 0.6,
    isPinching,
    confidence: 0.95,
  };
}

describe('sceneStore and lineModel', () => {
  beforeEach(() => {
    useSceneStore.getState().clear();
  });

  it('cycles palette hues, supports undo/remove/clear, and converts DTOs', () => {
    const store = useSceneStore.getState();
    const l1 = store.add({ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }, 100);
    const l2 = store.add({ x: 0.2, y: 0.8 }, { x: 0.9, y: 0.1 }, 200);

    expect(l1.hueIndex).toBe(0);
    expect(l2.hueIndex).toBe(1);
    expect(lineColorForHue(CONFIG.theme.linePalette.length)).toBe(CONFIG.theme.linePalette[0]);
    expect(useSceneStore.getState().toDTO()).toHaveLength(2);

    useSceneStore.getState().undo();
    expect(useSceneStore.getState().lines.map((l) => l.id)).toEqual([l1.id]);

    const dtos = [
      {
        id: 'dto-1',
        session_id: 's-1',
        ax: 0.1,
        ay: 0.1,
        bx: 0.9,
        by: 0.9,
        hue_index: 3,
        created_at: '2026-12-07T00:00:00Z',
      },
    ];
    useSceneStore.getState().loadFromDTO(dtos);
    expect(useSceneStore.getState().lines).toHaveLength(1);
    expect(useSceneStore.getState().nextHueIndex).toBe(4);

    useSceneStore.getState().remove('dto-1');
    expect(useSceneStore.getState().lines).toHaveLength(0);
  });

  it('evicts the oldest line over 600ms when exceeding maxLines and decays energy', () => {
    for (let i = 0; i < CONFIG.lines.maxLines + 1; i += 1) {
      useSceneStore.getState().add({ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }, 1000 + i);
    }
    const lines = useSceneStore.getState().lines;
    expect(lines).toHaveLength(CONFIG.lines.maxLines + 1);
    const evicted = lines[0];
    expect(evicted?.evictingAt).toBe(1000 + CONFIG.lines.maxLines);

    const fadeEndMs = (evicted?.evictingAt ?? 0) + CONFIG.lines.evictFadeMs;
    expect(
      evicted ? lineOpacity(evicted, fadeEndMs - CONFIG.lines.evictFadeMs / 2) : 0,
    ).toBeCloseTo(0.5, 6);

    useSceneStore.getState().tick(CONFIG.energy.decaySeconds, fadeEndMs);
    const afterFade = useSceneStore.getState().lines;
    expect(afterFade).toHaveLength(CONFIG.lines.maxLines);
    expect(afterFade.every((l) => l.energy === 0)).toBe(true);
  });

  it('processes hand frames into live preview, commit, pluck, and Esc cancel', () => {
    const viewport = { width: 1000, height: 600 };
    const h1 = hand('h1', 'left', 0.2, 0.5, true);
    const h2 = hand('h2', 'right', 0.8, 0.5, true);

    useSceneStore.getState().processHands([h1, h2], 100, viewport);
    useSceneStore.getState().processHands([h1, h2], 116, viewport);
    expect(useSceneStore.getState().gesturePhase).toBe('STRETCHING');
    expect(useSceneStore.getState().liveLine).toEqual({
      a: { x: 0.2, y: 0.5 },
      b: { x: 0.8, y: 0.5 },
    });

    // Release commits line with energy = 1 and permanent guitarNote.
    useSceneStore
      .getState()
      .processHands([h1, hand('h2', 'right', 0.8, 0.5, false)], 132, viewport);
    expect(useSceneStore.getState().lines).toHaveLength(1);
    expect(useSceneStore.getState().lines[0]?.energy).toBe(1);
    expect(useSceneStore.getState().lines[0]?.guitarNote?.frequencyHz).toBeCloseTo(82.41, 2);

    // Clear queued audio events, decay energy, then pluck with non-pinching moving fingertip.
    expect(useSceneStore.getState().consumePendingAudioEvents().commits).toHaveLength(1);
    useSceneStore.getState().tick(CONFIG.energy.decaySeconds, 2700);
    expect(useSceneStore.getState().lines[0]?.energy).toBe(0);

    useSceneStore.getState().processHands([hand('h1', 'left', 0.5, 0.4, false)], 2800, viewport);
    useSceneStore.getState().processHands([hand('h1', 'left', 0.5, 0.6, false)], 2816, viewport);
    const pluckedLine = useSceneStore.getState().lines[0];
    expect(pluckedLine?.energy).toBeGreaterThan(0.5);
    expect(pluckedLine?.vibrationPeakAmpPx).toBeGreaterThan(0);
    expect(useSceneStore.getState().consumePendingAudioEvents().plucks).toHaveLength(1);

    // Start another stretch and verify Esc cancelLiveLine resets cleanly.
    useSceneStore.getState().processHands([h1, h2], 3000, viewport);
    useSceneStore.getState().processHands([h1, h2], 3016, viewport);
    expect(useSceneStore.getState().liveLine).not.toBeNull();
    useSceneStore.getState().cancelLiveLine();
    expect(useSceneStore.getState().liveLine).toBeNull();
    expect(useSceneStore.getState().gesturePhase).toBe('IDLE');
  });
});

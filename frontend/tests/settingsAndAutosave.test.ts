import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import { useSceneStore } from '@/scene/sceneStore';
import { linesGeometrySignature } from '@/ui/hooks/useSessionStore';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';

describe('useSettingsStore and geometry signature', () => {
  beforeEach(() => {
    useSceneStore.getState().clear();
  });

  it('clamps settings tunables cleanly within safe config ranges', () => {
    const store = useSettingsStore.getState();
    store.setLineCountCap(999);
    expect(useSettingsStore.getState().lineCountCap).toBe(CONFIG.lines.maxLines);

    store.setLineCountCap(0);
    expect(useSettingsStore.getState().lineCountCap).toBe(1);

    store.setMasterVolume(1.5);
    expect(useSettingsStore.getState().masterVolume).toBe(1);

    store.setReverbMix(-0.5);
    expect(useSettingsStore.getState().reverbMix).toBe(0);

    store.setDroneGain(0.99);
    expect(useSettingsStore.getState().droneGain).toBe(CONFIG.ui.maxDroneGain);

    store.setStrumStaggerMs(250);
    expect(useSettingsStore.getState().strumStaggerMs).toBe(CONFIG.ui.maxStrumStaggerMs);

    store.setPluckEnabled(false);
    expect(useSettingsStore.getState().pluckEnabled).toBe(false);

    store.setShowSkeleton(false);
    expect(useSettingsStore.getState().showSkeleton).toBe(false);
  });

  it('keeps linesGeometrySignature invariant across energy decay ticks', () => {
    vi.spyOn(performance, 'now').mockReturnValue(100);
    useSceneStore.getState().add({ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.7 }, 100);
    const sig1 = linesGeometrySignature(useSceneStore.getState().lines);

    useSceneStore.getState().tick(1.0, 1100);
    const sig2 = linesGeometrySignature(useSceneStore.getState().lines);
    expect(sig2).toBe(sig1);

    useSceneStore.getState().add({ x: 0.2, y: 0.2 }, { x: 0.7, y: 0.9 }, 1200);
    const sig3 = linesGeometrySignature(useSceneStore.getState().lines);
    expect(sig3).not.toBe(sig1);
  });
});

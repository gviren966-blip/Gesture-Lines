import { describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '@/audio/audioEngine';
import { SoundEffects, xToStereoPan } from '@/audio/sfx';
import { SfxFrameBridge } from '@/audio/sfxBridge';
import { assignGuitarNote } from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';
import { createLine } from '@/scene/lineModel';

function makeMockAudioContext(): {
  ctx: AudioContext;
  bufferSources: Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }>;
  oscillators: Array<{
    type: OscillatorType;
    stop: ReturnType<typeof vi.fn>;
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
    };
  }>;
  createBufferMock: ReturnType<typeof vi.fn>;
} {
  const bufferSources: Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const oscillators: Array<{
    type: OscillatorType;
    stop: ReturnType<typeof vi.fn>;
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
    };
  }> = [];

  const param = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const createBufferMock = vi.fn((_ch: number, len: number) => ({
    sampleRate: 48000,
    getChannelData: () => new Float32Array(len),
  }));

  const ctx = {
    currentTime: 10,
    sampleRate: 48000,
    state: 'running',
    createBuffer: createBufferMock,
    createBufferSource: vi.fn(() => {
      const src = {
        buffer: null,
        detune: param(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src as unknown as AudioBufferSourceNode;
    }),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine' as OscillatorType,
        frequency: param(),
        detune: param(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc as unknown as OscillatorNode;
    }),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass',
      frequency: param(),
      Q: param(),
      connect: vi.fn(),
    })),
    createGain: vi.fn(() => ({
      gain: param(),
      connect: vi.fn(),
    })),
    createStereoPanner: vi.fn(() => ({
      pan: param(),
      connect: vi.fn(),
    })),
  } as unknown as AudioContext;

  return { ctx, bufferSources, oscillators, createBufferMock };
}

describe('SoundEffects (round-robin velocity layers, drone LFO, vibrato, sound check)', () => {
  it('caches 3 round-robin x 2 velocity buffers cleanly, rotates round-robin, and ducks drone', () => {
    expect(xToStereoPan(0)).toBe(-1);
    expect(xToStereoPan(0.5)).toBe(0);
    expect(xToStereoPan(1)).toBe(1);

    const { ctx, bufferSources, createBufferMock } = makeMockAudioContext();
    const duckDrone = vi.fn();
    const engine = {
      isReady: () => true,
      getContext: () => ctx,
      getOutputBus: () => ({}) as AudioNode,
      duckDrone,
    } as unknown as AudioEngine;

    const sfx = new SoundEffects(engine);
    const openE = assignGuitarNote([], { x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 });

    // Plucks 1..3 populate soft+hard buffers for RR 0,1,2 (6 buffers); pluck 4 reuses RR 0 cleanly.
    sfx.playPluck({ note: openE, positionAlongLine: 0.3, pan: 0, strength: 0.5 });
    sfx.playPluck({ note: openE, positionAlongLine: 0.3, pan: 0, strength: 0.5 });
    sfx.playPluck({ note: openE, positionAlongLine: 0.3, pan: 0, strength: 0.5 });
    expect(createBufferMock).toHaveBeenCalledTimes(6);

    sfx.playPluck({ note: openE, positionAlongLine: 0.3, pan: 0, strength: 0.5 });
    expect(createBufferMock).toHaveBeenCalledTimes(6);
    expect(duckDrone).toHaveBeenCalledTimes(4);
    expect(bufferSources.length).toBeGreaterThanOrEqual(4);
  });

  it('steals the quietest voice when exceeding maxPolyphony (10)', () => {
    const { ctx, bufferSources } = makeMockAudioContext();
    const engine = {
      isReady: () => true,
      getContext: () => ctx,
      getOutputBus: () => ({}) as AudioNode,
    } as unknown as AudioEngine;

    const sfx = new SoundEffects(engine);
    const note = assignGuitarNote([], { x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 });

    // Voice 2 has strength 0.25 (soft layer only -> 1 source); voices 0,1,3..9 strong -> 11th steals voice 2.
    const countBeforeQuiet: number[] = [];
    for (let i = 0; i < CONFIG.audio.maxPolyphony; i += 1) {
      countBeforeQuiet.push(bufferSources.length);
      sfx.playPluck({
        note,
        positionAlongLine: 0.5,
        pan: 0,
        strength: i === 2 ? 0.25 : 0.95,
      });
    }
    const quietStartIdx = countBeforeQuiet[2] ?? 0;
    expect(bufferSources[quietStartIdx]?.stop).toHaveBeenCalledTimes(1);

    sfx.playPluck({ note, positionAlongLine: 0.5, pan: 0, strength: 0.95 });
    expect(bufferSources[quietStartIdx]?.stop).toHaveBeenCalledTimes(2);
    expect(bufferSources[0]?.stop).toHaveBeenCalledTimes(1);
  });

  it('creates 3x3 sine+LFO drone and stretch sine+triangle+vibrato, and stops all on off', () => {
    const { ctx, oscillators } = makeMockAudioContext();
    const setSfxMuted = vi.fn();
    const engine = {
      isReady: () => true,
      getContext: () => ctx,
      getOutputBus: () => ({}) as AudioNode,
      getDroneBus: () => ({}) as AudioNode,
      setSfxMuted,
    } as unknown as AudioEngine;

    const sfx = new SoundEffects(engine);
    sfx.updateStretchTone(0.5, 0.4); // sine + triangle + vibrato LFO = 3 oscs
    sfx.updateDrone(1.2); // 9 drone sines + 1 cutoff LFO = 10 oscs
    expect(oscillators).toHaveLength(13);
    expect(oscillators.some((o) => o.type === 'sawtooth')).toBe(false);

    sfx.setEnabled(false);
    expect(setSfxMuted).toHaveBeenCalledWith(true);
    for (const osc of oscillators) {
      expect(osc.stop).toHaveBeenCalled();
    }
  });

  it('plays sound check sequence and triggers left-to-right strum + spark riser in SfxFrameBridge', () => {
    const { ctx, bufferSources } = makeMockAudioContext();
    const engine = {
      isReady: () => true,
      getContext: () => ctx,
      getOutputBus: () => ({}) as AudioNode,
    } as unknown as AudioEngine;
    const sfxReal = new SoundEffects(engine);
    sfxReal.playSoundCheck();
    // 6 strings * 3 phases (seq + strum + chord) -> at least 18 voices triggered.
    expect(bufferSources.length).toBeGreaterThanOrEqual(18);

    const playPluck = vi.fn();
    const playSparkRiser = vi.fn();
    const mockSfx = {
      updateStretchTone: vi.fn(),
      stopStretchTone: vi.fn(),
      playCommitPluck: vi.fn(),
      playPluck,
      updateDrone: vi.fn(),
      playSparkRiser,
    } as unknown as SoundEffects;

    const lRight = createLine({ x: 0.7, y: 0.2 }, { x: 0.9, y: 0.8 }, 0, 100, 'lr');
    const lLeft = createLine({ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.8 }, 1, 100, 'll');
    const intersections = [
      { lineAId: 'll', lineBId: 'lr', point: { x: 0.4, y: 0.5 } },
      { lineAId: 'll', lineBId: 'lr', point: { x: 0.5, y: 0.5 } },
      { lineAId: 'll', lineBId: 'lr', point: { x: 0.6, y: 0.5 } },
    ];
    new SfxFrameBridge().step(
      mockSfx,
      [lRight, lLeft],
      null,
      intersections,
      [
        {
          lineId: 'lr',
          handId: 'h1',
          fingerIndex: 8,
          positionAlongLine: 0.5,
          strength: 0.7,
          point: { x: 0.8, y: 0.5 },
          timestamp: 100,
        },
        {
          lineId: 'll',
          handId: 'h1',
          fingerIndex: 8,
          positionAlongLine: 0.5,
          strength: 0.5,
          point: { x: 0.2, y: 0.5 },
          timestamp: 100,
        },
      ],
      [],
      1 / 60,
      2000,
      20,
      true,
    );

    expect(playPluck).toHaveBeenCalledTimes(2);
    expect(playSparkRiser).toHaveBeenCalledWith(2000);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { CONFIG } from '@/core/config';
import type { AudioEngine } from '@/audio/audioEngine';
import { lengthToStretchHz, quantizePentatonicHz, SoundEffects, xToStereoPan } from '@/audio/sfx';

function makeMockAudioContext(): {
  ctx: AudioContext;
  oscillators: Array<{
    stop: ReturnType<typeof vi.fn>;
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
    };
  }>;
} {
  const oscillators: Array<{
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

  const ctx = {
    currentTime: 10,
    sampleRate: 48000,
    state: 'running',
    createBuffer: vi.fn((_ch: number, len: number) => ({
      sampleRate: 48000,
      getChannelData: () => new Float32Array(len),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine',
        frequency: param(),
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

  return { ctx, oscillators };
}

describe('sfx synthesis and pentatonic helpers', () => {
  it('quantizes pentatonic pitch inversely to line length and clamps pan', () => {
    const longHz = quantizePentatonicHz(1.0);
    const shortHz = quantizePentatonicHz(0.0);
    expect(longHz).toBeCloseTo(CONFIG.audio.rootNoteHz, 6);
    expect(shortHz).toBeGreaterThan(longHz);

    expect(lengthToStretchHz(1)).toBeCloseTo(CONFIG.audio.stretchMinHz, 6);
    expect(lengthToStretchHz(0)).toBeCloseTo(CONFIG.audio.stretchMaxHz, 6);
    expect(xToStereoPan(0)).toBe(-1);
    expect(xToStereoPan(0.5)).toBe(0);
    expect(xToStereoPan(1)).toBe(1);
  });

  it('produces no audio before AudioEngine is ready and steals oldest voice past maxPolyphony', () => {
    const { ctx, oscillators } = makeMockAudioContext();
    let ready = false;
    const engine = {
      isReady: () => ready,
      getContext: () => (ready ? ctx : null),
      getOutputBus: () => (ready ? ({} as AudioNode) : null),
    } as unknown as AudioEngine;

    const sfx = new SoundEffects(engine);
    sfx.playPinchClick();
    sfx.playPluck({ lengthNorm: 0.5, pan: 0, speed: 1 });
    expect(oscillators).toHaveLength(0);

    ready = true;
    for (let i = 0; i < CONFIG.audio.maxPolyphony + 2; i += 1) {
      sfx.playPluck({ lengthNorm: 0.3, pan: 0.2, speed: 0.8 });
    }
    expect(oscillators).toHaveLength(CONFIG.audio.maxPolyphony + 2);
    // The oldest 2 voices were stolen with early stop calls (plus normal stop at end).
    expect(oscillators[0]?.stop).toHaveBeenCalledTimes(2);
    expect(oscillators[1]?.stop).toHaveBeenCalledTimes(2);
    expect(oscillators[2]?.stop).toHaveBeenCalledTimes(1);
  });

  it('updates stretch tone via setTargetAtTime and stops all voices + drone + reverb on setEnabled(false)', () => {
    const { ctx, oscillators } = makeMockAudioContext();
    const setSfxMuted = vi.fn();
    const engine = {
      isReady: () => true,
      getContext: () => ctx,
      getOutputBus: () => ({}) as AudioNode,
      setSfxMuted,
    } as unknown as AudioEngine;

    const sfx = new SoundEffects(engine);
    sfx.updateStretchTone(0.5);
    sfx.updateDrone(1.5);
    sfx.playPluck({ lengthNorm: 0.4, pan: 0, speed: 0.9, delayMs: 40 });
    expect(oscillators).toHaveLength(4); // 1 stretch + 2 drone (root+oct) + 1 pluck

    sfx.setEnabled(false);
    expect(setSfxMuted).toHaveBeenCalledWith(true);
    for (const osc of oscillators) {
      expect(osc.stop).toHaveBeenCalled();
    }

    sfx.playCommitZap();
    expect(oscillators).toHaveLength(4);
  });
});

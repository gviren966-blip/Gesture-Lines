import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '@/audio/audioEngine';

describe('AudioEngine', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds body peaking filters + reverb + limiter on resume and disconnects on dispose()', async () => {
    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const suspendMock = vi.fn().mockResolvedValue(undefined);
    const closeMock = vi.fn().mockResolvedValue(undefined);
    const disconnectMock = vi.fn();
    const filterFreqs: number[] = [];

    const makeNode = () => ({
      gain: { value: 0, setTargetAtTime: vi.fn(), cancelScheduledValues: vi.fn() },
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      frequency: { value: 0 },
      Q: { value: 0 },
      type: 'lowpass',
      buffer: null,
      connect: vi.fn(),
      disconnect: disconnectMock,
    });

    const filters: ReturnType<typeof makeNode>[] = [];

    class FakeAudioContext {
      state: AudioContextState = 'suspended';
      sampleRate = 48000;
      currentTime = 0;
      destination = {};
      createGain = vi.fn(() => makeNode());
      createConvolver = vi.fn(() => makeNode());
      createDynamicsCompressor = vi.fn(() => makeNode());
      createBiquadFilter = vi.fn(() => {
        const node = makeNode();
        filters.push(node);
        return node;
      });
      createBuffer = vi.fn((_c: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      }));
      resume = vi.fn(async () => {
        this.state = 'running';
        await resumeMock();
      });
      suspend = vi.fn(async () => {
        this.state = 'suspended';
        await suspendMock();
      });
      close = closeMock;
    }

    vi.stubGlobal('window', { AudioContext: FakeAudioContext });

    const engine = new AudioEngine();
    expect(engine.isReady()).toBe(false);
    expect(engine.getContext()).toBeNull();

    await engine.resume();
    expect(engine.isReady()).toBe(true);
    expect(resumeMock).toHaveBeenCalledTimes(1);
    for (const f of filters) {
      filterFreqs.push(f.frequency.value);
    }
    expect(filterFreqs).toEqual([100, 200]);

    engine.setSfxMuted(true);
    engine.setSfxMuted(false);
    await engine.suspendForHidden();
    expect(suspendMock).toHaveBeenCalledTimes(1);
    await engine.resumeFromVisible();
    expect(resumeMock).toHaveBeenCalledTimes(2);

    engine.setMasterVolume(0.75);
    engine.dispose();
    expect(engine.isReady()).toBe(false);
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(disconnectMock).toHaveBeenCalled();
  });
});

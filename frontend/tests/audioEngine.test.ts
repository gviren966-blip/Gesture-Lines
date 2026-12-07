import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '@/audio/audioEngine';

describe('AudioEngine (master mix graph, body convolver, Haas reverb, ducking)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('wires HPF, body convolver, EQ, Haas reverb, compressor, soft-clip, limiter, and tears down cleanly', async () => {
    const resumeMock = vi.fn().mockResolvedValue(undefined);
    const suspendMock = vi.fn().mockResolvedValue(undefined);
    const closeMock = vi.fn().mockResolvedValue(undefined);
    const disconnectMock = vi.fn();

    const makeNode = () => ({
      gain: {
        value: 0,
        setValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
      },
      threshold: { value: 0 },
      knee: { value: 0 },
      ratio: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      frequency: { value: 0 },
      Q: { value: 0 },
      delayTime: { value: 0 },
      curve: null,
      oversample: 'none',
      type: 'lowpass',
      buffer: null,
      connect: vi.fn(),
      disconnect: disconnectMock,
    });

    const filters: ReturnType<typeof makeNode>[] = [];
    const delays: ReturnType<typeof makeNode>[] = [];

    class FakeAudioContext {
      state: AudioContextState = 'suspended';
      sampleRate = 48000;
      currentTime = 0;
      destination = {};
      createGain = vi.fn(() => makeNode());
      createConvolver = vi.fn(() => makeNode());
      createDynamicsCompressor = vi.fn(() => makeNode());
      createWaveShaper = vi.fn(() => makeNode());
      createChannelSplitter = vi.fn(() => makeNode());
      createChannelMerger = vi.fn(() => makeNode());
      createDelay = vi.fn(() => {
        const node = makeNode();
        delays.push(node);
        return node;
      });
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

    await engine.resume();
    expect(engine.isReady()).toBe(true);
    expect(filters.map((f) => `${f.type}:${String(f.frequency.value)}`)).toEqual([
      'highpass:45',
      'peaking:300',
      'highshelf:6000',
    ]);
    // 18 ms pre-delay + 12 ms Haas stereo offset
    expect(delays.map((d) => d.delayTime.value)).toEqual([0.018, 0.03]);

    engine.duckDrone();
    engine.setBodyMix(0.3);
    engine.setReverbMix(0.28);
    engine.setSfxMuted(true);
    engine.setSfxMuted(false);
    await engine.suspendForHidden();
    expect(suspendMock).toHaveBeenCalledTimes(1);
    await engine.resumeFromVisible();
    expect(resumeMock).toHaveBeenCalledTimes(2);

    engine.dispose();
    expect(engine.isReady()).toBe(false);
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(disconnectMock).toHaveBeenCalled();
  });
});

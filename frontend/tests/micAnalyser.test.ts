import { describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '@/audio/audioEngine';
import { computeNormalizedRms, MicAnalyser, smoothMicLevel } from '@/audio/micAnalyser';
import { InputErrorCode } from '@/input/inputSource';
import { MicSource } from '@/input/micSource';

describe('micAnalyser and micSource', () => {
  it('computes RMS in [0, 1] and applies fast attack / slower release smoothing', () => {
    expect(computeNormalizedRms(new Float32Array(0))).toBe(0);
    expect(computeNormalizedRms(new Float32Array([0, 0, 0, 0]))).toBe(0);
    const loud = computeNormalizedRms(new Float32Array([0.5, -0.5, 0.5, -0.5]));
    expect(loud).toBe(1);

    const attacked = smoothMicLevel(0, 1, 0.5, 0.1);
    const released = smoothMicLevel(1, 0, 0.5, 0.1);
    expect(attacked).toBeCloseTo(0.5, 6);
    expect(released).toBeCloseTo(0.9, 6);
  });

  it('reuses MediaElementAudioSourceNode and mutes speakers while keeping analysis active', () => {
    const speakerParam = { value: 1, setTargetAtTime: vi.fn() };
    const createMediaElementSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
    const analyser = {
      fftSize: 1024,
      disconnect: vi.fn(),
      getFloatTimeDomainData: vi.fn((buf: Float32Array) => {
        buf.fill(0.2);
      }),
    };

    const ctx = {
      currentTime: 5,
      destination: {},
      createAnalyser: vi.fn(() => analyser),
      createMediaElementSource,
      createGain: vi.fn(() => ({ gain: speakerParam, connect: vi.fn(), disconnect: vi.fn() })),
    } as unknown as AudioContext;

    const engine = { getContext: () => ctx } as unknown as AudioEngine;
    const micAnalyser = new MicAnalyser(engine);
    const fakeVideo = {} as HTMLMediaElement;

    micAnalyser.attachMediaElement(fakeVideo, true);
    expect(speakerParam.value).toBe(0);
    expect(micAnalyser.sample()).toBeGreaterThan(0);

    // Re-attaching the same <video> element must not call createMediaElementSource twice.
    micAnalyser.attachMediaElement(fakeVideo, false);
    expect(createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(speakerParam.value).toBe(1);

    micAnalyser.setSpeakerMuted(true);
    expect(speakerParam.setTargetAtTime).toHaveBeenCalled();
  });

  it('maps MicSource permission errors cleanly', async () => {
    const denied = Object.assign(new Error('nope'), { name: 'NotAllowedError' });
    const mic = new MicSource({
      mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(denied) },
    });
    const onError = vi.fn();
    mic.onError(onError);

    await expect(mic.start()).rejects.toThrow();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: InputErrorCode.PermissionDenied }),
    );
  });
});

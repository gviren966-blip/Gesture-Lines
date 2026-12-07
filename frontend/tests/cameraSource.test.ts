import { describe, expect, it, vi } from 'vitest';
import { CameraSource, classifyCameraError } from '@/input/cameraSource';
import { InputErrorCode } from '@/input/inputSource';

describe('cameraSource error classification and lifecycle', () => {
  it('classifies NotAllowedError, NotFoundError, and NotReadableError into InputErrorCode', () => {
    const denied = new Error('denied');
    denied.name = 'NotAllowedError';
    expect(classifyCameraError(denied).code).toBe(InputErrorCode.PermissionDenied);

    const missing = new Error('none');
    missing.name = 'NotFoundError';
    expect(classifyCameraError(missing).code).toBe(InputErrorCode.NoDevice);

    const busy = new Error('busy');
    busy.name = 'NotReadableError';
    expect(classifyCameraError(busy).code).toBe(InputErrorCode.DeviceLost);
  });

  it('requests audio constraints only when enableAudio is true', async () => {
    const getUserMedia = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('x'), { name: 'NotFoundError' }));
    const fakeVideo = {
      srcObject: null,
      playsInline: false,
      muted: false,
      play: vi.fn(),
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;

    const camNoAudio = new CameraSource({
      video: fakeVideo,
      enableAudio: false,
      mediaDevices: { getUserMedia },
    });
    await expect(camNoAudio.start()).rejects.toThrow();
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: false,
    });

    const camWithAudio = new CameraSource({
      video: fakeVideo,
      enableAudio: true,
      mediaDevices: { getUserMedia },
    });
    await expect(camWithAudio.start()).rejects.toThrow();
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  });

  it('emits device_lost when an active track ends unexpectedly, but not on stop()', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const stopTrack = vi.fn();
    const fakeTrack = {
      stop: stopTrack,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const set = listeners.get(event) ?? new Set<() => void>();
        set.add(cb);
        listeners.set(event, set);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        listeners.get(event)?.delete(cb);
      }),
    } as unknown as MediaStreamTrack;

    const fakeStream = {
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    const fakeVideo = {
      srcObject: null,
      playsInline: false,
      muted: false,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
    } as unknown as HTMLVideoElement;

    const cam = new CameraSource({
      video: fakeVideo,
      enableAudio: false,
      mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(fakeStream) },
    });

    const onError = vi.fn();
    cam.onError(onError);
    await cam.start();

    for (const cb of listeners.get('ended') ?? []) {
      cb();
    }
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: InputErrorCode.DeviceLost }),
    );

    onError.mockClear();
    await cam.start();
    cam.stop();
    expect(onError).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });
});

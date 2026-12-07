import { afterEach, describe, expect, it, vi } from 'vitest';
import { FileSource } from '@/input/fileSource';
import { InputErrorCode } from '@/input/inputSource';

describe('FileSource', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loops a selected video file and revokes object URL on stop()', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-clip');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const listeners = new Map<string, Set<() => void>>();
    const pauseVideo = vi.fn();
    const fakeVideo = {
      srcObject: null,
      src: '',
      loop: false,
      playsInline: false,
      muted: true,
      play: vi.fn().mockResolvedValue(undefined),
      pause: pauseVideo,
      load: vi.fn(),
      removeAttribute: vi.fn(),
      addEventListener: vi.fn((event: string, cb: () => void) => {
        const set = listeners.get(event) ?? new Set<() => void>();
        set.add(cb);
        listeners.set(event, set);
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        listeners.get(event)?.delete(cb);
      }),
    } as unknown as HTMLVideoElement;

    const file = new File(['bytes'], 'clip.mp4', { type: 'video/mp4' });
    const source = new FileSource({ video: fakeVideo, file });
    const onError = vi.fn();
    source.onError(onError);

    await source.start();
    expect(createUrl).toHaveBeenCalledWith(file);
    expect(fakeVideo.src).toBe('blob:mock-clip');
    expect(fakeVideo.loop).toBe(true);
    expect(fakeVideo.muted).toBe(false);

    for (const cb of listeners.get('error') ?? []) {
      cb();
    }
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ code: InputErrorCode.FileLoadFailed }),
    );

    source.stop();
    expect(revokeUrl).toHaveBeenCalledWith('blob:mock-clip');
    expect(pauseVideo).toHaveBeenCalled();
  });
});

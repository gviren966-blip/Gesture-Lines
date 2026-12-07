import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { CONFIG } from '@/core/config';
import type { Landmark } from '@/core/types';
import {
  createHandLandmarker,
  HandPostProcessor,
  HandTracker,
  rawDetectionToMirrored,
  type RawHandDetection,
} from '@/vision/handTracker';

function makeRawHand(
  wristX: number,
  wristY: number,
  handedness: 'Left' | 'Right',
): RawHandDetection {
  const landmarks: Landmark[] = Array.from({ length: 21 }, (_, idx) => ({
    x: wristX + idx * 0.002,
    y: wristY - idx * 0.005,
    z: 0,
  }));
  landmarks[0] = { x: wristX, y: wristY, z: 0 };
  landmarks[9] = { x: wristX, y: wristY - 0.2, z: 0 };
  landmarks[4] = { x: wristX + 0.01, y: wristY - 0.1, z: 0 };
  landmarks[8] = { x: wristX + 0.03, y: wristY - 0.1, z: 0 };
  return { handedness, confidence: 0.95, landmarks };
}

describe('handTracker post-processing', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back to CPU delegate when GPU delegate initialization fails', async () => {
    const fakeModel = { close: vi.fn() } as unknown as HandLandmarker;
    type WasmFileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
    const forVisionTasks = vi
      .fn<typeof FilesetResolver.forVisionTasks>()
      .mockResolvedValue({} as WasmFileset);
    const createFromOptions = vi
      .fn<typeof HandLandmarker.createFromOptions>()
      .mockRejectedValueOnce(new Error('WebGL context unavailable'))
      .mockResolvedValueOnce(fakeModel);

    const model = await createHandLandmarker({ forVisionTasks, createFromOptions });
    expect(model).toBe(fakeModel);
    expect(createFromOptions).toHaveBeenCalledTimes(2);
    const firstOpts = createFromOptions.mock.calls[0]?.[1] as {
      baseOptions?: { delegate?: string };
    };
    const secondOpts = createFromOptions.mock.calls[1]?.[1] as {
      baseOptions?: { delegate?: string };
    };
    expect(firstOpts.baseOptions?.delegate).toBe('GPU');
    expect(secondOpts.baseOptions?.delegate).toBe('CPU');
  });
  it('mirrors X coordinates and handedness once in rawDetectionToMirrored', () => {
    const raw = makeRawHand(0.2, 0.7, 'Left');
    const mirrored = rawDetectionToMirrored(raw);
    expect(mirrored.hand).toBe('right');
    expect(mirrored.landmarks[0]?.x).toBeCloseTo(0.8, 6);
    expect(mirrored.landmarks[0]?.y).toBeCloseTo(0.7, 6);
  });

  it('retains stable hand IDs across frames and smooths landmark jumps', () => {
    const processor = new HandPostProcessor(500);
    const first = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000);
    expect(first).toHaveLength(1);
    const id1 = first[0]?.id;

    // Slight movement + jitter should preserve ID and damp the step.
    const second = processor.process([makeRawHand(0.25, 0.7, 'Left')], 1016);
    expect(second[0]?.id).toBe(id1);
    expect(second[0]?.landmarks[0]?.x).toBeLessThan(0.8);
    expect(second[0]?.landmarks[0]?.x).toBeGreaterThan(0.75);
  });

  it('resets hand slot and filters after absence exceeding filterResetTimeoutMs', () => {
    const timeout = CONFIG.tracking.filterResetTimeoutMs;
    const processor = new HandPostProcessor(timeout);

    const frame1 = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000);
    const firstId = frame1[0]?.id;

    // Disappear for longer than timeout -> next detection gets a fresh slot/filter.
    const frame2 = processor.process([], 1000 + timeout + 50);
    expect(frame2).toHaveLength(0);

    const frame3 = processor.process([makeRawHand(0.2, 0.7, 'Left')], 1000 + timeout + 100);
    expect(frame3).toHaveLength(1);
    expect(frame3[0]?.id).not.toBe(firstId);
    // Fresh One Euro filter passes first sample straight through without lag.
    expect(frame3[0]?.landmarks[0]?.x).toBeCloseTo(0.8, 6);
  });

  it('pauses scheduled frames on hidden tab, resumes on visible, and cleans up on dispose()', async () => {
    const closeMock = vi.fn();
    const fakeModel = { close: closeMock } as unknown as HandLandmarker;
    const cancelVfc = vi.fn();
    let vfcSeq = 0;
    const requestVfc = vi.fn(() => {
      vfcSeq += 1;
      return vfcSeq;
    });
    const fakeVideo = {
      requestVideoFrameCallback: requestVfc,
      cancelVideoFrameCallback: cancelVfc,
      readyState: 0,
      videoWidth: 1280,
      paused: false,
      ended: false,
    } as unknown as HTMLVideoElement;

    const listeners = new Map<string, () => void>();
    const fakeDoc = {
      visibilityState: 'visible' as DocumentVisibilityState,
      addEventListener: vi.fn((type: string, cb: () => void) => {
        listeners.set(type, cb);
      }),
      removeEventListener: vi.fn((type: string) => {
        listeners.delete(type);
      }),
    };
    vi.stubGlobal('document', fakeDoc);

    const tracker = new HandTracker(async () => Promise.resolve(fakeModel));
    await tracker.start(fakeVideo, vi.fn(), vi.fn());
    expect(requestVfc).toHaveBeenCalledTimes(1);

    fakeDoc.visibilityState = 'hidden';
    listeners.get('visibilitychange')?.();
    expect(cancelVfc).toHaveBeenCalledWith(1);

    fakeDoc.visibilityState = 'visible';
    listeners.get('visibilitychange')?.();
    expect(requestVfc).toHaveBeenCalledTimes(2);

    tracker.dispose();
    expect(cancelVfc).toHaveBeenCalledWith(2);
    expect(listeners.size).toBe(0);
    expect(closeMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  isStageRecordingSupported,
  recordingExtensionForMime,
  selectSupportedRecordingMime,
} from '@/recording/recorder';

describe('recorder utilities', () => {
  it('picks the highest-priority supported MIME type (vp9/opus -> vp8 -> mp4)', () => {
    const vp8Only = vi.fn((mime: string) => mime === 'video/webm;codecs=vp8,opus');
    expect(selectSupportedRecordingMime(vp8Only)).toBe('video/webm;codecs=vp8,opus');

    const mp4Only = vi.fn((mime: string) => mime === 'video/mp4');
    expect(selectSupportedRecordingMime(mp4Only)).toBe('video/mp4');

    const none = vi.fn(() => false);
    expect(selectSupportedRecordingMime(none)).toBe('');
  });

  it('derives file extension and detects MediaRecorder + captureStream support', () => {
    expect(recordingExtensionForMime('video/mp4')).toBe('mp4');
    expect(recordingExtensionForMime('video/webm;codecs=vp9,opus')).toBe('webm');
    expect(isStageRecordingSupported()).toBe(false);

    vi.stubGlobal('MediaRecorder', function FakeMediaRecorder(): void {});
    vi.stubGlobal('HTMLCanvasElement', {
      prototype: { captureStream: () => ({}) as MediaStream },
    });
    expect(isStageRecordingSupported()).toBe(true);
    vi.unstubAllGlobals();
  });
});

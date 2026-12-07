import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '@/api/client';
import { ApiError } from '@/api/client';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';
import { useSessionStore } from '@/ui/hooks/useSessionStore';

describe('useRecordingStore', () => {
  beforeEach(() => {
    useRecordingStore.getState().stopPolling();
    useRecordingStore.setState({
      recordings: [],
      loadingRecordings: false,
      isRecording: false,
      recordingElapsedMs: 0,
      previewClip: null,
      isUploading: false,
      uploadProgress: null,
    });
    useSessionStore.setState({
      capabilities: { transcription: false, maxUploadMb: 50 },
      activeSessionId: 's1',
      toasts: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uploads preview clip with progress and skips transcribe when disabled', async () => {
    const mockRec = {
      id: 'rec-1',
      session_id: 's1',
      filename: 'rec-1.webm',
      mime: 'video/webm',
      size_bytes: 5,
      duration_s: 2.5,
      created_at: '2026-12-07T00:00:00Z',
      transcript_text: null,
      transcript_status: 'none' as const,
    };
    const uploadSpy = vi
      .spyOn(apiClient, 'uploadRecording')
      .mockImplementation(async (_blob, opts) => {
        opts?.onProgress?.(0.5);
        opts?.onProgress?.(1);
        return Promise.resolve(mockRec);
      });
    const transcribeSpy = vi.spyOn(apiClient, 'transcribeRecording');

    useRecordingStore.getState().setPreviewClip({
      blob: new Blob(['hello'], { type: 'video/webm' }),
      mimeType: 'video/webm',
      durationSeconds: 2.5,
      createdAtMs: 1000,
    });

    const uploaded = await useRecordingStore.getState().uploadPreviewClip();
    expect(uploaded?.id).toBe('rec-1');
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    expect(transcribeSpy).not.toHaveBeenCalled();
    expect(useRecordingStore.getState().recordings[0]?.id).toBe('rec-1');
    expect(useRecordingStore.getState().uploadProgress).toBeNull();
  });

  it('calls transcribe and polls until done when capabilities.transcription is true', async () => {
    vi.useFakeTimers();
    useSessionStore.setState({
      capabilities: { transcription: true, maxUploadMb: 50 },
      activeSessionId: null,
      toasts: [],
    });

    const initialRec = {
      id: 'rec-2',
      session_id: null,
      filename: 'rec-2.webm',
      mime: 'video/webm',
      size_bytes: 5,
      duration_s: 3.0,
      created_at: '2026-12-07T00:00:00Z',
      transcript_text: null,
      transcript_status: 'none' as const,
    };
    vi.spyOn(apiClient, 'uploadRecording').mockResolvedValue(initialRec);
    vi.spyOn(apiClient, 'transcribeRecording').mockResolvedValue({
      ...initialRec,
      transcript_status: 'pending',
    });
    vi.spyOn(apiClient, 'getRecording').mockResolvedValue({
      ...initialRec,
      transcript_status: 'done',
      transcript_text: 'spoken notes',
    });

    useRecordingStore.getState().setPreviewClip({
      blob: new Blob(['hello'], { type: 'video/webm' }),
      mimeType: 'video/webm',
      durationSeconds: 3.0,
      createdAtMs: 2000,
    });

    await useRecordingStore.getState().uploadPreviewClip();
    await vi.runAllTimersAsync();

    expect(useRecordingStore.getState().recordings[0]?.transcript_status).toBe('done');
    expect(useRecordingStore.getState().recordings[0]?.transcript_text).toBe('spoken notes');
    vi.useRealTimers();
  });

  it('rolls back optimistic recording deletion on API failure', async () => {
    const rec = {
      id: 'rec-del',
      session_id: null,
      filename: 'rec-del.webm',
      mime: 'video/webm',
      size_bytes: 100,
      duration_s: 1,
      created_at: '2026-12-07T00:00:00Z',
      transcript_text: null,
      transcript_status: 'none' as const,
    };
    useRecordingStore.setState({ recordings: [rec] });
    vi.spyOn(apiClient, 'deleteRecording').mockRejectedValue(
      new ApiError(500, 'internal_error', 'Delete failed'),
    );

    await useRecordingStore.getState().deleteRecording('rec-del');
    expect(useRecordingStore.getState().recordings).toHaveLength(1);
    expect(useSessionStore.getState().toasts.at(-1)?.kind).toBe('error');
  });
});

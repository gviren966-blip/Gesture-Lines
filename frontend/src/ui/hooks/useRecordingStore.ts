import { create } from 'zustand';
import {
  ApiError,
  deleteRecording as apiDeleteRecording,
  getRecording,
  listRecordings as apiListRecordings,
  transcribeRecording,
  uploadRecording,
  type RecordingRead,
} from '@/api/client';
import { CONFIG } from '@/core/config';
import { recordingExtensionForMime, type RecordedClip } from '@/recording/recorder';
import {
  isApiUnavailableError,
  isBackendOfflineError,
  useSessionStore,
} from '@/ui/hooks/useSessionStore';

/** Recorded local preview clip plus object URL and safe download filename. */
export interface PreviewClip {
  readonly clip: RecordedClip;
  readonly url: string;
  readonly filename: string;
}

/** Zustand store managing local recording preview, upload progress, polling, and saved list. */
export interface RecordingStoreState {
  readonly recordings: readonly RecordingRead[];
  readonly loadingRecordings: boolean;
  readonly isRecording: boolean;
  readonly recordingElapsedMs: number;
  readonly previewClip: PreviewClip | null;
  readonly isUploading: boolean;
  readonly uploadProgress: number | null;
  loadRecordings: () => Promise<void>;
  setRecordingState: (active: boolean, elapsedMs?: number) => void;
  setRecordingElapsedMs: (elapsedMs: number) => void;
  setPreviewClip: (clip: RecordedClip) => void;
  clearPreviewClip: () => void;
  uploadPreviewClip: () => Promise<RecordingRead | null>;
  deleteRecording: (recordingId: string) => Promise<void>;
  stopPolling: () => void;
}

const activePollTimers = new Set<ReturnType<typeof globalThis.setTimeout>>();

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

function revokePreviewUrl(preview: PreviewClip | null): void {
  if (preview && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(preview.url);
  }
}

export const useRecordingStore = create<RecordingStoreState>((set, get) => ({
  recordings: [],
  loadingRecordings: false,
  isRecording: false,
  recordingElapsedMs: 0,
  previewClip: null,
  isUploading: false,
  uploadProgress: null,

  loadRecordings: async () => {
    set({ loadingRecordings: true });
    try {
      const recordings = await apiListRecordings();
      set({ recordings, loadingRecordings: false });
      useSessionStore.getState().setBackendOffline(false);
    } catch (err) {
      set({ loadingRecordings: false });
      if (isApiUnavailableError(err)) {
        useSessionStore.getState().setBackendOffline(true);
      } else {
        useSessionStore
          .getState()
          .pushToast('error', errorText(err, 'Failed to load recordings from backend.'));
      }
    }
  },

  setRecordingState: (active, elapsedMs = 0) => {
    set({ isRecording: active, recordingElapsedMs: elapsedMs });
  },

  setRecordingElapsedMs: (elapsedMs) => {
    set({ recordingElapsedMs: elapsedMs });
  },

  setPreviewClip: (clip) => {
    revokePreviewUrl(get().previewClip);
    const stamp = new Date(clip.createdAtMs).toISOString().replace(/[:.]/g, '-');
    const filename = `gesture-lines-${stamp}.${recordingExtensionForMime(clip.mimeType)}`;
    const url =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(clip.blob)
        : '';
    set({ previewClip: { clip, url, filename } });
  },

  clearPreviewClip: () => {
    revokePreviewUrl(get().previewClip);
    set({ previewClip: null });
  },

  uploadPreviewClip: async () => {
    const preview = get().previewClip;
    if (!preview || get().isUploading) {
      return null;
    }

    const { capabilities, activeSessionId, pushToast } = useSessionStore.getState();
    const maxBytes = capabilities.maxUploadMb * CONFIG.recording.bytesPerMib;
    if (preview.clip.blob.size > maxBytes) {
      pushToast(
        'error',
        `Recording exceeds server upload limit (${String(capabilities.maxUploadMb)} MB).`,
      );
      return null;
    }

    set({ isUploading: true, uploadProgress: 0 });
    try {
      const created = await uploadRecording(preview.clip.blob, {
        sessionId: activeSessionId ?? undefined,
        durationS: Number(preview.clip.durationSeconds.toFixed(2)),
        filename: preview.filename,
        onProgress: (progress) => {
          set({ uploadProgress: progress });
        },
      });
      set((s) => ({
        recordings: [created, ...s.recordings],
        isUploading: false,
        uploadProgress: null,
      }));
      pushToast('info', 'Recording uploaded.');

      if (capabilities.transcription) {
        void startTranscriptionAndPoll(created.id, set);
      }
      return created;
    } catch (err) {
      set({ isUploading: false, uploadProgress: null });
      if (isBackendOfflineError(err)) {
        useSessionStore.getState().setBackendOffline(true);
      }
      pushToast('error', errorText(err, 'Upload failed.'));
      return null;
    }
  },

  deleteRecording: async (recordingId) => {
    const prev = get().recordings;
    set({ recordings: prev.filter((r) => r.id !== recordingId) });
    try {
      await apiDeleteRecording(recordingId);
    } catch (err) {
      set({ recordings: prev });
      useSessionStore
        .getState()
        .pushToast('error', errorText(err, 'Delete failed; recording restored.'));
    }
  },

  stopPolling: () => {
    for (const timerId of activePollTimers) {
      globalThis.clearTimeout(timerId);
    }
    activePollTimers.clear();
  },
}));

async function startTranscriptionAndPoll(
  recordingId: string,
  set: (partial: (state: RecordingStoreState) => Partial<RecordingStoreState>) => void,
): Promise<void> {
  try {
    const queued = await transcribeRecording(recordingId);
    set((s) => ({
      recordings: s.recordings.map((r) => (r.id === recordingId ? queued : r)),
    }));
  } catch {
    return;
  }

  let attempts = 0;
  const poll = (): void => {
    attempts += 1;
    if (attempts > CONFIG.recording.transcriptPollMaxAttempts) {
      return;
    }
    const timerId = globalThis.setTimeout(() => {
      activePollTimers.delete(timerId);
      void getRecording(recordingId)
        .then((latest) => {
          set((s) => ({
            recordings: s.recordings.map((r) => (r.id === recordingId ? latest : r)),
          }));
          if (latest.transcript_status === 'pending' || latest.transcript_status === 'none') {
            poll();
          }
        })
        .catch(() => {
          // Stop polling silently on network/404.
        });
    }, CONFIG.recording.transcriptPollMs);
    activePollTimers.add(timerId);
  };
  poll();
}

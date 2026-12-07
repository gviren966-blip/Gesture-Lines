import type { ReactElement } from 'react';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';
import { useSessionStore } from '@/ui/hooks/useSessionStore';
import { formatByteSize, formatDurationSeconds } from '@/ui/utils/format';

const PERCENT_MULT = 100;

/** Local preview card displayed after stopping a recording, with Download and Upload controls. */
export function RecordingPreviewCard(): ReactElement | null {
  const previewClip = useRecordingStore((s) => s.previewClip);
  const isUploading = useRecordingStore((s) => s.isUploading);
  const uploadProgress = useRecordingStore((s) => s.uploadProgress);
  const uploadPreviewClip = useRecordingStore((s) => s.uploadPreviewClip);
  const clearPreviewClip = useRecordingStore((s) => s.clearPreviewClip);
  const backendOffline = useSessionStore((s) => s.backendOffline);

  if (!previewClip) {
    return null;
  }

  const pct = uploadProgress !== null ? Math.round(uploadProgress * PERCENT_MULT) : 0;

  return (
    <section className="gl-preview-card" aria-label="Recorded clip preview">
      <video
        className="gl-preview-video"
        controls
        playsInline
        src={previewClip.url}
        aria-label="Local recording preview player"
      />

      <div className="gl-preview-meta">
        <div>
          <strong>Recorded Clip</strong>
          <div className="gl-muted">
            {formatDurationSeconds(previewClip.clip.durationSeconds)} ·{' '}
            {formatByteSize(previewClip.clip.blob.size)}
          </div>
        </div>

        <div className="gl-row-actions">
          <a
            className="gl-btn"
            href={previewClip.url}
            download={previewClip.filename}
            aria-label="Download recorded clip"
          >
            Download
          </a>
          <button
            type="button"
            className="gl-btn gl-btn-primary"
            disabled={isUploading || backendOffline}
            title={
              backendOffline
                ? 'Backend offline: download locally instead'
                : 'Upload clip to backend server'
            }
            onClick={() => {
              void uploadPreviewClip();
            }}
            aria-label="Upload recording to server"
          >
            {isUploading ? `Uploading ${String(pct)}%` : 'Upload to server'}
          </button>
          <button
            type="button"
            className="gl-btn gl-btn-ghost"
            disabled={isUploading}
            onClick={clearPreviewClip}
            aria-label="Discard local preview"
          >
            Discard
          </button>
        </div>

        {isUploading && (
          <div className="gl-progress-track" aria-label="Upload progress">
            <div className="gl-progress-fill" style={{ width: `${String(pct)}%` }} />
          </div>
        )}
      </div>
    </section>
  );
}

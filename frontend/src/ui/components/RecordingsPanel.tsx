import { useState, type ReactElement } from 'react';
import { getRecordingFileUrl } from '@/api/client';
import { formatByteSize, formatDurationSeconds } from '@/ui/utils/format';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';

/** Thumbnail-less list of persisted server recordings with playback, download, delete, and transcript toggle. */
export function RecordingsPanel(): ReactElement {
  const recordings = useRecordingStore((s) => s.recordings);
  const loadingRecordings = useRecordingStore((s) => s.loadingRecordings);
  const deleteRecording = useRecordingStore((s) => s.deleteRecording);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedTranscripts, setExpandedTranscripts] = useState<ReadonlySet<string>>(new Set());

  const toggleTranscript = (id: string): void => {
    setExpandedTranscripts((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <>
      {loadingRecordings && <p className="gl-muted">Loading recordings…</p>}
      {!loadingRecordings && recordings.length === 0 && (
        <p className="gl-muted">
          No uploaded recordings yet. Click Record below the stage, then Upload to save clips here.
        </p>
      )}

      <div className="gl-drawer-list">
        {recordings.map((rec) => {
          const isPlaying = playingId === rec.id;
          const isConfirming = confirmDeleteId === rec.id;
          const transcriptExpanded = expandedTranscripts.has(rec.id);
          const mediaUrl = getRecordingFileUrl(rec.id);

          return (
            <div key={rec.id} className="gl-session-card">
              <div className="gl-session-row">
                <div>
                  <strong>
                    {formatDurationSeconds(rec.duration_s)} · {formatByteSize(rec.size_bytes)}
                  </strong>
                  <div className="gl-muted">{new Date(rec.created_at).toLocaleString()}</div>
                </div>

                <button
                  type="button"
                  className={`gl-btn ${isPlaying ? 'gl-btn-active' : ''}`}
                  onClick={() => {
                    setPlayingId(isPlaying ? null : rec.id);
                  }}
                  aria-label={isPlaying ? 'Close recording player' : 'Play recording'}
                >
                  {isPlaying ? 'Close' : 'Play'}
                </button>
              </div>

              {isPlaying && (
                <video
                  className="gl-preview-video"
                  controls
                  autoPlay
                  playsInline
                  src={mediaUrl}
                  aria-label="Streamed recording playback"
                />
              )}

              <div className="gl-row-actions">
                <a
                  className="gl-btn gl-btn-ghost"
                  href={mediaUrl}
                  download={rec.filename}
                  aria-label={`Download ${rec.filename}`}
                >
                  Download
                </a>

                {rec.transcript_status === 'pending' && (
                  <span className="gl-muted">Transcribing…</span>
                )}
                {rec.transcript_status === 'failed' && (
                  <span className="gl-muted">Transcript failed</span>
                )}
                {rec.transcript_text !== null && (
                  <button
                    type="button"
                    className="gl-btn gl-btn-ghost"
                    onClick={() => {
                      toggleTranscript(rec.id);
                    }}
                    aria-expanded={transcriptExpanded}
                  >
                    {transcriptExpanded ? 'Hide transcript' : 'Transcript'}
                  </button>
                )}

                {isConfirming ? (
                  <div className="gl-row-actions">
                    <button
                      type="button"
                      className="gl-btn gl-btn-danger"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        if (isPlaying) {
                          setPlayingId(null);
                        }
                        void deleteRecording(rec.id);
                      }}
                      aria-label="Confirm delete recording"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      className="gl-btn gl-btn-ghost"
                      onClick={() => {
                        setConfirmDeleteId(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="gl-btn gl-btn-ghost"
                    onClick={() => {
                      setConfirmDeleteId(rec.id);
                    }}
                    aria-label="Delete recording"
                  >
                    Delete
                  </button>
                )}
              </div>

              {transcriptExpanded && rec.transcript_text !== null && (
                <p className="gl-transcript-box">{rec.transcript_text || '(empty transcript)'}</p>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

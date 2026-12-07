import { useState, type FormEvent, type ReactElement } from 'react';
import { RecordingsPanel } from '@/ui/components/RecordingsPanel';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';
import { useSessionStore } from '@/ui/hooks/useSessionStore';

/** Collapsible right drawer (or mobile bottom sheet) managing Sessions and Recordings tabs. */
export function SessionsPanel(): ReactElement {
  const [tab, setTab] = useState<'sessions' | 'recordings'>('sessions');
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sessions = useSessionStore((s) => s.sessions);
  const recordingCount = useRecordingStore((s) => s.recordings.length);
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const loadingSessions = useSessionStore((s) => s.loadingSessions);
  const backendOffline = useSessionStore((s) => s.backendOffline);
  const createSession = useSessionStore((s) => s.createSession);
  const openSession = useSessionStore((s) => s.openSession);
  const renameSession = useSessionStore((s) => s.renameSession);
  const deleteSession = useSessionStore((s) => s.deleteSession);

  const handleCreate = (event: FormEvent): void => {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setNewName('');
    void createSession(trimmed);
  };

  return (
    <aside className="gl-drawer" aria-label="Sessions and recordings drawer">
      <div className="gl-drawer-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'sessions'}
          className={`gl-btn ${tab === 'sessions' ? 'gl-btn-active' : ''}`}
          onClick={() => {
            setTab('sessions');
          }}
        >
          Sessions ({sessions.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'recordings'}
          className={`gl-btn ${tab === 'recordings' ? 'gl-btn-active' : ''}`}
          onClick={() => {
            setTab('recordings');
          }}
        >
          Recordings ({recordingCount})
        </button>
      </div>

      {tab === 'sessions' ? (
        <>
          <form className="gl-session-row" onSubmit={handleCreate}>
            <input
              type="text"
              className="gl-input"
              placeholder="New session name…"
              value={newName}
              aria-label="New session name"
              onChange={(e) => {
                setNewName(e.target.value);
              }}
            />
            <button
              type="submit"
              className="gl-btn gl-btn-primary"
              disabled={backendOffline}
              aria-label="Create session"
            >
              Create
            </button>
          </form>

          {backendOffline && (
            <p className="gl-muted">
              Offline: local drawing and recording download continue to work without the server.
            </p>
          )}
          {loadingSessions && <p className="gl-muted">Loading saved sessions…</p>}
          {!loadingSessions && !backendOffline && sessions.length === 0 && (
            <p className="gl-muted">
              No saved sessions yet. Draw lines and click Save session or create one above.
            </p>
          )}

          <div className="gl-drawer-list">
            {sessions.map((session) => {
              const isOpen = session.id === activeSessionId;
              const isRenaming = session.id === renamingId;
              const isConfirmingDelete = session.id === confirmDeleteId;
              return (
                <div key={session.id} className={`gl-session-card ${isOpen ? 'is-open' : ''}`}>
                  {isRenaming ? (
                    <div className="gl-session-row">
                      <input
                        type="text"
                        className="gl-input"
                        value={renameText}
                        aria-label="Rename session input"
                        onChange={(e) => {
                          setRenameText(e.target.value);
                        }}
                      />
                      <button
                        type="button"
                        className="gl-btn gl-btn-primary"
                        onClick={() => {
                          void renameSession(session.id, renameText);
                          setRenamingId(null);
                        }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="gl-btn gl-btn-ghost"
                        onClick={() => {
                          setRenamingId(null);
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="gl-session-row">
                      <div>
                        <strong>{session.name}</strong>
                        <div className="gl-muted">
                          {new Date(session.updated_at).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`gl-btn ${isOpen ? 'gl-btn-active' : ''}`}
                        onClick={() => {
                          void openSession(session.id);
                        }}
                        aria-label={`Open session ${session.name}`}
                      >
                        {isOpen ? 'Open' : 'Load'}
                      </button>
                    </div>
                  )}

                  <div className="gl-row-actions">
                    <button
                      type="button"
                      className="gl-btn gl-btn-ghost"
                      onClick={() => {
                        setRenamingId(session.id);
                        setRenameText(session.name);
                        setConfirmDeleteId(null);
                      }}
                      aria-label={`Rename ${session.name}`}
                    >
                      Rename
                    </button>

                    {isConfirmingDelete ? (
                      <div className="gl-row-actions">
                        <button
                          type="button"
                          className="gl-btn gl-btn-danger"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void deleteSession(session.id);
                          }}
                          aria-label={`Confirm delete ${session.name}`}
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
                          setConfirmDeleteId(session.id);
                        }}
                        aria-label={`Delete ${session.name}`}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <RecordingsPanel />
      )}
    </aside>
  );
}

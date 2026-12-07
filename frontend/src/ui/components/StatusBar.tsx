import type { ReactElement } from 'react';
import { useSessionStore, type SaveStatus } from '@/ui/hooks/useSessionStore';
import { useTrackingStore, type TrackingStatus } from '@/ui/hooks/useTrackingStore';

/** Props for the Stage 7 top header bar. */
export interface StatusBarProps {
  readonly drawerOpen: boolean;
  readonly onToggleDrawer: () => void;
}

function statusLabel(status: TrackingStatus): string {
  switch (status) {
    case 'loading':
      return 'Loading model…';
    case 'tracking':
      return 'Tracking';
    case 'no_hand':
      return 'No hand';
    case 'error':
      return 'Attention';
    case 'idle':
      return 'Ready';
  }
}

function saveLabel(status: SaveStatus): string {
  switch (status) {
    case 'saving':
      return 'Saving…';
    case 'saved':
      return 'Saved';
    case 'error':
      return 'Save failed';
    case 'idle':
      return 'Unsaved';
  }
}

/** Top header showing title, tracking status chip, session save state, privacy flags, and drawer toggle. */
export function StatusBar({ drawerOpen, onToggleDrawer }: StatusBarProps): ReactElement {
  const inputKind = useTrackingStore((s) => s.inputKind);
  const trackingStatus = useTrackingStore((s) => s.trackingStatus);
  const cameraOn = useTrackingStore((s) => s.cameraOn);
  const micOn = useTrackingStore((s) => s.micOn);
  const fps = useTrackingStore((s) => s.fps);
  const renderMs = useTrackingStore((s) => s.renderMs);

  const sessions = useSessionStore((s) => s.sessions);
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const saveStatus = useSessionStore((s) => s.saveStatus);
  const backendOffline = useSessionStore((s) => s.backendOffline);
  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <header className="gl-header">
      <div className="gl-brand">
        <h1 className="gl-title">Gesture Lines</h1>
        <span className={`gl-status-chip gl-status-${trackingStatus}`} role="status">
          {statusLabel(trackingStatus)}
        </span>
        {backendOffline && (
          <span className="gl-status-chip gl-status-offline" role="status">
            Offline: saving disabled
          </span>
        )}
        {activeSession && (
          <span className="gl-status-chip" aria-live="polite">
            {activeSession.name} · {saveLabel(saveStatus)}
          </span>
        )}
        {import.meta.env.DEV && (
          <span className="gl-fps-badge" aria-label="Tracking and render timing">
            {inputKind !== null ? `${String(fps)} fps · ` : ''}
            {renderMs.toFixed(1)} ms
          </span>
        )}
      </div>

      <div className="gl-header-right">
        <span className="gl-privacy-indicator" aria-live="polite">
          <span className={`gl-dot ${cameraOn ? 'is-on' : ''}`} />
          {cameraOn ? 'Camera ON' : 'Camera OFF'}
          {' · '}
          <span className={`gl-dot ${micOn ? 'is-on' : ''}`} />
          {micOn ? 'Mic ON' : 'Mic OFF'}
        </span>

        <button
          type="button"
          className={`gl-btn ${drawerOpen ? 'gl-btn-active' : ''}`}
          onClick={onToggleDrawer}
          aria-expanded={drawerOpen}
          aria-label="Toggle sessions and recordings drawer"
          title="Open or collapse Sessions & Recordings drawer"
        >
          Sessions
        </button>
      </div>
    </header>
  );
}

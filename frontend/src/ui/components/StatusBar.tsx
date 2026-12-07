import { useRef, type ChangeEvent, type ReactElement } from 'react';
import { useTrackingStore, type TrackingStatus } from '@/ui/hooks/useTrackingStore';

/** Props for the Stage 3/4 top control and status bar. */
export interface StatusBarProps {
  readonly onStartCamera: () => void;
  readonly onSelectFile: (file: File) => void;
  readonly onStop: () => void;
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
      return 'Error';
    case 'idle':
      return 'Ready';
  }
}

/** Top toolbar with Start camera, Use a video file, status chip, privacy indicator, and dev FPS. */
export function StatusBar({ onStartCamera, onSelectFile, onStop }: StatusBarProps): ReactElement {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputKind = useTrackingStore((s) => s.inputKind);
  const trackingStatus = useTrackingStore((s) => s.trackingStatus);
  const cameraOn = useTrackingStore((s) => s.cameraOn);
  const micOn = useTrackingStore((s) => s.micOn);
  const fps = useTrackingStore((s) => s.fps);
  const renderMs = useTrackingStore((s) => s.renderMs);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <header className="gl-toolbar">
      <div className="gl-brand">
        <span className="gl-title">Gesture Lines</span>
        <span className={`gl-status-chip gl-status-${trackingStatus}`} role="status">
          {statusLabel(trackingStatus)}
        </span>
        {import.meta.env.DEV && (
          <span className="gl-fps-badge" aria-label="Tracking and render timing">
            {inputKind !== null ? `${String(fps)} fps · ` : ''}
            {renderMs.toFixed(1)} ms
          </span>
        )}
      </div>

      <div className="gl-controls">
        <span className="gl-privacy-indicator" aria-live="polite">
          <span className={`gl-dot ${cameraOn ? 'is-on' : ''}`} />
          {cameraOn ? 'Camera ON' : 'Camera OFF'}
          {' · '}
          <span className={`gl-dot ${micOn ? 'is-on' : ''}`} />
          {micOn ? 'Mic ON' : 'Mic OFF'}
        </span>

        <button
          type="button"
          className="gl-btn gl-btn-primary"
          onClick={onStartCamera}
          disabled={trackingStatus === 'loading'}
        >
          Start camera
        </button>

        <button
          type="button"
          className="gl-btn"
          onClick={() => fileInputRef.current?.click()}
          disabled={trackingStatus === 'loading'}
        >
          Use a video file
        </button>

        {inputKind !== null && (
          <button type="button" className="gl-btn gl-btn-ghost" onClick={onStop}>
            Stop
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          className="gl-sr-only"
          onChange={handleFileChange}
        />
      </div>
    </header>
  );
}

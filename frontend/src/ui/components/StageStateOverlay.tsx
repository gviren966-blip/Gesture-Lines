import type { ReactElement } from 'react';
import { InputErrorCode } from '@/input/inputSource';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

/** Props for the designed empty, loading, permission-denied, and error stage overlays. */
export interface StageStateOverlayProps {
  readonly onStartCamera: () => void;
  readonly onPickFile: () => void;
}

/** Designed stage overlay for empty, model-loading, permission-denied, and error states. */
export function StageStateOverlay({
  onStartCamera,
  onPickFile,
}: StageStateOverlayProps): ReactElement | null {
  const inputKind = useTrackingStore((s) => s.inputKind);
  const trackingStatus = useTrackingStore((s) => s.trackingStatus);
  const errorMessage = useTrackingStore((s) => s.errorMessage);
  const errorCode = useTrackingStore((s) => s.errorCode);
  const clearError = useTrackingStore((s) => s.clearError);

  if (trackingStatus === 'loading') {
    return (
      <div className="gl-stage-overlay" role="status" aria-live="polite">
        <div className="gl-state-card">
          <h2>Loading hand tracking…</h2>
          <p>Preparing MediaPipe HandLandmarker locally in your browser.</p>
        </div>
      </div>
    );
  }

  if (errorMessage) {
    const isPermission = errorCode === InputErrorCode.PermissionDenied;
    return (
      <div className="gl-stage-overlay" role="alert">
        <div className="gl-state-card">
          <h2>{isPermission ? 'Camera permission needed' : 'Input paused'}</h2>
          <p>{errorMessage}</p>
          <div className="gl-state-actions">
            <button type="button" className="gl-btn gl-btn-primary" onClick={onStartCamera}>
              Try camera again
            </button>
            <button type="button" className="gl-btn" onClick={onPickFile}>
              Use a video file
            </button>
            <button type="button" className="gl-btn gl-btn-ghost" onClick={clearError}>
              Dismiss
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (inputKind === null) {
    return (
      <div className="gl-stage-overlay">
        <div className="gl-state-card">
          <h2>Ready to draw in mid-air</h2>
          <p>
            Start your webcam or drop in a video clip. Video frames stay in your browser unless you
            record and upload.
          </p>
          <div className="gl-state-actions">
            <button type="button" className="gl-btn gl-btn-primary" onClick={onStartCamera}>
              Start camera
            </button>
            <button type="button" className="gl-btn" onClick={onPickFile}>
              Use video file
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

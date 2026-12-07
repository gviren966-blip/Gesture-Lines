import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { CONFIG } from '@/core/config';
import { isStageRecordingSupported } from '@/recording/recorder';
import { formatDurationSeconds } from '@/ui/utils/format';
import { SettingsPopover } from '@/ui/components/SettingsPopover';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useRecordingStore } from '@/ui/hooks/useRecordingStore';
import { useSessionStore } from '@/ui/hooks/useSessionStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

/** Props for the slim floating control bar below the video stage. */
export interface ControlBarProps {
  readonly onStartCamera: () => void;
  readonly onStopSource: () => void;
  readonly onSelectFile: (file: File) => void;
  readonly onToggleMicReactive: (next: boolean) => void;
  readonly onToggleSfx: (next: boolean) => void;
  readonly onUndo: () => void;
  readonly onClear: () => void;
  readonly onToggleRecord: () => void;
  readonly onSaveSession: () => void;
  readonly onSoundCheck?: () => void;
}

const PERCENT_SCALE = 100;

/** Slim floating bar with camera, file, mic, sound, undo, clear, record, save, and settings. */
export function ControlBar({
  onStartCamera,
  onStopSource,
  onSelectFile,
  onToggleMicReactive,
  onToggleSfx,
  onUndo,
  onClear,
  onToggleRecord,
  onSaveSession,
  onSoundCheck,
}: ControlBarProps): ReactElement {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const inputKind = useTrackingStore((s) => s.inputKind);
  const trackingStatus = useTrackingStore((s) => s.trackingStatus);
  const sfxEnabled = useAudioStore((s) => s.sfxEnabled);
  const micReactiveEnabled = useAudioStore((s) => s.micReactiveEnabled);
  const fileAudioMuted = useAudioStore((s) => s.fileAudioMuted);
  const micLevel = useAudioStore((s) => s.micLevel);
  const saveStatus = useSessionStore((s) => s.saveStatus);
  const backendOffline = useSessionStore((s) => s.backendOffline);
  const isRecording = useRecordingStore((s) => s.isRecording);
  const recordingElapsedMs = useRecordingStore((s) => s.recordingElapsedMs);
  const recordingSupported = isStageRecordingSupported();

  const isLoading = trackingStatus === 'loading';
  const cameraRunning = inputKind === 'camera';

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <nav className="gl-control-bar" aria-label="Stage controls">
      <button
        type="button"
        className={`gl-btn ${cameraRunning ? 'gl-btn-danger' : 'gl-btn-primary'}`}
        onClick={cameraRunning ? onStopSource : onStartCamera}
        disabled={isLoading}
        aria-label={cameraRunning ? 'Stop camera' : 'Start camera'}
        title={cameraRunning ? 'Stop camera feed' : 'Start webcam hand tracking'}
      >
        {cameraRunning ? 'Stop camera' : 'Start camera'}
      </button>

      <button
        type="button"
        className="gl-btn"
        onClick={() => {
          fileInputRef.current?.click();
        }}
        disabled={isLoading}
        aria-label="Use video file"
        title="Load a local video file for tracking"
      >
        Use video file
      </button>

      {inputKind === 'file' && (
        <button
          type="button"
          className="gl-btn"
          onClick={onStopSource}
          aria-label="Stop video file"
          title="Stop video file playback"
        >
          Stop
        </button>
      )}

      <button
        type="button"
        className={`gl-btn ${micReactiveEnabled ? 'gl-btn-active' : ''}`}
        onClick={() => {
          onToggleMicReactive(!micReactiveEnabled);
        }}
        aria-label="Toggle microphone reactive mode"
        title="Toggle mic/audio reactive arcs and sparks"
      >
        {micReactiveEnabled ? 'Mic On' : 'Mic Off'}
      </button>

      {micReactiveEnabled && (
        <div className="gl-meter-wrap" aria-label="Audio input level">
          <div
            className="gl-meter-fill"
            style={{ width: `${String(Math.round(micLevel * PERCENT_SCALE))}%` }}
          />
        </div>
      )}

      {inputKind === 'file' && micReactiveEnabled && (
        <button
          type="button"
          className={`gl-btn ${fileAudioMuted ? 'gl-btn-active' : ''}`}
          onClick={() => {
            useAudioStore.getState().setFileAudioMuted(!fileAudioMuted);
          }}
          aria-label="Toggle video speaker mute"
          title="Mute video speakers while keeping audio-reactive analysis"
        >
          {fileAudioMuted ? 'Unmute' : 'Mute'}
        </button>
      )}

      <button
        type="button"
        className={`gl-btn ${sfxEnabled ? 'gl-btn-active' : ''}`}
        onClick={() => {
          onToggleSfx(!sfxEnabled);
        }}
        aria-label="Toggle sound effects"
        title="Toggle synthesized sound effects"
      >
        {sfxEnabled ? 'Sound On' : 'Sound Off'}
      </button>

      <button
        type="button"
        className="gl-btn"
        onClick={onUndo}
        aria-label="Undo last line"
        title="Undo last committed line (Z)"
      >
        Undo
      </button>

      <button
        type="button"
        className="gl-btn"
        onClick={onClear}
        aria-label="Clear all lines"
        title="Clear all committed lines (C)"
      >
        Clear
      </button>

      {recordingSupported ? (
        <button
          type="button"
          className={`gl-btn ${isRecording ? 'gl-btn-danger' : ''}`}
          onClick={onToggleRecord}
          aria-label={isRecording ? 'Stop recording' : 'Record clip'}
          title={isRecording ? 'Stop recording' : 'Record stage video and mixed audio'}
        >
          {isRecording && <span className="gl-rec-dot" />}
          {isRecording
            ? `Stop ${formatDurationSeconds(recordingElapsedMs / CONFIG.smoothing.msPerSecond)}`
            : 'Record'}
        </button>
      ) : (
        <span
          className="gl-status-chip"
          role="note"
          title="Recording is unavailable because this browser lacks MediaRecorder or canvas.captureStream support."
        >
          Recording unsupported
        </span>
      )}

      <button
        type="button"
        className="gl-btn"
        onClick={onSaveSession}
        disabled={saveStatus === 'saving' || backendOffline}
        aria-label="Save session"
        title={
          backendOffline
            ? 'Backend offline: saving is disabled while local drawing continues (Ctrl+S)'
            : 'Save committed lines to backend session (Ctrl+S)'
        }
      >
        {saveStatus === 'saving' ? 'Saving…' : 'Save session'}
      </button>

      <button
        type="button"
        className={`gl-btn ${settingsOpen ? 'gl-btn-active' : ''}`}
        onClick={() => {
          setSettingsOpen((prev) => !prev);
        }}
        aria-expanded={settingsOpen}
        aria-label="Open settings"
        title="Adjust line cap, sound levels, pluck, and skeleton visibility"
      >
        Settings
      </button>

      <SettingsPopover
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
        }}
        onToggleMicReactive={onToggleMicReactive}
        onSoundCheck={onSoundCheck}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*"
        className="gl-sr-only"
        onChange={handleFileChange}
      />
    </nav>
  );
}

import type { ReactElement } from 'react';
import { isSpeechRecognitionSupported } from '@/input/speechCommands';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useTrackingStore } from '@/ui/hooks/useTrackingStore';

/** Props for the Stage 6 audio controls bar and feedback guard tip. */
export interface AudioControlsProps {
  readonly onToggleSfx: (next: boolean) => void;
  readonly onToggleMicReactive: (next: boolean) => void;
  readonly onToggleFileMute: (next: boolean) => void;
  readonly onToggleVoiceCommands: (next: boolean) => void;
}

const PERCENT_SCALE = 100;

/** Compact toolbar strip for SFX, mic-reactive visuals + meter, file mute, and voice commands. */
export function AudioControls({
  onToggleSfx,
  onToggleMicReactive,
  onToggleFileMute,
  onToggleVoiceCommands,
}: AudioControlsProps): ReactElement {
  const inputKind = useTrackingStore((s) => s.inputKind);
  const micOn = useTrackingStore((s) => s.micOn);

  const sfxEnabled = useAudioStore((s) => s.sfxEnabled);
  const micReactiveEnabled = useAudioStore((s) => s.micReactiveEnabled);
  const voiceCommandsEnabled = useAudioStore((s) => s.voiceCommandsEnabled);
  const fileAudioMuted = useAudioStore((s) => s.fileAudioMuted);
  const micLevel = useAudioStore((s) => s.micLevel);
  const headphoneTipDismissed = useAudioStore((s) => s.headphoneTipDismissed);
  const dismissHeadphoneTip = useAudioStore((s) => s.dismissHeadphoneTip);

  const speechSupported = isSpeechRecognitionSupported();
  const showFeedbackGuard = micOn && sfxEnabled && !headphoneTipDismissed;

  return (
    <>
      <div className="gl-audio-bar">
        <button
          type="button"
          className={`gl-btn gl-btn-sm ${sfxEnabled ? 'is-active' : ''}`}
          onClick={() => {
            onToggleSfx(!sfxEnabled);
          }}
        >
          {sfxEnabled ? 'SFX On' : 'SFX Off'}
        </button>

        <button
          type="button"
          className={`gl-btn gl-btn-sm ${micReactiveEnabled ? 'is-active' : ''}`}
          onClick={() => {
            onToggleMicReactive(!micReactiveEnabled);
          }}
        >
          {micReactiveEnabled ? 'Audio Reactive On' : 'Audio Reactive Off'}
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
            className={`gl-btn gl-btn-sm ${fileAudioMuted ? 'is-active' : ''}`}
            onClick={() => {
              onToggleFileMute(!fileAudioMuted);
            }}
          >
            {fileAudioMuted ? 'Unmute Video' : 'Mute Video'}
          </button>
        )}

        {speechSupported && (
          <button
            type="button"
            className={`gl-btn gl-btn-sm ${voiceCommandsEnabled ? 'is-active' : ''}`}
            onClick={() => {
              onToggleVoiceCommands(!voiceCommandsEnabled);
            }}
          >
            {voiceCommandsEnabled ? 'Voice Cmds On' : 'Voice Cmds Off'}
          </button>
        )}
      </div>

      {showFeedbackGuard && (
        <div className="gl-tip-banner" role="note">
          <span>
            Tip: Use headphones when microphone reactive mode and SFX speakers are both active to
            avoid feedback.
          </span>
          <button type="button" className="gl-btn gl-btn-ghost" onClick={dismissHeadphoneTip}>
            Got it
          </button>
        </div>
      )}
    </>
  );
}

import { useEffect, useRef, type ReactElement } from 'react';
import { CONFIG } from '@/core/config';
import { isSpeechRecognitionSupported } from '@/input/speechCommands';
import { useAudioStore } from '@/ui/hooks/useAudioStore';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';

/** Props for the live audio, tracking, and scene settings popover. */
export interface SettingsPopoverProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onToggleMicReactive: (next: boolean) => void;
  readonly onSoundCheck?: () => void;
}

const PERCENT_MULT = 100;

/** Compact popover exposing live scene, skeleton, pluck, and audio synthesis tunables. */
export function SettingsPopover({
  open,
  onClose,
  onToggleMicReactive,
  onSoundCheck,
}: SettingsPopoverProps): ReactElement | null {
  const ref = useRef<HTMLDivElement | null>(null);
  const lineCountCap = useSettingsStore((s) => s.lineCountCap);
  const masterVolume = useSettingsStore((s) => s.masterVolume);
  const reverbMix = useSettingsStore((s) => s.reverbMix);
  const droneGain = useSettingsStore((s) => s.droneGain);
  const strumStaggerMs = useSettingsStore((s) => s.strumStaggerMs);
  const pluckEnabled = useSettingsStore((s) => s.pluckEnabled);
  const showSkeleton = useSettingsStore((s) => s.showSkeleton);

  const setLineCountCap = useSettingsStore((s) => s.setLineCountCap);
  const setMasterVolume = useSettingsStore((s) => s.setMasterVolume);
  const setReverbMix = useSettingsStore((s) => s.setReverbMix);
  const setDroneGain = useSettingsStore((s) => s.setDroneGain);
  const setStrumStaggerMs = useSettingsStore((s) => s.setStrumStaggerMs);
  const setPluckEnabled = useSettingsStore((s) => s.setPluckEnabled);
  const setShowSkeleton = useSettingsStore((s) => s.setShowSkeleton);

  const micReactiveEnabled = useAudioStore((s) => s.micReactiveEnabled);
  const voiceCommandsEnabled = useAudioStore((s) => s.voiceCommandsEnabled);
  const setVoiceCommandsEnabled = useAudioStore((s) => s.setVoiceCommandsEnabled);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    const onPointerDown = (ev: PointerEvent): void => {
      if (ref.current && ev.target instanceof Node && !ref.current.contains(ev.target)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div ref={ref} className="gl-popover" role="dialog" aria-label="Scene and audio settings">
      <label className="gl-setting-row">
        <span>Line cap ({lineCountCap})</span>
        <input
          type="range"
          min={1}
          max={CONFIG.lines.maxLines}
          step={1}
          value={lineCountCap}
          aria-label="Line count cap"
          onChange={(e) => {
            setLineCountCap(Number(e.target.value));
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Volume ({Math.round(masterVolume * PERCENT_MULT)}%)</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={masterVolume}
          aria-label="Master sound volume"
          onChange={(e) => {
            setMasterVolume(Number(e.target.value));
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Reverb ({Math.round(reverbMix * PERCENT_MULT)}%)</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={reverbMix}
          aria-label="Reverb mix"
          onChange={(e) => {
            setReverbMix(Number(e.target.value));
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Drone ({Math.round(droneGain * PERCENT_MULT)}%)</span>
        <input
          type="range"
          min={0}
          max={CONFIG.ui.maxDroneGain}
          step={0.01}
          value={droneGain}
          aria-label="Drone level"
          onChange={(e) => {
            setDroneGain(Number(e.target.value));
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Strum ({strumStaggerMs} ms)</span>
        <input
          type="range"
          min={0}
          max={CONFIG.ui.maxStrumStaggerMs}
          step={2}
          value={strumStaggerMs}
          aria-label="Strum stagger milliseconds"
          onChange={(e) => {
            setStrumStaggerMs(Number(e.target.value));
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Show skeleton</span>
        <input
          type="checkbox"
          checked={showSkeleton}
          aria-label="Show hand skeleton"
          onChange={(e) => {
            setShowSkeleton(e.target.checked);
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Pluck lines</span>
        <input
          type="checkbox"
          checked={pluckEnabled}
          aria-label="Enable fingertip plucking"
          onChange={(e) => {
            setPluckEnabled(e.target.checked);
          }}
        />
      </label>

      <label className="gl-setting-row">
        <span>Mic-reactive arcs</span>
        <input
          type="checkbox"
          checked={micReactiveEnabled}
          aria-label="Enable mic-reactive visuals"
          onChange={(e) => {
            onToggleMicReactive(e.target.checked);
          }}
        />
      </label>

      {isSpeechRecognitionSupported() && (
        <label className="gl-setting-row">
          <span>Voice commands</span>
          <input
            type="checkbox"
            checked={voiceCommandsEnabled}
            aria-label="Enable local voice commands"
            onChange={(e) => {
              setVoiceCommandsEnabled(e.target.checked);
            }}
          />
        </label>
      )}

      {import.meta.env.DEV && onSoundCheck && (
        <div className="gl-setting-row">
          <span>Guitar audition (dev)</span>
          <button
            type="button"
            className="gl-btn"
            onClick={onSoundCheck}
            aria-label="Run sound check"
            title="Play open strings E2–E4, a strum, and a chord"
          >
            Sound check
          </button>
        </div>
      )}
    </div>
  );
}

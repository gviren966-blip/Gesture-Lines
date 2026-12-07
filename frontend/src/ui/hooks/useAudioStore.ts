import { create } from 'zustand';
import { CONFIG } from '@/core/config';

/** Zustand store managing Stage 6 audio feature toggles, meter level, and feedback guard. */
export interface AudioStoreState {
  readonly sfxEnabled: boolean;
  readonly micReactiveEnabled: boolean;
  readonly voiceCommandsEnabled: boolean;
  readonly fileAudioMuted: boolean;
  readonly micLevel: number;
  readonly audioReady: boolean;
  readonly headphoneTipDismissed: boolean;
  setSfxEnabled: (enabled: boolean) => void;
  setMicReactiveEnabled: (enabled: boolean) => void;
  setVoiceCommandsEnabled: (enabled: boolean) => void;
  setFileAudioMuted: (muted: boolean) => void;
  setMicLevel: (level: number) => void;
  setAudioReady: (ready: boolean) => void;
  dismissHeadphoneTip: () => void;
}

/** Shared Zustand store for independent audio toggles and smoothed mic meter state. */
export const useAudioStore = create<AudioStoreState>((set) => ({
  sfxEnabled: CONFIG.audio.enableSfx,
  micReactiveEnabled: CONFIG.audio.enableMicReactive,
  voiceCommandsEnabled: CONFIG.audio.enableVoiceCommands,
  fileAudioMuted: false,
  micLevel: 0,
  audioReady: false,
  headphoneTipDismissed: false,
  setSfxEnabled: (enabled) => {
    set({ sfxEnabled: enabled });
  },
  setMicReactiveEnabled: (enabled) => {
    set({ micReactiveEnabled: enabled });
  },
  setVoiceCommandsEnabled: (enabled) => {
    set({ voiceCommandsEnabled: enabled });
  },
  setFileAudioMuted: (muted) => {
    set({ fileAudioMuted: muted });
  },
  setMicLevel: (level) => {
    set({ micLevel: level });
  },
  setAudioReady: (ready) => {
    set({ audioReady: ready });
  },
  dismissHeadphoneTip: () => {
    set({ headphoneTipDismissed: true });
  },
}));

import { create } from 'zustand';
import { CONFIG } from '@/core/config';

function readOnboardingDismissed(): boolean {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return false;
  }
  try {
    return window.localStorage.getItem(CONFIG.persistence.onboardingStorageKey) === '1';
  } catch {
    return false;
  }
}

function writeOnboardingDismissed(dismissed: boolean): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(CONFIG.persistence.onboardingStorageKey, dismissed ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode failures cleanly.
  }
}

/** Zustand store holding live-tuned scene, visual, audio, and onboarding settings. */
export interface SettingsStoreState {
  readonly lineCountCap: number;
  readonly masterVolume: number;
  readonly reverbMix: number;
  readonly droneGain: number;
  readonly strumStaggerMs: number;
  readonly pluckEnabled: boolean;
  readonly showSkeleton: boolean;
  readonly onboardingDismissed: boolean;
  setLineCountCap: (cap: number) => void;
  setMasterVolume: (volume: number) => void;
  setReverbMix: (mix: number) => void;
  setDroneGain: (gain: number) => void;
  setStrumStaggerMs: (ms: number) => void;
  setPluckEnabled: (enabled: boolean) => void;
  setShowSkeleton: (show: boolean) => void;
  dismissOnboarding: () => void;
}

/** Shared Zustand store for user-adjustable settings and onboarding dismissal. */
export const useSettingsStore = create<SettingsStoreState>((set) => ({
  lineCountCap: CONFIG.lines.maxLines,
  masterVolume: CONFIG.audio.masterGain,
  reverbMix: CONFIG.audio.reverbMix,
  droneGain: CONFIG.audio.droneGain,
  strumStaggerMs: CONFIG.audio.strumStaggerMs,
  pluckEnabled: CONFIG.pluck.pluckEnabled,
  showSkeleton: CONFIG.ui.showSkeletonDefault,
  onboardingDismissed: readOnboardingDismissed(),

  setLineCountCap: (cap) => {
    const clamped = Math.max(1, Math.min(CONFIG.lines.maxLines, Math.round(cap)));
    set({ lineCountCap: clamped });
  },
  setMasterVolume: (volume) => {
    set({ masterVolume: Math.max(0, Math.min(1, volume)) });
  },
  setReverbMix: (mix) => {
    set({ reverbMix: Math.max(0, Math.min(1, mix)) });
  },
  setDroneGain: (gain) => {
    set({ droneGain: Math.max(0, Math.min(CONFIG.ui.maxDroneGain, gain)) });
  },
  setStrumStaggerMs: (ms) => {
    set({ strumStaggerMs: Math.max(0, Math.min(CONFIG.ui.maxStrumStaggerMs, Math.round(ms))) });
  },
  setPluckEnabled: (enabled) => {
    set({ pluckEnabled: enabled });
  },
  setShowSkeleton: (show) => {
    set({ showSkeleton: show });
  },
  dismissOnboarding: () => {
    writeOnboardingDismissed(true);
    set({ onboardingDismissed: true });
  },
}));

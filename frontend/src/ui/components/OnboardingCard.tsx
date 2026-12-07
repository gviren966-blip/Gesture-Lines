import { useEffect, useState, type ReactElement } from 'react';
import { CONFIG } from '@/core/config';
import { useSettingsStore } from '@/ui/hooks/useSettingsStore';

const ONBOARDING_STEPS = [
  'Pinch with both hands',
  'pull apart',
  'release to place a line',
] as const;

/** First-run looping 3-step hint card with remembered localStorage dismissal. */
export function OnboardingCard(): ReactElement | null {
  const dismissed = useSettingsStore((s) => s.onboardingDismissed);
  const dismissOnboarding = useSettingsStore((s) => s.dismissOnboarding);
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    if (dismissed) {
      return;
    }
    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % ONBOARDING_STEPS.length);
    }, CONFIG.ui.onboardingStepMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [dismissed]);

  if (dismissed) {
    return null;
  }

  return (
    <aside className="gl-onboarding" aria-label="Getting started gesture hint">
      <div className="gl-onboarding-steps">
        {ONBOARDING_STEPS.map((label, idx) => (
          <span key={label}>
            <span className={`gl-onboarding-step ${idx === stepIdx ? 'is-current' : ''}`}>
              {label}
            </span>
            {idx < ONBOARDING_STEPS.length - 1 ? ' → ' : ''}
          </span>
        ))}
      </div>
      <button
        type="button"
        className="gl-btn gl-btn-ghost"
        onClick={dismissOnboarding}
        aria-label="Dismiss gesture hint"
      >
        Dismiss
      </button>
    </aside>
  );
}

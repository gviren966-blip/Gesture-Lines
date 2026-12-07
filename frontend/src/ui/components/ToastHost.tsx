import { useEffect, type ReactElement } from 'react';
import { CONFIG } from '@/core/config';
import { useSessionStore } from '@/ui/hooks/useSessionStore';

/** Non-blocking toast notification stack with automatic and manual dismissal. */
export function ToastHost(): ReactElement | null {
  const toasts = useSessionStore((s) => s.toasts);
  const dismissToast = useSessionStore((s) => s.dismissToast);

  useEffect(() => {
    if (toasts.length === 0) {
      return;
    }
    const timers = toasts.map((toast) =>
      window.setTimeout(() => {
        dismissToast(toast.id);
      }, CONFIG.persistence.toastDurationMs),
    );
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
    };
  }, [dismissToast, toasts]);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="gl-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`gl-toast ${toast.kind === 'error' ? 'is-error' : ''}`}>
          <span>{toast.text}</span>
          <button
            type="button"
            className="gl-btn gl-btn-ghost"
            onClick={() => {
              dismissToast(toast.id);
            }}
            aria-label="Dismiss notification"
          >
            Close
          </button>
        </div>
      ))}
    </div>
  );
}

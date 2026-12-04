import { useEffect, useRef } from 'react';

const DEFAULT_INTERVAL_MS = 25000;
const FOCUS_DEBOUNCE_MS = 5000;
const MAX_JITTER_MS = 6000;

/**
 * Periodically triggers a silent data refresh (with randomized jitter to prevent
 * synchronized spikes across concurrent clients) and refreshes when the tab becomes visible.
 */
export function useAutoRefresh(refreshFn, enabled = true, intervalMs = DEFAULT_INTERVAL_MS) {
  const lastRunRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!enabled || typeof refreshFn !== 'function') {
      return undefined;
    }

    const triggerSilent = async (forceInterval = false) => {
      if (document.visibilityState !== 'visible' || inFlightRef.current) {
        return;
      }
      const now = Date.now();
      if (!forceInterval && now - lastRunRef.current < FOCUS_DEBOUNCE_MS) {
        return;
      }

      inFlightRef.current = true;
      lastRunRef.current = now;
      try {
        await refreshFn({ silent: true, force: false });
      } finally {
        inFlightRef.current = false;
      }
    };

    const jitterMs = Math.floor(Math.random() * MAX_JITTER_MS);
    const onInterval = () => triggerSilent(true);
    const onFocusOrVisible = () => triggerSilent(false);

    const intervalId = setInterval(onInterval, intervalMs + jitterMs);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [refreshFn, enabled, intervalMs]);
}

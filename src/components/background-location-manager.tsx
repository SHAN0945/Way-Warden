/**
 * Keeps the background location task in step with app state: on while an SOS
 * live link is active (if "Always" location was already granted), or while
 * background incident alerts are on. Renders nothing.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { syncBackgroundLocation, type BackgroundMode } from '@/lib/background-location';
import { useIncidentsStore } from '@/stores/incidents-store';
import { useSosStore } from '@/stores/sos-store';

export function BackgroundLocationManager() {
  const sosHydrated = useSosStore((s) => s.hydrated);
  const incidentsHydrated = useIncidentsStore((s) => s.hydrated);
  const hydrated = sosHydrated && incidentsHydrated;
  const sosLive = useSosStore((s) => s.server != null);
  const alerts = useIncidentsStore((s) => s.alertsEnabled && s.backgroundAlerts);
  const nonce = useIncidentsStore((s) => s.watchNonce);

  const mode: BackgroundMode | null = !hydrated ? null : sosLive ? 'sos' : alerts ? 'alerts' : null;

  useEffect(() => {
    // Before hydration we don't know what's wanted; leave any running task alone.
    if (!hydrated) return;
    let cancelled = false;
    const sync = async () => {
      const issue = await syncBackgroundLocation(mode);
      if (cancelled) return;
      // Only background alerts surface an issue; for SOS the foreground tracker
      // and manual updates still work, and we never nag mid-emergency.
      useIncidentsStore.getState().setBackgroundIssue(alerts ? issue : null);
    };
    sync();
    // Permissions can change in Settings while we're away; re-check on return.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [hydrated, mode, alerts, nonce]);

  return null;
}

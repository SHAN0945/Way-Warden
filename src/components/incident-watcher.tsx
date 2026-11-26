/**
 * While nearby alerts are on, follows your location and keeps the incident list
 * fresh. Renders nothing. Foreground only, like LiveTracker.
 */
import * as Location from 'expo-location';
import { useEffect } from 'react';

import { MIN_FETCH_GAP_MS, useIncidentsStore } from '@/stores/incidents-store';

export function IncidentWatcher() {
  const enabled = useIncidentsStore((s) => s.alertsEnabled && s.hydrated);
  const nonce = useIncidentsStore((s) => s.watchNonce);

  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let stopped = false;
    // Standing still produces no new fixes, but reports nearby can still change.
    // Check often; refreshIfDue decides whether a fetch is actually due, so a
    // refresh lands within REFRESH_MS + MIN_FETCH_GAP_MS rather than up to 2×REFRESH_MS.
    const tick = setInterval(() => useIncidentsStore.getState().refreshIfDue(), MIN_FETCH_GAP_MS);
    const { setLocationIssue } = useIncidentsStore.getState();

    (async () => {
      try {
        // The Alerts tab asks for permission when you turn alerts on; never prompt here.
        const perm = await Location.getForegroundPermissionsAsync();
        if (stopped) return;
        if (perm.status !== 'granted') return setLocationIssue('denied');
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 15_000, distanceInterval: 40 },
          (pos) => {
            useIncidentsStore.getState().onFix({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              heading: pos.coords.heading,
              speed: pos.coords.speed,
            });
          },
        );
        if (stopped) sub.remove();
      } catch {
        if (!stopped) setLocationIssue('unavailable');
      }
    })();

    return () => {
      stopped = true;
      clearInterval(tick);
      sub?.remove();
    };
  }, [enabled, nonce]);

  return null;
}

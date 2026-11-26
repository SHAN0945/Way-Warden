/**
 * While an SOS with a live link is active, streams location to the server so the
 * link stays current. Renders nothing.
 *
 * Foreground only: background tracking needs expo-task-manager plus "always"
 * location permission and a development build — not done yet.
 */
import * as Location from 'expo-location';
import { useEffect } from 'react';

import { postLocation } from '@/lib/sos-api';
import { getBattery } from '@/lib/sos-device';
import { useSosStore } from '@/stores/sos-store';

/** Never post more often than this, however fast fixes arrive. */
export const MIN_POST_INTERVAL_MS = 20_000;

export function LiveTracker() {
  const sessionId = useSosStore((s) => s.server?.id ?? null);

  useEffect(() => {
    if (!sessionId) return;
    let sub: Location.LocationSubscription | null = null;
    let stopped = false;
    let lastPost = 0;
    let inFlight = false;
    // Latest fix not yet sent. Throttled fixes are deferred, never dropped: if the
    // person moves once and then stays still, no further fix may ever arrive.
    let pending: Location.LocationObject | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const flush = async () => {
      timer = null;
      if (stopped || inFlight || !pending) return;
      const wait = lastPost + MIN_POST_INTERVAL_MS - Date.now();
      if (wait > 0) {
        timer = setTimeout(flush, wait);
        return;
      }
      const session = useSosStore.getState().server;
      if (!session) return;

      const pos = pending;
      pending = null;
      inFlight = true;
      lastPost = Date.now();
      const result = await postLocation(session, {
        coords: {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy ?? null,
        },
        battery: await getBattery(),
      });
      inFlight = false;

      if (result === 'ok') useSosStore.getState().markLiveUpdate(Date.now());
      // Ended elsewhere or expired: drop the session, which unmounts this watch.
      if (result === 'gone') return useSosStore.getState().setServer(null);
      // A newer fix may have arrived while posting.
      if (pending && !timer && !stopped) timer = setTimeout(flush, MIN_POST_INTERVAL_MS);
    };

    (async () => {
      try {
        // Don't prompt here: the SOS itself already asked. No permission → no tracking.
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted' || stopped) return;

        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: MIN_POST_INTERVAL_MS, distanceInterval: 25 },
          (pos) => {
            pending = pos;
            if (!timer) flush();
          },
        );
        if (stopped) sub.remove();
      } catch {
        // Location unavailable — the manual "Send location update" still works.
      }
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub?.remove();
    };
  }, [sessionId]);

  return null;
}

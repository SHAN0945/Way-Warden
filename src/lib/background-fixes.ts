/**
 * What the background location task does with each batch of fixes. Kept apart
 * from the TaskManager wiring so it can be tested.
 *
 * Runs only while the app is NOT in the foreground: in the foreground,
 * LiveTracker / IncidentWatcher / LiveLinkCloser already do this work, and doing
 * it twice would double-post locations and double-alert.
 *
 * The app may have been relaunched in the background with no screen mounted, so
 * stores are rehydrated here before use.
 */
import type { LocationObject } from 'expo-location';

import { notifyIncident } from '@/lib/notify';
import { endServerSos, postLocation } from '@/lib/sos-api';
import { getBattery } from '@/lib/sos-device';
import { useIncidentsStore } from '@/stores/incidents-store';
import { useSosStore } from '@/stores/sos-store';

export const BACKGROUND_LOCATION_TASK = 'ww-background-location';

/** Same cadence as the foreground LiveTracker. */
export const BG_MIN_POST_INTERVAL_MS = 20_000;
/** Don't flood the lock screen if several reports appear at once. */
export const MAX_NOTIFICATIONS_PER_RUN = 3;

let lastSosPost = 0;
/** Tests only. */
export const resetBackgroundState = () => {
  lastSosPost = 0;
};

type Hydratable = { persist: { hasHydrated: () => boolean; rehydrate: () => Promise<void> | void } };

async function ensureHydrated(store: Hydratable) {
  if (!store.persist.hasHydrated()) await store.persist.rehydrate();
}

export async function handleBackgroundFixes(
  locations: LocationObject[],
  { appActive, now = Date.now() }: { appActive: boolean; now?: number },
): Promise<void> {
  if (appActive || locations.length === 0) return;
  await Promise.all([ensureHydrated(useSosStore), ensureHydrated(useIncidentsStore)]);
  const latest = locations.reduce((a, b) => (b.timestamp > a.timestamp ? b : a));
  await Promise.all([liveLinkStep(latest, now), alertsStep(locations, now)]);
}

async function liveLinkStep(pos: LocationObject, now: number) {
  const sos = useSosStore.getState();

  // An "I'm safe" that couldn't reach the server earlier: keep trying to close the link.
  if (sos.pendingEnd) {
    const ended = await endServerSos(sos.pendingEnd, { notify: false });
    if (ended != null) useSosStore.getState().setPendingEnd(null);
  }

  const session = sos.server;
  if (!session || now - lastSosPost < BG_MIN_POST_INTERVAL_MS) return;
  lastSosPost = now;
  const result = await postLocation(session, {
    coords: {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? null,
    },
    battery: await getBattery(),
  });
  if (result === 'ok') useSosStore.getState().markLiveUpdate(now);
  if (result === 'gone') useSosStore.getState().setServer(null);
}

async function alertsStep(locations: LocationObject[], now: number) {
  const store = useIncidentsStore;
  const { alertsEnabled, backgroundAlerts } = store.getState();
  if (!alertsEnabled || !backgroundAlerts) return;

  // A banner left over from the foreground was already on screen; don't re-announce it.
  const leftover = store.getState().banner?.id ?? null;

  const ordered = [...locations].sort((a, b) => a.timestamp - b.timestamp);
  for (const pos of ordered) {
    await store.getState().onFix(
      {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
      },
      now,
    );
  }

  let next = store.getState().banner;
  if (next && next.id === leftover) {
    store.getState().dismissBanner();
    next = store.getState().nextAlert();
  }
  let sent = 0;
  while (next) {
    const { here, heading } = store.getState();
    if (here) await notifyIncident(next, here, heading);
    store.getState().dismissBanner();
    // Stop before taking (and marking seen) another: the rest wait for the next run.
    if (++sent >= MAX_NOTIFICATIONS_PER_RUN) break;
    next = store.getState().nextAlert();
  }
}

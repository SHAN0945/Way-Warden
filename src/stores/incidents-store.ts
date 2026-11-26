/**
 * Nearby incident alerts. Persisted: the on/off choice, which incidents already
 * alerted, and which ones you marked "no longer there". Location and fetched
 * incidents live in memory only.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { annotate, distanceM, travelHeading, type Incident, type Point } from '@/lib/incidents';
import { fetchNearby, voteGone, type GoneResult } from '@/lib/incidents-api';
import { appStorage } from '@/lib/storage';

export type Fix = Point & { heading?: number | null; speed?: number | null };

/** Refetch after this long, or after moving this far from where we last fetched. */
export const REFRESH_MS = 60_000;
export const REFETCH_DISTANCE_M = 300;
/** Never fetch more often than this, however fast fixes arrive. */
export const MIN_FETCH_GAP_MS = 15_000;

/**
 * Remembered ids, each mapped to when the incident expires (in minutes, to keep
 * the stored JSON small). Capped so the persisted value stays well under the
 * ~2 KB some iOS versions accept in SecureStore.
 */
export type IdMemo = Record<string, number>;
export const MAX_SEEN = 30;
export const MAX_HIDDEN = 15;

const toMin = (ms: number) => Math.ceil(ms / 60_000);

/**
 * Drops expired entries, then keeps the `max` most recently remembered (entries
 * are kept in insertion order). Not "latest to expire": that would let 14-day
 * reports crowd out a 12-hour one you were alerted to an hour ago.
 */
export function pruneMemo(memo: IdMemo, now: number, max: number): IdMemo {
  const nowMin = toMin(now);
  const live = Object.entries(memo).filter(([, exp]) => typeof exp === 'number' && exp > nowMin);
  return Object.fromEntries(live.slice(-max));
}

const remember = (memo: IdMemo, i: Incident, now: number, max: number) => {
  const { [i.id]: _old, ...rest } = memo; // re-insert at the end = most recent
  return pruneMemo({ ...rest, [i.id]: toMin(i.expiresAt) }, now, max);
};

export type BackgroundIssue =
  /** No "Always" location or no notification permission. */
  | 'permission'
  /** This build can't run background tasks (Expo Go, web) or the OS refused to start it. */
  | 'unsupported';

type State = {
  alertsEnabled: boolean;
  /** Also warn by notification while the app is in the background. Needs alertsEnabled. */
  backgroundAlerts: boolean;
  /** Why background alerts aren't actually running, if they're on. Not persisted. */
  backgroundIssue: BackgroundIssue | null;
  hydrated: boolean;

  here: Point | null;
  heading: number | null;
  incidents: Incident[];
  status: 'idle' | 'loading' | 'ok' | 'error';
  /** Why there's no location: permission denied, or the device couldn't provide one. */
  locationIssue: 'denied' | 'unavailable' | null;
  /** Bumped to make the watcher start over (e.g. after permission is granted). */
  watchNonce: number;
  fetchedAt: number | null;
  fetchedFrom: Point | null;
  /** The incident currently shown in the banner. */
  banner: Incident | null;
  /** Incidents that already raised a banner (or that you reported yourself). */
  seen: IdMemo;
  /** Incidents you said are no longer there — hidden even if the server still has them. */
  hidden: IdMemo;

  setAlertsEnabled: (on: boolean) => void;
  setBackgroundAlerts: (on: boolean) => void;
  setBackgroundIssue: (issue: BackgroundIssue | null) => void;
  /**
   * Moves the next unseen alert-worthy incident into `banner` (marking it seen),
   * if no banner is showing. The background task uses this to drain alerts into
   * notifications.
   */
  nextAlert: () => Incident | null;
  setLocationIssue: (issue: 'denied' | 'unavailable' | null) => void;
  restartWatch: () => void;
  onFix: (fix: Fix, now?: number) => Promise<void>;
  refreshIfDue: (now?: number) => Promise<void>;
  refresh: (now?: number) => Promise<void>;
  dismissBanner: () => void;
  addReported: (incident: Incident) => void;
  markGone: (incident: Incident) => Promise<GoneResult>;
};

const cleared = {
  here: null,
  heading: null,
  incidents: [],
  status: 'idle' as const,
  locationIssue: null,
  fetchedAt: null,
  fetchedFrom: null,
  banner: null,
};

export const useIncidentsStore = create<State>()(
  persist(
    (set, get) => {
      /** Raise a banner for the most relevant alert-worthy incident not yet seen. */
      const pickBanner = (): Incident | null => {
        const { here, heading, incidents, seen, banner } = get();
        if (!here || banner) return null;
        const next = annotate(incidents, here, heading).find((i) => i.alert && !seen[i.id]);
        if (!next) return null;
        const { distanceM: _d, ahead: _a, alert: _al, ...incident } = next;
        set({ banner: incident, seen: remember(seen, incident, Date.now(), MAX_SEEN) });
        return incident;
      };

      return {
        alertsEnabled: false,
        backgroundAlerts: false,
        backgroundIssue: null,
        hydrated: false,
        ...cleared,
        seen: {},
        hidden: {},
        watchNonce: 0,

        setAlertsEnabled: (on) =>
          set(
            on
              ? { alertsEnabled: true }
              : { alertsEnabled: false, backgroundAlerts: false, backgroundIssue: null, ...cleared },
          ),
        setBackgroundAlerts: (on) =>
          set(on ? { backgroundAlerts: true } : { backgroundAlerts: false, backgroundIssue: null }),
        setBackgroundIssue: (backgroundIssue) => set({ backgroundIssue }),
        nextAlert: pickBanner,
        setLocationIssue: (locationIssue) => set({ locationIssue }),
        restartWatch: () => set((s) => ({ locationIssue: null, watchNonce: s.watchNonce + 1 })),

        onFix: async (fix, now = Date.now()) => {
          const { here: prev, heading: prevHeading } = get();
          const heading = travelHeading(prev, fix);
          // Keep the last known heading through small moves / brief stops.
          set({
            locationIssue: null,
            here: { latitude: fix.latitude, longitude: fix.longitude },
            heading: heading ?? prevHeading,
          });
          pickBanner(); // distances changed even without a refetch
          await get().refreshIfDue(now);
        },

        refreshIfDue: async (now = Date.now()) => {
          const { here, status, fetchedAt, fetchedFrom } = get();
          if (!here || status === 'loading') return;
          if (fetchedAt != null && now - fetchedAt < MIN_FETCH_GAP_MS) return;
          const stale = fetchedAt == null || now - fetchedAt >= REFRESH_MS;
          const moved = fetchedFrom == null || distanceM(fetchedFrom, here) >= REFETCH_DISTANCE_M;
          if (stale || moved) await get().refresh(now);
        },

        refresh: async (now = Date.now()) => {
          const from = get().here;
          if (!from) return;
          set({ status: 'loading' });
          const found = await fetchNearby(from);
          if (!get().alertsEnabled) return; // turned off while fetching
          if (found == null) {
            // Keep showing what we had; try again on the next fix / tick.
            set({ status: 'error', fetchedAt: now, fetchedFrom: from });
            return;
          }
          const hidden = get().hidden;
          set({
            status: 'ok',
            incidents: found.filter((i) => !(i.id in hidden)),
            fetchedAt: now,
            fetchedFrom: from,
          });
          pickBanner();
        },

        dismissBanner: () => set({ banner: null }),

        addReported: (incident) =>
          set((s) => {
            const { [incident.id]: _unhidden, ...hidden } = s.hidden; // reporting it again un-hides it
            return {
              incidents: [incident, ...s.incidents.filter((i) => i.id !== incident.id)],
              seen: remember(s.seen, incident, Date.now(), MAX_SEEN),
              hidden,
            };
          }),

        markGone: async (incident) => {
          const r = await voteGone(incident.id);
          if (r.ok) {
            set((s) => ({
              incidents: s.incidents.filter((i) => i.id !== incident.id),
              hidden: remember(s.hidden, incident, Date.now(), MAX_HIDDEN),
              banner: s.banner?.id === incident.id ? null : s.banner,
            }));
          }
          return r;
        },
      };
    },
    {
      name: 'ww-incident-alerts',
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({
        alertsEnabled: s.alertsEnabled,
        backgroundAlerts: s.backgroundAlerts,
        seen: s.seen,
        hidden: s.hidden,
      }),
      // Tolerates older saves (no seen/hidden, or seen values of `true`).
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Pick<State, 'alertsEnabled' | 'backgroundAlerts' | 'seen' | 'hidden'>>;
        const now = Date.now();
        return {
          ...current,
          alertsEnabled: p.alertsEnabled === true,
          backgroundAlerts: p.alertsEnabled === true && p.backgroundAlerts === true,
          // Union with anything recorded before storage finished loading (e.g. a
          // report sent right after launch); in-memory entries are newer.
          seen: pruneMemo({ ...p.seen, ...current.seen }, now, MAX_SEEN),
          hidden: pruneMemo({ ...p.hidden, ...current.hidden }, now, MAX_HIDDEN),
        };
      },
      // Deferred for the same reason as contacts-store (sync storage on web).
      onRehydrateStorage: () => () => {
        Promise.resolve().then(() => useIncidentsStore.setState({ hydrated: true }));
      },
    },
  ),
);

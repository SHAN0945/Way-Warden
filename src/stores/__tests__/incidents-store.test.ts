import type { Incident } from '@/lib/incidents';
import {
  MAX_HIDDEN,
  MAX_SEEN,
  MIN_FETCH_GAP_MS,
  pruneMemo,
  REFRESH_MS,
  useIncidentsStore,
} from '@/stores/incidents-store';

const mockFetch = jest.fn();
const mockGone = jest.fn();
jest.mock('@/lib/incidents-api', () => ({
  fetchNearby: (...a: unknown[]) => mockFetch(...a),
  voteGone: (...a: unknown[]) => mockGone(...a),
}));

const HERE = { latitude: 28.6129, longitude: 77.2295 };
const north = (m: number) => ({ latitude: HERE.latitude + m / 111_195, longitude: HERE.longitude });

const inc = (id: string, p = north(800)): Incident => ({
  id,
  category: 'theft',
  ...p,
  reportedAt: 0,
  lastReportedAt: 0,
  expiresAt: Number.MAX_SAFE_INTEGER,
  reports: 1,
});

const store = () => useIncidentsStore.getState();

beforeEach(() => {
  mockFetch.mockReset();
  mockGone.mockReset();
  useIncidentsStore.setState({ seen: {}, hidden: {} });
  store().setAlertsEnabled(false);
  store().setAlertsEnabled(true);
});

describe('incidents store', () => {
  it('fetches on the first fix and refetches only when stale or moved', async () => {
    mockFetch.mockResolvedValue([]);
    await store().onFix(HERE, 0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(store().status).toBe('ok');

    await store().onFix(north(30), 20_000); // small move, not stale
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await store().onFix(north(400), 25_000); // moved far from the last fetch
    expect(mockFetch).toHaveBeenCalledTimes(2);

    await store().onFix(north(900), 30_000); // moved, but inside the min gap
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await store().refreshIfDue(25_000 + MIN_FETCH_GAP_MS);
    expect(mockFetch).toHaveBeenCalledTimes(3);

    await store().refreshIfDue(25_000 + MIN_FETCH_GAP_MS + REFRESH_MS); // stale
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it('banners an incident ahead once heading is known, and only once', async () => {
    mockFetch.mockResolvedValue([inc('a')]);
    await store().onFix(HERE, 0);
    expect(store().banner).toBeNull(); // 800 m away, direction unknown

    await store().onFix(north(50), 1000); // walking north → it's ahead
    expect(store().banner?.id).toBe('a');

    store().dismissBanner();
    await store().onFix(north(100), 2000);
    expect(store().banner).toBeNull();
  });

  it('banners anything close regardless of direction', async () => {
    mockFetch.mockResolvedValue([inc('close', north(-200))]);
    await store().onFix(HERE, 0);
    expect(store().banner?.id).toBe('close');
  });

  it('never banners your own report', async () => {
    mockFetch.mockResolvedValue([]);
    await store().onFix(HERE, 0);
    store().addReported(inc('mine', HERE));
    mockFetch.mockResolvedValue([inc('mine', HERE)]);
    await store().refresh(100_000);
    expect(store().banner).toBeNull();
    expect(store().incidents.map((i) => i.id)).toEqual(['mine']);
  });

  it('keeps the old list when a fetch fails', async () => {
    mockFetch.mockResolvedValueOnce([inc('a')]).mockResolvedValueOnce(null);
    await store().onFix(HERE, 0);
    await store().refresh(REFRESH_MS);
    expect(store().status).toBe('error');
    expect(store().incidents).toHaveLength(1);
  });

  it('a location issue clears on the next fix, and restartWatch clears it too', async () => {
    mockFetch.mockResolvedValue([]);
    store().setLocationIssue('denied');
    const nonce = store().watchNonce;
    store().restartWatch();
    expect(store()).toMatchObject({ locationIssue: null, watchNonce: nonce + 1 });
    store().setLocationIssue('unavailable');
    await store().onFix(HERE, 0);
    expect(store().locationIssue).toBeNull();
  });

  it('turning off clears location and results', async () => {
    mockFetch.mockResolvedValue([inc('a', north(-100))]);
    await store().onFix(HERE, 0);
    store().setAlertsEnabled(false);
    expect(store()).toMatchObject({ here: null, incidents: [], banner: null, alertsEnabled: false });
  });

  it('ignores a fetch that finishes after alerts were turned off', async () => {
    let resolve!: (v: Incident[]) => void;
    mockFetch.mockReturnValue(new Promise((r) => (resolve = r)));
    const p = store().onFix(HERE, 0);
    store().setAlertsEnabled(false);
    resolve([inc('a', north(-100))]);
    await p;
    expect(store().incidents).toEqual([]);
  });

  it('"no longer there" hides it locally (and keeps it hidden) once the server accepts', async () => {
    mockFetch.mockResolvedValue([inc('a', north(-100)), inc('b')]);
    await store().onFix(HERE, 0);
    expect(store().banner?.id).toBe('a');

    mockGone.mockResolvedValueOnce({ ok: false, reason: 'error' });
    expect(await store().markGone(inc('a'))).toEqual({ ok: false, reason: 'error' });
    expect(store().incidents.map((i) => i.id)).toEqual(['a', 'b']);

    mockGone.mockResolvedValueOnce({ ok: true, cleared: false });
    await store().markGone(inc('a'));
    expect(mockGone).toHaveBeenLastCalledWith('a');
    expect(store().incidents.map((i) => i.id)).toEqual(['b']);
    expect(store().banner).toBeNull();

    await store().refresh(REFRESH_MS); // server still lists it
    expect(store().incidents.map((i) => i.id)).toEqual(['b']);

    store().addReported(inc('a', north(-100))); // you report it again yourself
    expect(store().hidden).toEqual({});
  });

  it('a full seen list keeps recent short-lived alerts over older long-lived ones', async () => {
    const long = Array.from({ length: MAX_SEEN }, (_, i) => ({ ...inc('l' + i), expiresAt: Date.now() + 14 * 86_400_000 }));
    const short = { ...inc('short', north(-100)), expiresAt: Date.now() + 3_600_000 };
    store().addReported(short);
    for (const l of long.slice(0, MAX_SEEN - 1)) store().addReported(l);
    expect(store().seen).toHaveProperty('short'); // still within the cap
    store().addReported(long[MAX_SEEN - 1]);
    expect(store().seen).not.toHaveProperty('short'); // oldest by recency, as expected
    store().addReported(short); // seen again → most recent, so it survives more long ones
    store().addReported({ ...inc('another'), expiresAt: Date.now() + 14 * 86_400_000 });
    expect(store().seen).toHaveProperty('short');
    expect(Object.keys(store().seen)).toHaveLength(MAX_SEEN);
  });

  it('persists seen and hidden, pruned and capped', () => {
    const persist = useIncidentsStore.persist.getOptions();
    expect(Object.keys(persist.partialize!(store()) as object).sort()).toEqual(['alertsEnabled', 'backgroundAlerts', 'hidden', 'seen']);

    const now = Date.now();
    const min = (ms: number) => Math.ceil(ms / 60_000);
    const merged = persist.merge!(
      { alertsEnabled: true, seen: { old: min(now - 60_000), live: min(now + 3_600_000), legacy: true } },
      store(),
    ) as ReturnType<typeof store>;
    expect(merged.alertsEnabled).toBe(true);
    expect(merged.seen).toEqual({ live: min(now + 3_600_000) });
    expect(merged.hidden).toEqual({});

    const many = Object.fromEntries(Array.from({ length: MAX_SEEN + 10 }, (_, i) => [`id${i}`, min(now) + 10 + i]));
    const capped = pruneMemo(many, now, MAX_SEEN);
    expect(Object.keys(capped)).toHaveLength(MAX_SEEN);
    expect(capped).not.toHaveProperty('id0'); // least recently remembered goes first
    // Stays well inside SecureStore's ~2 KB comfort zone with real 22-char ids.
    const realistic = Object.fromEntries(Object.values(capped).map((v, i) => [`${'x'.repeat(20)}${i}`.slice(-22), v]));
    expect(JSON.stringify({ state: { alertsEnabled: true, seen: realistic, hidden: pruneMemo(realistic, now, MAX_HIDDEN) }, version: 0 }).length).toBeLessThan(2048);
  });

  it('background alerts depend on alerts: turning alerts off turns them off too', () => {
    store().setBackgroundAlerts(true);
    store().setBackgroundIssue('permission');
    store().setAlertsEnabled(false);
    expect(store()).toMatchObject({ backgroundAlerts: false, backgroundIssue: null });

    const merge = useIncidentsStore.persist.getOptions().merge!;
    const restored = (p: object) => (merge(p, store()) as ReturnType<typeof store>).backgroundAlerts;
    expect(restored({ alertsEnabled: true, backgroundAlerts: true })).toBe(true);
    expect(restored({ alertsEnabled: false, backgroundAlerts: true })).toBe(false);
    expect(restored({ alertsEnabled: true })).toBe(false); // saves from before this feature
  });
});

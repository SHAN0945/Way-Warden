/**
 * Behaviour every SessionStore / IncidentStore / RateLimiter implementation must
 * have. Run against memory (always) and Upstash Redis (when credentials are
 * available) — see __tests__/memory-stores.test.ts and redis-stores.test.ts.
 *
 * Uses real-clock-based times: Redis applies key expiry against its own clock.
 */
import type { IncidentStore, StoredIncident } from '@/server/incident-store';
import type { RateLimiter } from '@/server/rate-limit';
import { SESSION_RETAIN_AFTER_TTL_MS, SESSION_TTL_MS, type SessionStore, type SosSession } from '@/server/session-store';

const uid = () => Math.random().toString(36).slice(2, 12);
const HOUR = 3_600_000;

const session = (now: number, over: Partial<SosSession> = {}): SosSession => ({
  id: `s-${uid()}`,
  updateToken: `t-${uid()}`,
  startedAt: now,
  endedAt: null,
  contacts: [{ name: 'A', phone: '+919876543210' }],
  battery: 0.5,
  tzOffsetMin: -330,
  trail: [],
  ...over,
});

const fixAt = (at: number) => ({ latitude: 28.6, longitude: 77.2, accuracy: 5, at });

export function sessionStoreContract(make: () => SessionStore) {
  let store: SessionStore;
  let now: number;
  beforeEach(() => {
    store = make();
    now = Date.now();
  });

  it('create → get round-trips; unknown id is null', async () => {
    const s = session(now);
    await store.create(s, now);
    expect(await store.get(s.id, now)).toEqual(s);
    expect(await store.get(`nope-${uid()}`, now)).toBeNull();
  });

  it('update applies the change; returning null leaves it alone; missing → null', async () => {
    const s = session(now);
    await store.create(s, now);
    const after = await store.update(s.id, now, (cur) => ({ ...cur, battery: 0.1 }));
    expect(after?.battery).toBe(0.1);
    expect((await store.get(s.id, now))?.battery).toBe(0.1);

    const same = await store.update(s.id, now, () => null);
    expect(same?.battery).toBe(0.1);

    const fn = jest.fn(() => null);
    expect(await store.update(`nope-${uid()}`, now, fn)).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });

  it('is gone once the retention period after the TTL has passed', async () => {
    const s = session(now);
    await store.create(s, now);
    const later = now + SESSION_TTL_MS + SESSION_RETAIN_AFTER_TTL_MS;
    expect(await store.get(s.id, later - 1)).not.toBeNull();
    expect(await store.get(s.id, later)).toBeNull();
    expect(await store.update(s.id, later, (c) => c)).toBeNull();
  });

  it('concurrent updates are all applied (no lost writes)', async () => {
    const s = session(now);
    await store.create(s, now);
    await Promise.all(
      [1, 2, 3, 4, 5].map((i) => store.update(s.id, now, (cur) => ({ ...cur, trail: [...cur.trail, fixAt(i)] }))),
    );
    const final = await store.get(s.id, now);
    expect(final?.trail.map((f) => f.at).sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('a location write racing "I\'m safe" can never un-end the session', async () => {
    for (let round = 0; round < 3; round++) {
      const s = session(now);
      await store.create(s, now);
      await Promise.all([
        store.update(s.id, now, (cur) => ({ ...cur, endedAt: now })),
        store.update(s.id, now, (cur) => (cur.endedAt != null ? null : { ...cur, trail: [...cur.trail, fixAt(9)] })),
      ]);
      expect((await store.get(s.id, now))?.endedAt).toBe(now);
    }
  });
}

const incident = (now: number, over: Partial<StoredIncident> = {}): StoredIncident => ({
  id: `i-${uid()}`,
  category: 'theft',
  latitude: 28.613,
  longitude: 77.229,
  reportedAt: now,
  lastReportedAt: now,
  expiresAt: now + HOUR,
  reports: 1,
  reporters: ['r1'],
  goneVoters: [],
  ...over,
});

/** A random point, so runs against a shared Redis don't see each other's data. */
const randomSpot = () => ({ latitude: -40 + Math.random() * 80, longitude: -170 + Math.random() * 340 });
const northOf = (p: { latitude: number; longitude: number }, m: number) => ({
  latitude: p.latitude + m / 111_195,
  longitude: p.longitude,
});

export function incidentStoreContract(make: () => IncidentStore) {
  let store: IncidentStore;
  let now: number;
  let spot: { latitude: number; longitude: number };
  beforeEach(() => {
    store = make();
    now = Date.now();
    spot = randomSpot();
  });

  it('add → get; unknown is null', async () => {
    const i = incident(now, spot);
    await store.add(i, now);
    expect(await store.get(i.id, now)).toEqual(i);
    expect(await store.get(`nope-${uid()}`, now)).toBeNull();
  });

  it('near: within the radius only, nearest first, never expired', async () => {
    const close = incident(now, northOf(spot, 100));
    const mid = incident(now, northOf(spot, 900));
    const far = incident(now, northOf(spot, 5000));
    const soon = incident(now, { ...northOf(spot, 50), expiresAt: now + 1000 });
    for (const i of [mid, far, close, soon]) await store.add(i, now);

    expect((await store.near(spot, 2000, now)).map((i) => i.id)).toEqual([soon.id, close.id, mid.id]);
    expect((await store.near(spot, 2000, now + 1000)).map((i) => i.id)).toEqual([close.id, mid.id]);
    expect(await store.get(soon.id, now + 1000)).toBeNull();
  });

  it('update changes it; pushing expiresAt to now removes it everywhere', async () => {
    const i = incident(now, spot);
    await store.add(i, now);
    const after = await store.update(i.id, now, (cur) => ({ ...cur, reports: 2, expiresAt: now + 2 * HOUR }));
    expect(after).toMatchObject({ reports: 2, expiresAt: now + 2 * HOUR });
    expect((await store.near(spot, 100, now + 1.5 * HOUR)).map((x) => x.id)).toEqual([i.id]);

    expect(await store.update(i.id, now, (cur) => ({ ...cur, expiresAt: now }))).toBeNull();
    expect(await store.get(i.id, now)).toBeNull();
    expect(await store.near(spot, 100, now)).toEqual([]);
    expect(await store.update(i.id, now, (cur) => cur)).toBeNull();
  });

  it('concurrent updates are all applied', async () => {
    const i = incident(now, spot);
    await store.add(i, now);
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((v) =>
        store.update(i.id, now, (cur) => ({ ...cur, goneVoters: [...cur.goneVoters, v] })),
      ),
    );
    expect((await store.get(i.id, now))?.goneVoters.sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
}

export function rateLimiterContract(make: () => RateLimiter) {
  let limiter: RateLimiter;
  let now: number;
  let k: string;
  beforeEach(() => {
    limiter = make();
    now = Date.now();
    k = uid();
  });

  it('allows up to the limit, then says how long to wait', async () => {
    const rule = { key: `a-${k}`, limit: 3, windowMs: 60_000 };
    for (let i = 0; i < 3; i++) expect(await limiter.take([rule], now + i * 1000)).toEqual({ ok: true });
    expect(await limiter.take([rule], now + 10_000)).toEqual({ ok: false, retryAfterSec: 50 });
    // The first hit leaves the window at now + 60 s.
    expect(await limiter.take([rule], now + 60_000)).toEqual({ ok: true });
  });

  it('is all-or-nothing across rules', async () => {
    const tight = { key: `t-${k}`, limit: 1, windowMs: 60_000 };
    const loose = { key: `l-${k}`, limit: 2, windowMs: 60_000 };
    expect(await limiter.take([tight, loose], now)).toEqual({ ok: true });
    expect((await limiter.take([tight, loose], now + 1)).ok).toBe(false); // refused: loose not charged
    expect(await limiter.take([loose], now + 2)).toEqual({ ok: true });
    expect((await limiter.take([loose], now + 3)).ok).toBe(false);
  });

  it('keys are independent', async () => {
    const a = { key: `x-${k}`, limit: 1, windowMs: 60_000 };
    const b = { key: `y-${k}`, limit: 1, windowMs: 60_000 };
    expect((await limiter.take([a], now)).ok).toBe(true);
    expect((await limiter.take([b], now)).ok).toBe(true);
    expect((await limiter.take([a], now)).ok).toBe(false);
  });

  it('concurrent takes never exceed the limit', async () => {
    const rule = { key: `c-${k}`, limit: 3, windowMs: 60_000 };
    const results = await Promise.all(Array.from({ length: 8 }, () => limiter.take([rule], now)));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
  });
}

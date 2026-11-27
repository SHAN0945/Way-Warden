import { MemoryIncidentStore } from '@/server/incident-store';
import {
  INCIDENT_LIMITS,
  MERGE_RADIUS_M,
  nearbyIncidents,
  reportIncident,
  voteGone,
  type IncidentDeps,
} from '@/server/incident-service';
import { MemoryRateLimiter } from '@/server/rate-limit';
import { parseIncidentReport, parseNearbyRequest } from '@/server/validate';

const HOUR = 3_600_000;
const HERE = { latitude: 28.61294, longitude: 77.22946, accuracy: 10 };

function setup() {
  let now = 1_800_000_000_000;
  const deps: IncidentDeps = {
    incidents: new MemoryIncidentStore(),
    limiter: new MemoryRateLimiter(),
    now: () => now,
    reporterSalt: 'test-salt-0123456789',
  };
  return { deps, advance: (ms: number) => (now += ms) };
}

const ok = <T,>(r: T) => {
  if (!(r as { ok: boolean }).ok) throw new Error('refused');
  return r as Extract<T, { ok: true }>;
};

describe('reportIncident', () => {
  it('stores a rounded location and never returns reporter data', async () => {
    const { deps } = setup();
    const r = ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.2.3.4'));
    expect(r.merged).toBe(false);
    expect(r.incident).toMatchObject({ category: 'theft', latitude: 28.613, longitude: 77.229, reports: 1 });
    expect(r.incident.expiresAt - r.incident.reportedAt).toBe(12 * HOUR);
    expect(Object.keys(r.incident)).not.toContain('reporters');
    expect(JSON.stringify(r)).not.toContain('1.2.3.4');
  });

  it('merges a nearby same-category report, counting distinct reporters only', async () => {
    const { deps, advance } = setup();
    const first = ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.1.1.1'));
    advance(HOUR);
    const near = { ...HERE, latitude: HERE.latitude + 0.0005 }; // ~55 m
    const second = ok(await reportIncident(deps, { category: 'theft', location: near }, '2.2.2.2'));
    expect(second).toMatchObject({ merged: true, incident: { id: first.incident.id, reports: 2 } });
    expect(second.incident.expiresAt).toBe(first.incident.expiresAt + HOUR);

    const again = ok(await reportIncident(deps, { category: 'theft', location: near }, '2.2.2.2'));
    expect(again.incident.reports).toBe(2);
  });

  it('keeps different categories and far-apart reports separate', async () => {
    const { deps } = setup();
    const a = ok(await reportIncident(deps, { category: 'theft', location: HERE }, null));
    const b = ok(await reportIncident(deps, { category: 'poor_lighting', location: HERE }, null));
    const far = { ...HERE, latitude: HERE.latitude + (MERGE_RADIUS_M * 3) / 111_195 };
    const c = ok(await reportIncident(deps, { category: 'theft', location: far }, null));
    expect(new Set([a.incident.id, b.incident.id, c.incident.id]).size).toBe(3);
  });

  it('is rate-limited per IP', async () => {
    const { deps } = setup();
    for (let i = 0; i < 10; i++) {
      const loc = { ...HERE, latitude: HERE.latitude + i * 0.01 };
      ok(await reportIncident(deps, { category: 'deserted', location: loc }, '9.9.9.9'));
    }
    expect(await reportIncident(deps, { category: 'deserted', location: HERE }, '9.9.9.9')).toMatchObject({ status: 429 });
    ok(await reportIncident(deps, { category: 'deserted', location: HERE }, '8.8.8.8'));
  });
});

describe('nearbyIncidents', () => {
  it('returns active incidents within the radius, newest first', async () => {
    const { deps, advance } = setup();
    ok(await reportIncident(deps, { category: 'theft', location: HERE }, null));
    advance(1000);
    ok(await reportIncident(deps, { category: 'harassment', location: HERE }, null));
    const far = { ...HERE, latitude: HERE.latitude + 0.1 }; // ~11 km
    ok(await reportIncident(deps, { category: 'theft', location: far }, null));

    const r = ok(await nearbyIncidents(deps, HERE, 2000, null));
    expect(r.incidents.map((i) => i.category)).toEqual(['harassment', 'theft']);
    expect(JSON.stringify(r)).not.toContain('reporters');
    expect(JSON.stringify(r)).not.toContain('goneVoters');
  });

  it('drops expired reports', async () => {
    const { deps, advance } = setup();
    ok(await reportIncident(deps, { category: 'unsafe_crowd', location: HERE }, null)); // 6 h
    ok(await reportIncident(deps, { category: 'poor_lighting', location: HERE }, null)); // 14 days
    advance(7 * HOUR);
    const r = ok(await nearbyIncidents(deps, HERE, 2000, null));
    expect(r.incidents.map((i) => i.category)).toEqual(['poor_lighting']);
  });
});

describe('voteGone', () => {
  const ids = async (deps: IncidentDeps) =>
    ok(await nearbyIncidents(deps, HERE, 2000, null)).incidents.map((i) => i.id);

  it('the only reporter can withdraw their own report at once', async () => {
    const { deps } = setup();
    const r = ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.1.1.1'));
    expect(await voteGone(deps, r.incident.id, '1.1.1.1')).toEqual({ ok: true, cleared: true });
    expect(await ids(deps)).toEqual([]);
  });

  it('needs two distinct people otherwise, and repeat votes count once', async () => {
    const { deps } = setup();
    const r = ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.1.1.1'));
    expect(await voteGone(deps, r.incident.id, '2.2.2.2')).toEqual({ ok: true, cleared: false });
    expect(await voteGone(deps, r.incident.id, '2.2.2.2')).toEqual({ ok: true, cleared: false });
    expect(await ids(deps)).toEqual([r.incident.id]);
    expect(await voteGone(deps, r.incident.id, '3.3.3.3')).toEqual({ ok: true, cleared: true });
    expect(await ids(deps)).toEqual([]);
    expect(await voteGone(deps, r.incident.id, '4.4.4.4')).toMatchObject({ ok: false, status: 404 });
  });

  it('a widely reported incident needs as many gone votes as reports', async () => {
    const { deps } = setup();
    let id = '';
    for (const ip of ['1.0.0.1', '1.0.0.2', '1.0.0.3']) {
      id = ok(await reportIncident(deps, { category: 'theft', location: HERE }, ip)).incident.id;
    }
    expect(await voteGone(deps, id, '1.0.0.1')).toMatchObject({ cleared: false }); // a reporter, but not the only one
    expect(await voteGone(deps, id, '2.0.0.1')).toMatchObject({ cleared: false });
    expect(await voteGone(deps, id, '2.0.0.2')).toMatchObject({ cleared: true });
  });

  it('a fresh report resets earlier gone votes', async () => {
    const { deps } = setup();
    const r = ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.1.1.1'));
    await voteGone(deps, r.incident.id, '2.2.2.2');
    ok(await reportIncident(deps, { category: 'theft', location: HERE }, '1.1.1.1')); // seen again
    expect(await voteGone(deps, r.incident.id, '3.3.3.3')).toMatchObject({ cleared: false });
  });

  it('unknown ids are 404 and votes are rate-limited per IP', async () => {
    const { deps } = setup();
    expect(await voteGone(deps, 'nope', null)).toMatchObject({ status: 404 });
    const limit = INCIDENT_LIMITS.gonePerIp[0].limit;
    for (let i = 1; i < limit; i++) await voteGone(deps, 'nope', '5.5.5.5');
    expect(await voteGone(deps, 'nope', '5.5.5.5')).toMatchObject({ status: 404 });
    expect(await voteGone(deps, 'nope', '5.5.5.5')).toMatchObject({ status: 429 });
  });
});

describe('incident validation', () => {
  it('parseIncidentReport', () => {
    expect(parseIncidentReport({ category: 'theft', location: HERE }).ok).toBe(true);
    expect(parseIncidentReport({ category: 'murder', location: HERE }).ok).toBe(false);
    expect(parseIncidentReport({ category: '__proto__', location: HERE }).ok).toBe(false);
    expect(parseIncidentReport({ category: 'theft' }).ok).toBe(false);
  });

  it('parseNearbyRequest', () => {
    const at = (latitude: unknown, longitude: unknown, extra = {}) => ({ location: { latitude, longitude }, ...extra });
    expect(parseNearbyRequest(at(28.6, 77.2))).toEqual({
      ok: true,
      value: { center: { latitude: 28.6, longitude: 77.2, accuracy: null }, radiusM: 2000 },
    });
    expect(parseNearbyRequest(at(28.6, 77.2, { radius: 500 })).ok).toBe(true);
    expect(parseNearbyRequest(at(28.6, 77.2, { radius: 50000 })).ok).toBe(false);
    expect(parseNearbyRequest(at(28.6, 77.2, { radius: '500' })).ok).toBe(false);
    expect(parseNearbyRequest(at(null, 77.2)).ok).toBe(false);
    expect(parseNearbyRequest(at(91, 0)).ok).toBe(false);
    expect(parseNearbyRequest(at('abc', 0)).ok).toBe(false);
    expect(parseNearbyRequest('x').ok).toBe(false);
  });
});

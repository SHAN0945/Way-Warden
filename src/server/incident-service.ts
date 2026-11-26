/**
 * Incident reports: create / confirm, and nearby lookup. HTTP-free for testing.
 */
import {
  INCIDENT_CATEGORIES,
  roundCoord,
  type Incident,
  type IncidentCategory,
  type Point,
} from '@/lib/incidents';
import { randomId } from '@/server/ids';
import type { IncidentStore, StoredIncident } from '@/server/incident-store';
import { ipKey, rulesFor, type RateLimiter } from '@/server/rate-limit';

export type IncidentDeps = {
  incidents: IncidentStore;
  limiter: RateLimiter;
  now: () => number;
  /**
   * Secret mixed into reporter keys. Must be the same on every server instance
   * (or one person counts as several reporters) and never public (or keys could
   * be brute-forced back to IPs). See server/backend.ts.
   */
  reporterSalt: string;
};

const HOUR = 3_600_000;

export const INCIDENT_LIMITS = {
  reportPerIp: [
    { limit: 10, windowMs: HOUR },
    { limit: 30, windowMs: 24 * HOUR },
  ],
  // The app refreshes about once a minute while open. Loose because many phones
  // share one carrier IP (CGNAT).
  nearbyPerIp: [{ limit: 1000, windowMs: HOUR }],
  gonePerIp: [{ limit: 30, windowMs: HOUR }],
} as const;

/**
 * "No longer there" votes needed to clear a report: at least this many distinct
 * people, and at least as many as reported it. A lone reporter can withdraw
 * their own report straight away.
 */
export const GONE_VOTES_TO_CLEAR = 2;

/** A report this close to an active one of the same kind confirms it instead of duplicating. */
export const MERGE_RADIUS_M = 150;

export type RateLimited = { ok: false; status: 429; error: string; retryAfterSec: number };
const tooMany = (retryAfterSec: number): RateLimited => ({
  ok: false,
  status: 429,
  error: 'too many requests',
  retryAfterSec,
});

/** Strips server-only fields. */
export const toPublic = ({ reporters: _r, goneVoters: _g, ...pub }: StoredIncident): Incident => pub;

export type NotFound = { ok: false; status: 404; error: string };

/** SHA-256 over salt + IP key, truncated: opaque, and stable across instances. */
async function reporterKey(salt: string, ip: string | null): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}|${ipKey(ip)}`));
  return Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function reportIncident(
  deps: IncidentDeps,
  input: { category: IncidentCategory; location: Point },
  clientIp: string | null,
): Promise<{ ok: true; incident: Incident; merged: boolean } | RateLimited> {
  const now = deps.now();
  const verdict = await deps.limiter.take(
    rulesFor(`report:ip:${ipKey(clientIp)}`, INCIDENT_LIMITS.reportPerIp),
    now,
  );
  if (!verdict.ok) return tooMany(verdict.retryAfterSec);

  const reporter = await reporterKey(deps.reporterSalt, clientIp);
  const ttl = INCIDENT_CATEGORIES[input.category].ttlHours * HOUR;
  const point = { latitude: roundCoord(input.location.latitude), longitude: roundCoord(input.location.longitude) };

  const candidate = (await deps.incidents.near(point, MERGE_RADIUS_M, now)).find(
    (i) => i.category === input.category,
  );
  if (candidate) {
    const merged = await deps.incidents.update(candidate.id, now, (cur) => {
      // Same person reporting again doesn't inflate the count, but does keep it fresh.
      const reporters = cur.reporters.includes(reporter) ? cur.reporters : [...cur.reporters, reporter];
      return {
        ...cur,
        reporters,
        reports: reporters.length,
        lastReportedAt: now,
        expiresAt: Math.max(cur.expiresAt, now + ttl),
        // A fresh sighting outweighs earlier "it's gone" votes.
        goneVoters: [],
      };
    });
    // null: it was cleared or expired a moment ago — report it afresh below.
    if (merged) return { ok: true, incident: toPublic(merged), merged: true };
  }

  const incident: StoredIncident = {
    id: randomId(),
    category: input.category,
    ...point,
    reportedAt: now,
    lastReportedAt: now,
    expiresAt: now + ttl,
    reports: 1,
    reporters: [reporter],
    goneVoters: [],
  };
  await deps.incidents.add(incident, now);
  return { ok: true, incident: toPublic(incident), merged: false };
}

/** Someone nearby says the incident is no longer there. */
export async function voteGone(
  deps: IncidentDeps,
  id: string,
  clientIp: string | null,
): Promise<{ ok: true; cleared: boolean } | RateLimited | NotFound> {
  const now = deps.now();
  const verdict = await deps.limiter.take(rulesFor(`gone:ip:${ipKey(clientIp)}`, INCIDENT_LIMITS.gonePerIp), now);
  if (!verdict.ok) return tooMany(verdict.retryAfterSec);

  const voter = await reporterKey(deps.reporterSalt, clientIp);
  let found = false;
  let cleared = false;
  await deps.incidents.update(id, now, (cur) => {
    found = true;
    const goneVoters = cur.goneVoters.includes(voter) ? cur.goneVoters : [...cur.goneVoters, voter];
    // KNOWN LIMIT: "same reporter" means same IP key. Behind carrier CGNAT a
    // stranger can share it, so their single vote withdraws a 1-report incident.
    // Fixing that needs device identity (the same open item as /api/sos auth).
    const withdrawn = cur.reporters.length === 1 && cur.reporters[0] === voter;
    const outvoted = goneVoters.length >= Math.max(GONE_VOTES_TO_CLEAR, cur.reports);
    cleared = withdrawn || outvoted;
    return { ...cur, goneVoters, expiresAt: cleared ? now : cur.expiresAt };
  });
  if (!found) return { ok: false, status: 404, error: 'not found' };
  return { ok: true, cleared };
}

export async function nearbyIncidents(
  deps: IncidentDeps,
  center: Point,
  radiusM: number,
  clientIp: string | null,
): Promise<{ ok: true; incidents: Incident[] } | RateLimited> {
  const now = deps.now();
  const verdict = await deps.limiter.take(
    rulesFor(`nearby:ip:${ipKey(clientIp)}`, INCIDENT_LIMITS.nearbyPerIp),
    now,
  );
  if (!verdict.ok) return tooMany(verdict.retryAfterSec);
  const found = await deps.incidents.near(center, radiusM, now);
  return {
    ok: true,
    incidents: found.sort((a, b) => b.lastReportedAt - a.lastReportedAt).slice(0, 100).map(toPublic),
  };
}

/**
 * Upstash Redis implementations of SessionStore, IncidentStore and RateLimiter.
 *
 * Every multi-step operation is one Lua script (EVAL), so it's atomic and costs
 * one request. Scripts only touch keys passed in KEYS. Values are JSON strings;
 * the client is created with automaticDeserialization off, so nothing is parsed
 * behind our back.
 *
 * Layout (P = key prefix, default "ww:"):
 *   P sos:<id>      hash {rev, data}   expires at sessionDeleteAt()
 *   P inc:data      hash id → JSON     incidents
 *   P inc:rev       hash id → rev
 *   P inc:geo       geo set of ids     for "near me"
 *   P inc:exp       zset id → expiresAt, swept a few at a time on every call
 *   P rl:<sha256>   zset of hit times  rate-limit window (keys hashed: no phone
 *                                      numbers or IPs in key names)
 */
import type { Point } from '@/lib/incidents';
import { MAX_NEAR, type IncidentStore, type IncidentUpdater, type StoredIncident } from '@/server/incident-store';
import type { RateLimiter, Rule, Verdict } from '@/server/rate-limit';
import { sessionDeleteAt, type SessionStore, type SessionUpdater, type SosSession } from '@/server/session-store';

/** The one call these stores need. @upstash/redis's Redis satisfies it. */
export type RedisEval = {
  eval<TData = unknown>(script: string, keys: string[], args: (string | number)[]): Promise<TData>;
};

/**
 * Optimistic-concurrency retries before giving up. Each round at least one
 * writer wins, so this covers 8 simultaneous writers to one record — far more
 * than real use (a location post racing an "I'm safe").
 */
const MAX_CAS_TRIES = 8;

/** Small random pause so retrying writers don't collide in lockstep. */
const backoff = (attempt: number) =>
  attempt === 0 ? Promise.resolve() : new Promise((r) => setTimeout(r, Math.random() * 10 * attempt));

export class ContentionError extends Error {
  constructor(key: string) {
    super(`too many concurrent updates to ${key}`);
  }
}

// ── Sessions ────────────────────────────────────────────────────────────────

const SESSION_CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'rev', 1, 'data', ARGV[1])
redis.call('PEXPIREAT', KEYS[1], ARGV[2])
return 1`;

const SESSION_GET = `return redis.call('HMGET', KEYS[1], 'rev', 'data')`;

const SESSION_CAS = `
local rev = redis.call('HGET', KEYS[1], 'rev')
if rev ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'rev', tonumber(rev) + 1, 'data', ARGV[2])
redis.call('PEXPIREAT', KEYS[1], ARGV[3])
return 1`;

export class RedisSessionStore implements SessionStore {
  constructor(
    private redis: RedisEval,
    private prefix = 'ww:',
  ) {}

  private key = (id: string) => `${this.prefix}sos:${id}`;

  async create(s: SosSession, _now: number) {
    const created = await this.redis.eval<number>(SESSION_CREATE, [this.key(s.id)], [
      JSON.stringify(s),
      sessionDeleteAt(s),
    ]);
    if (created !== 1) throw new Error('session id collision');
  }

  private async read(id: string): Promise<{ rev: string; session: SosSession } | null> {
    const [rev, data] = await this.redis.eval<[string | null, string | null]>(SESSION_GET, [this.key(id)], []);
    if (rev == null || data == null) return null;
    return { rev: String(rev), session: JSON.parse(data) as SosSession };
  }

  async get(id: string, now: number) {
    const r = await this.read(id);
    // Redis expiry is to the millisecond, but be exact about the boundary.
    return r && sessionDeleteAt(r.session) > now ? r.session : null;
  }

  async update(id: string, now: number, fn: SessionUpdater) {
    for (let i = 0; i < MAX_CAS_TRIES; i++) {
      await backoff(i);
      const r = await this.read(id);
      if (!r || sessionDeleteAt(r.session) <= now) return null;
      const next = fn(r.session);
      if (!next) return r.session;
      const ok = await this.redis.eval<number>(SESSION_CAS, [this.key(id)], [
        r.rev,
        JSON.stringify(next),
        sessionDeleteAt(next),
      ]);
      if (ok === 1) return next;
    }
    throw new ContentionError(this.key(id));
  }
}

// ── Incidents ───────────────────────────────────────────────────────────────

/** Removes up to 100 expired ids from all incident keys. Prepended to scripts. */
const SWEEP = `
local function sweep(now)
  local dead = redis.call('ZRANGEBYSCORE', KEYS[4], '-inf', now, 'LIMIT', 0, 100)
  if #dead > 0 then
    redis.call('HDEL', KEYS[1], unpack(dead))
    redis.call('HDEL', KEYS[2], unpack(dead))
    redis.call('ZREM', KEYS[3], unpack(dead))
    redis.call('ZREM', KEYS[4], unpack(dead))
  end
end
`;

// KEYS: data, rev, geo, exp. ARGV: id, json, expiresAt, lon, lat, now
const INCIDENT_ADD = `${SWEEP}
sweep(ARGV[6])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('HSET', KEYS[2], ARGV[1], 1)
redis.call('GEOADD', KEYS[3], ARGV[4], ARGV[5], ARGV[1])
redis.call('ZADD', KEYS[4], ARGV[3], ARGV[1])
return 1`;

// ARGV: id → {rev, json}
const INCIDENT_GET = `return {redis.call('HGET', KEYS[2], ARGV[1]), redis.call('HGET', KEYS[1], ARGV[1])}`;

// ARGV: id, expectedRev, json, expiresAt, now
const INCIDENT_CAS = `${SWEEP}
local rev = redis.call('HGET', KEYS[2], ARGV[1])
if rev ~= ARGV[2] then return 0 end
if tonumber(ARGV[4]) <= tonumber(ARGV[5]) then
  redis.call('HDEL', KEYS[1], ARGV[1])
  redis.call('HDEL', KEYS[2], ARGV[1])
  redis.call('ZREM', KEYS[3], ARGV[1])
  redis.call('ZREM', KEYS[4], ARGV[1])
  return 1
end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
redis.call('HSET', KEYS[2], ARGV[1], tonumber(rev) + 1)
redis.call('ZADD', KEYS[4], ARGV[4], ARGV[1])
sweep(ARGV[5])
return 1`;

// ARGV: lon, lat, radiusM, max, now
const INCIDENT_NEAR = `${SWEEP}
sweep(ARGV[5])
local ids = redis.call('GEOSEARCH', KEYS[3], 'FROMLONLAT', ARGV[1], ARGV[2], 'BYRADIUS', ARGV[3], 'm', 'ASC', 'COUNT', ARGV[4])
if #ids == 0 then return {} end
return redis.call('HMGET', KEYS[1], unpack(ids))`;

export class RedisIncidentStore implements IncidentStore {
  private keys: string[];

  constructor(
    private redis: RedisEval,
    prefix = 'ww:',
  ) {
    this.keys = ['data', 'rev', 'geo', 'exp'].map((k) => `${prefix}inc:${k}`);
  }

  async add(i: StoredIncident, now: number) {
    await this.redis.eval(INCIDENT_ADD, this.keys, [
      i.id,
      JSON.stringify(i),
      i.expiresAt,
      i.longitude,
      i.latitude,
      now,
    ]);
  }

  private async read(id: string): Promise<{ rev: string; incident: StoredIncident } | null> {
    const [rev, data] = await this.redis.eval<[string | null, string | null]>(INCIDENT_GET, this.keys, [id]);
    if (rev == null || data == null) return null;
    return { rev: String(rev), incident: JSON.parse(data) as StoredIncident };
  }

  async get(id: string, now: number) {
    const r = await this.read(id);
    return r && r.incident.expiresAt > now ? r.incident : null;
  }

  async update(id: string, now: number, fn: IncidentUpdater) {
    for (let t = 0; t < MAX_CAS_TRIES; t++) {
      await backoff(t);
      const r = await this.read(id);
      if (!r || r.incident.expiresAt <= now) return null;
      const next = fn(r.incident);
      if (!next) return r.incident;
      const ok = await this.redis.eval<number>(INCIDENT_CAS, this.keys, [
        id,
        r.rev,
        JSON.stringify(next),
        next.expiresAt,
        now,
      ]);
      if (ok === 1) return next.expiresAt > now ? next : null;
    }
    throw new ContentionError(`${this.keys[0]}#${id}`);
  }

  async near(center: Point, radiusM: number, now: number) {
    const rows = await this.redis.eval<(string | null)[]>(INCIDENT_NEAR, this.keys, [
      center.longitude,
      center.latitude,
      radiusM,
      MAX_NEAR,
      now,
    ]);
    const out: StoredIncident[] = [];
    for (const row of rows ?? []) {
      if (row == null) continue;
      const i = JSON.parse(row) as StoredIncident;
      // The sweep is bounded, so stragglers can remain briefly; filter exactly.
      if (i.expiresAt > now) out.push(i);
    }
    return out;
  }
}

// ── Rate limiting ───────────────────────────────────────────────────────────

// KEYS: one zset per rule. ARGV: now, member, then (limit, windowMs) per key.
// Same algorithm as MemoryRateLimiter: all-or-nothing, longest wait wins.
const RATE_TAKE = `
local now = tonumber(ARGV[1])
local wait = 0
for i, key in ipairs(KEYS) do
  local limit = tonumber(ARGV[1 + i * 2])
  local win = tonumber(ARGV[2 + i * 2])
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - win)
  local count = redis.call('ZCARD', key)
  if count >= limit then
    local oldest = redis.call('ZRANGE', key, count - limit, count - limit, 'WITHSCORES')
    local w = tonumber(oldest[2]) + win - now
    if w > wait then wait = w end
  end
end
if wait > 0 then return wait end
for i, key in ipairs(KEYS) do
  redis.call('ZADD', key, now, ARGV[2])
  redis.call('PEXPIRE', key, tonumber(ARGV[2 + i * 2]))
end
return 0`;

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

const randomMember = () => {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

export class RedisRateLimiter implements RateLimiter {
  constructor(
    private redis: RedisEval,
    private prefix = 'ww:',
  ) {}

  async take(rules: Rule[], now: number): Promise<Verdict> {
    if (rules.length === 0) return { ok: true };
    const keys = await Promise.all(rules.map(async (r) => `${this.prefix}rl:${(await sha256Hex(r.key)).slice(0, 32)}`));
    const args: (string | number)[] = [now, `${now}-${randomMember()}`];
    for (const r of rules) args.push(r.limit, r.windowMs);
    const waitMs = Number(await this.redis.eval<number>(RATE_TAKE, keys, args));
    return waitMs > 0 ? { ok: false, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) } : { ok: true };
  }
}

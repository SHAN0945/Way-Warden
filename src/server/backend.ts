/**
 * Picks where server state lives.
 *
 * - UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN set → Upstash Redis.
 * - Otherwise, in development → in-memory (lost on restart, one process only).
 * - Otherwise, in production → throws: EAS Hosting is serverless, so memory
 *   would silently lose live links and reports between requests. Set
 *   WW_ALLOW_MEMORY_STORE=1 to override for a throwaway demo deploy.
 *
 * WW_REPORTER_SALT: secret, required with Redis — keeps incident reporter keys
 * the same on every instance and irreversible. Generate once, e.g.
 * `node -e "console.log(crypto.randomUUID())"`, and never change it (changing it
 * makes everyone a new reporter for existing incidents).
 *
 * Server-only (read from process.env at request time — never EXPO_PUBLIC_).
 */
import { Redis } from '@upstash/redis/cloudflare';

import { randomId } from '@/server/ids';
import { MemoryIncidentStore, type IncidentStore } from '@/server/incident-store';
import { MemoryRateLimiter, type RateLimiter } from '@/server/rate-limit';
import {
  RedisIncidentStore,
  RedisRateLimiter,
  RedisSessionStore,
  type RedisEval,
} from '@/server/redis-stores';
import { MemorySessionStore, type SessionStore } from '@/server/session-store';

export type Backend = {
  kind: 'redis' | 'memory';
  sessions: SessionStore;
  incidents: IncidentStore;
  limiter: RateLimiter;
  reporterSalt: string;
};

type Env = Record<string, string | undefined>;

/** The Upstash client, narrowed to the one call the stores make. */
export function upstashEval(url: string, token: string): RedisEval {
  const redis = new Redis({ url, token, automaticDeserialization: false, enableTelemetry: false });
  return { eval: (script, keys, args) => redis.eval(script, keys, args) as Promise<never> };
}

/**
 * Written literally so Metro inlines it at build time: an exported server bundle
 * is 'production' even if the hosting runtime doesn't set NODE_ENV itself.
 */
const BUILT_FOR_PRODUCTION = process.env.NODE_ENV === 'production';

export function createBackend(env: Env = process.env, production = BUILT_FOR_PRODUCTION): Backend {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  const prefix = env.WW_REDIS_PREFIX || 'ww:';
  const salt = env.WW_REPORTER_SALT;
  if (url && token) {
    if (!salt || salt.length < 16) {
      throw new Error('WW_REPORTER_SALT (a random secret, 16+ characters) is required with Redis.');
    }
    const r = upstashEval(url, token);
    return {
      kind: 'redis',
      reporterSalt: salt,
      sessions: new RedisSessionStore(r, prefix),
      incidents: new RedisIncidentStore(r, prefix),
      limiter: new RedisRateLimiter(r, prefix),
    };
  }
  if (production && env.WW_ALLOW_MEMORY_STORE !== '1') {
    throw new Error(
      'Way-Warden server storage is not configured: set UPSTASH_REDIS_REST_URL and ' +
        'UPSTASH_REDIS_REST_TOKEN (or WW_ALLOW_MEMORY_STORE=1 for a throwaway demo).',
    );
  }
  return {
    kind: 'memory',
    // One process, so a per-process random salt is consistent enough.
    reporterSalt: salt || randomId(16),
    sessions: new MemorySessionStore(),
    incidents: new MemoryIncidentStore(),
    limiter: new MemoryRateLimiter(),
  };
}

// One per process. On globalThis so dev-server hot reloads keep in-memory state.
const g = globalThis as { __wwBackend?: Backend };

export function getBackend(): Backend {
  g.__wwBackend ??= createBackend();
  return g.__wwBackend;
}

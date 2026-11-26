/**
 * @jest-environment node
 *
 * The same contracts as memory-stores.test.ts, against a real Upstash Redis.
 * Skipped unless UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN are set;
 * `npm run test:redis` loads them from .env / .env.local. Uses a throwaway key
 * prefix and deletes what it can afterwards; sessions and rate-limit keys also
 * expire on their own.
 */
import { upstashEval } from '@/server/backend';
import { RedisIncidentStore, RedisRateLimiter, RedisSessionStore } from '@/server/redis-stores';
import { incidentStoreContract, rateLimiterContract, sessionStoreContract } from '@/server/testing/store-contracts';

const env = process.env;
const url = env.UPSTASH_REDIS_REST_URL;
const token = env.UPSTASH_REDIS_REST_TOKEN;
const run = url && token ? describe : describe.skip;
if (!url || !token) {
  console.info('redis-stores.test: no Upstash credentials — skipped (see `npm run test:redis`).');
}

const prefix = `wwtest:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}:`;
const redis = url && token ? upstashEval(url, token) : null;

jest.setTimeout(30_000);

run('Upstash Redis', () => {
  afterAll(async () => {
    const keys = ['data', 'rev', 'geo', 'exp'].map((k) => `${prefix}inc:${k}`);
    await redis!.eval(`return redis.call('DEL', unpack(KEYS))`, keys, []);
  });

  it('can run a script (credentials and Lua work)', async () => {
    expect(await redis!.eval<number>('return tonumber(ARGV[1]) + 1', [], [41])).toBe(42);
  });

  describe('RedisSessionStore', () => sessionStoreContract(() => new RedisSessionStore(redis!, prefix)));
  describe('RedisIncidentStore', () => incidentStoreContract(() => new RedisIncidentStore(redis!, prefix)));
  describe('RedisRateLimiter', () => rateLimiterContract(() => new RedisRateLimiter(redis!, prefix)));
});

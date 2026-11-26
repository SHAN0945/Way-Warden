import { createBackend } from '@/server/backend';

jest.mock('@upstash/redis/cloudflare', () => ({ Redis: jest.fn(() => ({ eval: jest.fn() })) }));

const REDIS = { UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
const SALT = 'a-long-random-secret-value';

it('uses Redis when configured, with telemetry and auto-JSON off', () => {
  const b = createBackend({ ...REDIS, WW_REPORTER_SALT: SALT }, true);
  expect(b.kind).toBe('redis');
  expect(b.reporterSalt).toBe(SALT);
  const { Redis } = jest.requireMock('@upstash/redis/cloudflare');
  expect(Redis).toHaveBeenLastCalledWith({
    url: REDIS.UPSTASH_REDIS_REST_URL,
    token: 'tok',
    automaticDeserialization: false,
    enableTelemetry: false,
  });
});

it('refuses Redis without a proper reporter salt', () => {
  expect(() => createBackend({ ...REDIS })).toThrow(/WW_REPORTER_SALT/);
  expect(() => createBackend({ ...REDIS, WW_REPORTER_SALT: 'short' })).toThrow(/WW_REPORTER_SALT/);
});

it('falls back to memory in development only', () => {
  expect(createBackend({}, false).kind).toBe('memory');
  expect(() => createBackend({}, true)).toThrow(/UPSTASH_REDIS_REST_URL/);
  // A runtime NODE_ENV can't switch the guard off; only the build decides.
  expect(() => createBackend({ NODE_ENV: 'development' }, true)).toThrow(/UPSTASH_REDIS_REST_URL/);
  expect(createBackend({ WW_ALLOW_MEMORY_STORE: '1' }, true).kind).toBe('memory');
});

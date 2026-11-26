import { MemoryRateLimiter, ipKey, rulesFor } from '@/server/rate-limit';
import { MemorySessionStore } from '@/server/session-store';
import { addLocation, startSos, type Deps } from '@/server/sos-service';
import type { SosStartInput } from '@/server/validate';

describe('MemoryRateLimiter', () => {
  const rule = { key: 'k', limit: 2, windowMs: 1000 };

  it('allows up to the limit, then reports when room opens', async () => {
    const rl = new MemoryRateLimiter();
    expect(await rl.take([rule], 0)).toEqual({ ok: true });
    expect(await rl.take([rule], 400)).toEqual({ ok: true });
    expect(await rl.take([rule], 500)).toEqual({ ok: false, retryAfterSec: 1 }); // oldest leaves at 1000
    expect(await rl.take([rule], 1001)).toEqual({ ok: true }); // sliding: the hit at 0 left
    expect(await rl.take([rule], 1100)).toEqual({ ok: false, retryAfterSec: 1 });
  });

  it('is all-or-nothing across rules', async () => {
    const rl = new MemoryRateLimiter();
    const tight = { key: 'tight', limit: 1, windowMs: 10_000 };
    const loose = { key: 'loose', limit: 2, windowMs: 10_000 };
    await rl.take([tight], 0);
    // Refused by `tight` — must not use up `loose`.
    expect(await rl.take([tight, loose], 1)).toEqual({ ok: false, retryAfterSec: 10 });
    expect(await rl.take([loose], 2)).toEqual({ ok: true });
    expect(await rl.take([loose], 3)).toEqual({ ok: true });
  });

  it('keys are independent', async () => {
    const rl = new MemoryRateLimiter();
    await rl.take([{ ...rule, limit: 1 }], 0);
    expect(await rl.take([{ ...rule, key: 'other', limit: 1 }], 1)).toEqual({ ok: true });
  });

  it('rulesFor makes one key per window', () => {
    expect(rulesFor('ip:x', [{ limit: 1, windowMs: 5 }, { limit: 2, windowMs: 9 }]).map((r) => r.key)).toEqual([
      'ip:x|5',
      'ip:x|9',
    ]);
  });
});

describe('ipKey', () => {
  it.each([
    [null, 'unknown'],
    ['', 'unknown'],
    [' 203.0.113.7 ', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:85a3:12:1:2:3:4', '2001:db8:85a3:12::/64'],
    ['2001:DB8:85a3:0012:ffff::1', '2001:db8:85a3:12::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
  ])('%p → %s', (ip, key) => expect(ipKey(ip)).toBe(key));

  it('puts addresses in the same /64 together', () => {
    expect(ipKey('2001:db8:1:2::aaaa')).toBe(ipKey('2001:db8:1:2:ffff:1:2:3'));
    expect(ipKey('2001:db8:1:2::1')).not.toBe(ipKey('2001:db8:1:3::1'));
  });
});

describe('SOS rate limits', () => {
  const HOUR = 3_600_000;
  const LOC = { latitude: 28.6, longitude: 77.2, accuracy: 10 };

  function setup() {
    let now = 1_800_000_000_000;
    let texts = 0;
    const deps: Deps = {
      store: new MemorySessionStore(),
      sms: { name: 'fake', send: async () => (texts++, { delivered: false, provider: 'fake' }) },
      limiter: new MemoryRateLimiter(),
      now: () => now,
    };
    return { deps, texts: () => texts, advance: (ms: number) => (now += ms) };
  }

  const to = (...phones: string[]): SosStartInput => ({
    contacts: phones.map((phone) => ({ name: 'x', phone })),
    location: null,
    battery: null,
    tzOffsetMin: null,
  });

  it('caps texts to one recipient across different callers, without texting when refused', async () => {
    const { deps, texts } = setup();
    for (let i = 0; i < 5; i++) {
      expect(await startSos(deps, to('+919800000001'), 'https://x', `198.51.100.${i}`)).toMatchObject({ ok: true });
    }
    const refused = await startSos(deps, to('+919800000001'), 'https://x', '198.51.100.99');
    expect(refused).toMatchObject({ ok: false, status: 429 });
    expect(refused.ok === false && refused.status === 429 && refused.retryAfterSec).toBeGreaterThan(0);
    expect(texts()).toBe(5);
  });

  it('a refused start does not use up the other recipients', async () => {
    const { deps } = setup();
    for (let i = 0; i < 5; i++) await startSos(deps, to('+919800000001'), 'https://x', `10.0.0.${i}`);
    // Refused because of ...001; ...002 must not be charged for it.
    expect(await startSos(deps, to('+919800000001', '+919800000002'), 'https://x', '10.0.1.1')).toMatchObject({ status: 429 });
    for (let i = 0; i < 5; i++) {
      expect(await startSos(deps, to('+919800000002'), 'https://x', `10.0.2.${i}`)).toMatchObject({ ok: true });
    }
  });

  it('caps starts per IP across many recipients, and recovers after the window', async () => {
    const { deps, advance } = setup();
    for (let i = 0; i < 20; i++) {
      expect(await startSos(deps, to(`+9198000001${String(i).padStart(2, '0')}`), 'https://x', '203.0.113.5')).toMatchObject({ ok: true });
    }
    expect(await startSos(deps, to('+919811111111'), 'https://x', '203.0.113.5')).toMatchObject({ status: 429 });
    expect(await startSos(deps, to('+919811111111'), 'https://x', '203.0.113.6')).toMatchObject({ ok: true });
    advance(HOUR + 1);
    expect(await startSos(deps, to('+919822222222'), 'https://x', '203.0.113.5')).toMatchObject({ ok: true });
  });

  it('limits location posts per session, only after auth', async () => {
    const { deps } = setup();
    const r = await startSos(deps, to('+919800000001'), 'https://x', null);
    if (!r.ok) throw new Error('start refused');
    // Unauthenticated spam with the public id doesn't touch the owner's budget.
    for (let i = 0; i < 100; i++) await addLocation(deps, r.sessionId, 'wrong', { location: LOC, battery: null });
    for (let i = 0; i < 60; i++) {
      expect(await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null })).toMatchObject({ ok: true });
    }
    expect(await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null })).toMatchObject({ status: 429 });
  });
});

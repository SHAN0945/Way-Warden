import { randomId, safeEqual } from '@/server/ids';
import { MemoryRateLimiter } from '@/server/rate-limit';
import { MAX_TRAIL, MemorySessionStore, SESSION_TTL_MS } from '@/server/session-store';
import type { SmsProvider } from '@/server/sms-provider';
import { addLocation, endSos, getPublicView, startSos, type Deps } from '@/server/sos-service';
import { parseLocationUpdate, parseSosStart, type SosStartInput } from '@/server/validate';

const ORIGIN = 'https://ww.example';
const IP = '203.0.113.7';
const LOC = { latitude: 28.6139, longitude: 77.209, accuracy: 10 };

function setup(delivered = false) {
  let now = Date.UTC(2026, 10, 23, 3, 35); // 09:05 IST
  const sent: { to: string[]; body: string }[] = [];
  const sms: SmsProvider = {
    name: 'fake',
    send: async (to, body) => {
      sent.push({ to, body });
      return { delivered, provider: 'fake' };
    },
  };
  const deps: Deps = { store: new MemorySessionStore(), sms, limiter: new MemoryRateLimiter(), now: () => now };
  return { deps, sent, advance: (ms: number) => (now += ms) };
}

const input: SosStartInput = {
  contacts: [
    { name: 'A', phone: '+919876543210' },
    { name: 'B', phone: '+919876543211' },
  ],
  location: LOC,
  battery: 0.42,
  tzOffsetMin: -330,
};

async function mustStart(deps: Deps, inp: SosStartInput = input, origin = ORIGIN) {
  const r = await startSos(deps, inp, origin, IP);
  if (!r.ok) throw new Error();
  return r;
}

describe('parseSosStart', () => {
  const ok = { contacts: [{ name: 'A', phone: '+919876543210' }] };

  it('accepts a minimal body', () => {
    expect(parseSosStart(ok)).toEqual({
      ok: true,
      value: { contacts: ok.contacts, location: null, battery: null, tzOffsetMin: null },
    });
  });

  it.each([
    ['non-object', 'x'],
    ['no contacts', { contacts: [] }],
    ['bad phone', { contacts: [{ phone: '98765' }] }],
    ['too many contacts', { contacts: Array.from({ length: 6 }, (_, i) => ({ phone: `+9198765432${10 + i}` })) }],
    ['duplicate phones', { contacts: [{ phone: '+919876543210' }, { phone: '+919876543210' }] }],
    ['latitude out of range', { ...ok, location: { latitude: 91, longitude: 0 } }],
    ['battery > 1', { ...ok, battery: 42 }],
    ['fractional tz', { ...ok, tzOffsetMin: 5.5 }],
  ])('rejects %s', (_label, body) => {
    expect(parseSosStart(body).ok).toBe(false);
  });

  it('trims and caps contact names', () => {
    const r = parseSosStart({ contacts: [{ name: `  ${'x'.repeat(100)} `, phone: '+919876543210' }] });
    expect(r.ok && r.value.contacts[0].name).toHaveLength(60);
  });
});

describe('parseLocationUpdate', () => {
  it('requires a location', () => {
    expect(parseLocationUpdate({ battery: 0.5 }).ok).toBe(false);
    expect(parseLocationUpdate({ location: LOC }).ok).toBe(true);
  });
});

describe('ids', () => {
  it('randomId is url-safe, 128-bit by default, and unique', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => randomId()));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
  });
});

describe('sos service', () => {
  it('start stores the session and texts contacts the live link in the sender timezone', async () => {
    const { deps, sent } = setup();
    const r = await mustStart(deps, input, ORIGIN + '/');

    expect(r.liveUrl).toBe(`${ORIGIN}/live/${r.sessionId}`);
    expect(r.smsDelivered).toBe(false);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toEqual(['+919876543210', '+919876543211']);
    expect(sent[0].body).toBe(r.message);
    expect(r.message).toContain(`Live location: ${r.liveUrl}`);
    expect(r.message).toContain('Sent 09:05, 23 Nov'); // IST, not the server's UTC
    expect(r.updateToken).not.toBe(r.sessionId);
  });

  it('public view shows location while active, without numbers or token', async () => {
    const { deps } = setup();
    const r = await mustStart(deps);
    const view = await getPublicView(deps, r.sessionId);

    expect(view).toMatchObject({ status: 'active', battery: 0.42, latest: { latitude: LOC.latitude } });
    const raw = JSON.stringify(view);
    expect(raw).not.toContain('+9198');
    expect(raw).not.toContain(r.updateToken);
  });

  it('unknown id → null', async () => {
    const { deps } = setup();
    expect(await getPublicView(deps, 'nope')).toBeNull();
  });

  it('location updates need the token and extend the trail', async () => {
    const { deps, advance } = setup();
    const r = await mustStart(deps);

    expect(await addLocation(deps, r.sessionId, null, { location: LOC, battery: null })).toMatchObject({ ok: false, status: 404 });
    expect(await addLocation(deps, r.sessionId, 'wrong', { location: LOC, battery: null })).toMatchObject({ ok: false, status: 404 });
    expect(await addLocation(deps, 'nope', r.updateToken, { location: LOC, battery: null })).toMatchObject({ ok: false, status: 404 });

    advance(60_000);
    const moved = { ...LOC, latitude: 28.62 };
    expect(await addLocation(deps, r.sessionId, r.updateToken, { location: moved, battery: 0.4 })).toEqual({ ok: true, points: 2 });

    const view = await getPublicView(deps, r.sessionId);
    expect(view).toMatchObject({ status: 'active', battery: 0.4, latest: { latitude: 28.62 } });
  });

  it('caps the trail', async () => {
    const { deps, advance } = setup();
    const r = await mustStart(deps);
    for (let i = 0; i < MAX_TRAIL + 10; i++) {
      advance(20_000); // the app's real cadence, inside the rate limit
      await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null });
    }
    const view = await getPublicView(deps, r.sessionId);
    expect(view?.status === 'active' && view.trail).toHaveLength(MAX_TRAIL);
  });

  it('end hides location, texts "safe", and blocks further updates', async () => {
    const { deps, sent } = setup();
    const r = await mustStart(deps);
    const end = await endSos(deps, r.sessionId, r.updateToken);

    expect(end).toMatchObject({ ok: true, smsDelivered: false });
    expect(sent[1].body).toContain("I'm safe");
    expect(sent[1].body).toContain('09:05, 23 Nov');

    const view = await getPublicView(deps, r.sessionId);
    expect(view).toMatchObject({ status: 'ended' });
    expect(JSON.stringify(view)).not.toContain('latitude');

    expect(await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null })).toMatchObject({ status: 410 });
    expect(await endSos(deps, r.sessionId, r.updateToken)).toMatchObject({ status: 410 });
  });

  it('end with notify:false closes the link without texting', async () => {
    const { deps, sent } = setup(true);
    const r = await mustStart(deps);
    const end = await endSos(deps, r.sessionId, r.updateToken, { notify: false });
    expect(end).toMatchObject({ ok: true, smsDelivered: false });
    expect(sent).toHaveLength(1); // only the start
    expect(await getPublicView(deps, r.sessionId)).toMatchObject({ status: 'ended' });
  });

  it('expires after the TTL', async () => {
    const { deps, advance } = setup();
    const r = await mustStart(deps);
    advance(SESSION_TTL_MS + 1);
    expect(await getPublicView(deps, r.sessionId)).toMatchObject({ status: 'expired' });
    expect(await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null })).toMatchObject({ status: 410 });
  });

  it('passes through a real provider delivering', async () => {
    const { deps } = setup(true);
    const r = await mustStart(deps, { ...input, location: null });
    expect(r.smsDelivered).toBe(true);
    expect(r.message).toContain('Location: unavailable');
  });

  it('"I\'m safe" landing between a location post\'s auth check and its write wins', async () => {
    const { deps } = setup();
    const r = await mustStart(deps);
    // Let addLocation pass authorize(), then end the session before its update runs.
    const realUpdate = deps.store.update.bind(deps.store);
    let raced = false;
    deps.store.update = async (id, now, fn) => {
      if (!raced) {
        raced = true;
        await realUpdate(id, now, (cur) => ({ ...cur, endedAt: now }));
      }
      return realUpdate(id, now, fn);
    };
    expect(await addLocation(deps, r.sessionId, r.updateToken, { location: LOC, battery: null })).toMatchObject({
      ok: false,
      status: 410,
    });
    const view = await getPublicView(deps, r.sessionId);
    expect(view).toMatchObject({ status: 'ended' });
    expect(JSON.stringify(view)).not.toContain('latitude');
  });

  it('two simultaneous "I\'m safe" calls text contacts once', async () => {
    const { deps, sent } = setup();
    const r = await mustStart(deps);
    const results = await Promise.all([
      endSos(deps, r.sessionId, r.updateToken),
      endSos(deps, r.sessionId, r.updateToken),
    ]);
    expect(results.filter((x) => x.ok)).toHaveLength(1);
    expect(results.filter((x) => !x.ok && x.status === 410)).toHaveLength(1);
    expect(sent).toHaveLength(2); // start + one "safe"
  });
});

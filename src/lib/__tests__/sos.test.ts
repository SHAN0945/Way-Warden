import {
  buildSafeMessage,
  buildSosMessage,
  buildUpdateMessage,
  formatAgo,
  formatSosTime,
  mapsLink,
  smsUrl,
  smsWentOut,
  withTimeout,
} from '@/lib/sos';

// Local-time constructor so assertions don't depend on the machine's timezone.
const AT = new Date(2026, 10, 23, 9, 5); // 23 Nov 2026, 09:05

describe('mapsLink', () => {
  it('rounds to 5 decimals', () => {
    expect(mapsLink(12.9715987, 77.594566)).toBe('https://maps.google.com/?q=12.97160,77.59457');
  });
  it('keeps negative coordinates', () => {
    expect(mapsLink(-33.8688, 151.2093)).toBe('https://maps.google.com/?q=-33.86880,151.20930');
  });
});

describe('formatSosTime', () => {
  it('pads hours and minutes', () => {
    expect(formatSosTime(AT)).toBe('09:05, 23 Nov');
  });
});

describe('buildSosMessage', () => {
  it('includes location, accuracy, battery and time', () => {
    const msg = buildSosMessage({
      coords: { latitude: 28.6139, longitude: 77.209, accuracy: 14.6 },
      battery: 0.423,
      at: AT,
    });
    expect(msg).toBe(
      [
        'SOS from Way-Warden: I need help.',
        'Location: https://maps.google.com/?q=28.61390,77.20900 (±15 m)',
        'Battery: 42%',
        'Sent 09:05, 23 Nov',
        "If you can't reach me, call 112.",
      ].join('\n'),
    );
  });

  it('says location is unavailable and omits unknown battery', () => {
    const msg = buildSosMessage({ coords: null, battery: null, at: AT });
    expect(msg).toContain('Location: unavailable');
    expect(msg).not.toContain('Battery');
  });

  it('omits accuracy when unknown', () => {
    const msg = buildSosMessage({
      coords: { latitude: 1, longitude: 2, accuracy: null },
      battery: 1,
      at: AT,
    });
    expect(msg).toContain('q=1.00000,2.00000\n');
    expect(msg).toContain('Battery: 100%');
  });

  it('fits in two SMS segments in the worst case', () => {
    const msg = buildSosMessage({
      coords: { latitude: -89.123456, longitude: -179.123456, accuracy: 1234 },
      battery: 1,
      at: AT,
    });
    // '±' makes it UCS-2 (70 chars/segment, 67 when split) — keep it to 3 segments max.
    expect(msg.length).toBeLessThanOrEqual(201);
  });
});

describe('buildUpdateMessage / buildSafeMessage', () => {
  it('update has location but no 112 line', () => {
    const msg = buildUpdateMessage({
      coords: { latitude: 1, longitude: 2, accuracy: 5 },
      battery: 0.1,
      at: AT,
    });
    expect(msg.split('\n')[0]).toBe('Way-Warden update: I still need help.');
    expect(msg).toContain('q=1.00000,2.00000 (±5 m)');
    expect(msg).toContain('Battery: 10%');
    expect(msg).not.toContain('112');
  });

  it('safe message is short and timestamped', () => {
    expect(buildSafeMessage(AT)).toBe(
      "Way-Warden: I'm safe now, you can stand down. Thank you.\nSent 09:05, 23 Nov",
    );
  });
});

describe('smsWentOut', () => {
  it('treats sent and unknown as delivered', () => {
    expect(['sent', 'unknown', 'cancelled', 'failed'].map((s) => smsWentOut(s as never))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});

describe('smsUrl', () => {
  it('uses ? on android and & on ios', () => {
    expect(smsUrl(['+911', '+912'], 'a b', 'android')).toBe('sms:+911,+912?body=a%20b');
    expect(smsUrl(['+911'], 'a b', 'ios')).toBe('sms:+911&body=a%20b');
  });
});

describe('withTimeout', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resolves with the value when fast enough', async () => {
    await expect(withTimeout(Promise.resolve(5), 100, 0)).resolves.toBe(5);
  });

  it('falls back on timeout', async () => {
    const p = withTimeout(new Promise<number>(() => {}), 100, -1);
    jest.advanceTimersByTime(100);
    await expect(p).resolves.toBe(-1);
  });

  it('falls back on rejection', async () => {
    await expect(withTimeout(Promise.reject(new Error('x')), 100, -1)).resolves.toBe(-1);
  });
});

describe('formatAgo', () => {
  it.each([
    [0, 'just now'],
    [59_000, 'just now'],
    [60_000, '1 min ago'],
    [59 * 60_000, '59 min ago'],
    [3 * 3_600_000 + 5, '3 h ago'],
  ])('%i ms → %s', (ms, out) => expect(formatAgo(ms)).toBe(out));
});

describe('timezone-aware times', () => {
  it('formats in the sender timezone when given an offset', () => {
    const at = new Date(Date.UTC(2026, 10, 23, 20, 0)); // 20:00 UTC = 01:30 IST next day
    expect(formatSosTime(at, -330)).toBe('01:30, 24 Nov');
    expect(formatSosTime(at, 0)).toBe('20:00, 23 Nov');
  });

  it('adds the live link before the coordinates', () => {
    const msg = buildSosMessage(
      { coords: { latitude: 1, longitude: 2, accuracy: null }, battery: null, at: AT },
      { liveUrl: 'https://x/live/abc' },
    );
    const lines = msg.split('\n');
    expect(lines[1]).toBe('Live location: https://x/live/abc');
    expect(lines[2]).toMatch(/^Location: /);
  });
});

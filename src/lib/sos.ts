/**
 * SOS helpers (pure — no device APIs, so they're unit-testable).
 * Device access lives in sos-device.ts; screen state in hooks/use-sos.ts.
 */

export const EMERGENCY_NUMBER = '112'; // India's single emergency number
export const SOS_COUNTDOWN_SECONDS = 5;

export type SosCoords = { latitude: number; longitude: number; accuracy: number | null };

export type SosSnapshot = {
  coords: SosCoords | null;
  /** 0..1, or null if unknown (web / emulator / API unavailable). */
  battery: number | null;
  at: Date;
};

export function mapsLink(lat: number, lng: number): string {
  // 5 decimals ≈ 1 m — more precision just makes the SMS longer.
  return `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

const pad = (n: number) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * 14:05, 23 Nov. Hand-rolled so it's identical on every platform.
 * Without `tzOffsetMin` it uses this machine's local time. The server passes the
 * sender's offset (Date#getTimezoneOffset: minutes UTC is ahead, IST = -330),
 * because a server in UTC would otherwise print the wrong time.
 */
export function formatSosTime(d: Date, tzOffsetMin?: number): string {
  if (tzOffsetMin == null) {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }
  const l = new Date(d.getTime() - tzOffsetMin * 60_000);
  return `${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}, ${l.getUTCDate()} ${MONTHS[l.getUTCMonth()]}`;
}

/** Optional extras for messages: the live link, and the sender's timezone (server-side). */
export type MessageOptions = { liveUrl?: string; tzOffsetMin?: number };

/** What the SMS composer reported. Android always reports 'unknown'. */
export type SmsStatus = 'sent' | 'cancelled' | 'unknown' | 'failed';

/** 'unknown' counts as delivered: Android never confirms, and assuming failure would nag. */
export const smsWentOut = (s: SmsStatus) => s === 'sent' || s === 'unknown';

export function buildSosMessage(snap: SosSnapshot, opts: MessageOptions = {}): string {
  return [
    'SOS from Way-Warden: I need help.',
    ...statusLines(snap, opts),
    `If you can't reach me, call ${EMERGENCY_NUMBER}.`,
  ].join('\n');
}

export function buildUpdateMessage(snap: SosSnapshot, opts: MessageOptions = {}): string {
  return ['Way-Warden update: I still need help.', ...statusLines(snap, opts)].join('\n');
}

export function buildSafeMessage(at: Date, opts: MessageOptions = {}): string {
  return `Way-Warden: I'm safe now, you can stand down. Thank you.\nSent ${formatSosTime(at, opts.tzOffsetMin)}`;
}

function statusLines({ coords, battery, at }: SosSnapshot, opts: MessageOptions): string[] {
  const lines: string[] = [];
  // Live link first: it stays current, the coordinates below are a snapshot.
  if (opts.liveUrl) lines.push(`Live location: ${opts.liveUrl}`);

  if (coords) {
    const acc = coords.accuracy != null ? ` (±${Math.round(coords.accuracy)} m)` : '';
    lines.push(`Location: ${mapsLink(coords.latitude, coords.longitude)}${acc}`);
  } else {
    lines.push('Location: unavailable (GPS off or permission denied)');
  }

  if (battery != null && battery >= 0) {
    lines.push(`Battery: ${Math.round(battery * 100)}%`);
  }

  lines.push(`Sent ${formatSosTime(at, opts.tzOffsetMin)}`);
  return lines;
}

/**
 * `sms:` URL used when the native SMS composer isn't available (e.g. mobile web).
 * iOS separates the body with `&`, everything else with `?`.
 */
export function smsUrl(numbers: string[], body: string, os: string): string {
  const sep = os === 'ios' ? '&' : '?';
  return `sms:${numbers.join(',')}${sep}body=${encodeURIComponent(body)}`;
}

/** Resolves to `fallback` if `promise` doesn't settle (or rejects) within `ms`. */
export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

/** "just now", "4 min ago", "2 h ago" — for the live page's freshness label. */
export function formatAgo(ms: number): string {
  if (ms < 60_000) return 'just now';
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return `${h} h ago`;
}

/**
 * Sliding-window rate limiting. MemoryRateLimiter here (one process only);
 * RedisRateLimiter in redis-stores.ts is the shared one for production. Both
 * follow the same contract (server/testing/store-contracts.ts).
 */

export type Rule = { key: string; limit: number; windowMs: number };

export type Verdict = { ok: true } | { ok: false; retryAfterSec: number };

export interface RateLimiter {
  /**
   * All-or-nothing: if every rule has room, records one hit against each and
   * allows; otherwise records nothing and reports the longest wait.
   */
  take(rules: Rule[], now: number): Promise<Verdict>;
}

export class MemoryRateLimiter implements RateLimiter {
  private hits = new Map<string, number[]>();
  private lastSweep = 0;

  async take(rules: Rule[], now: number): Promise<Verdict> {
    this.sweep(now);
    let waitMs = 0;
    const live = rules.map((r) => {
      const recent = (this.hits.get(r.key) ?? []).filter((t) => t > now - r.windowMs);
      if (recent.length >= r.limit) {
        // Room opens when the oldest hit that keeps us at the limit leaves the window.
        const oldest = recent[recent.length - r.limit];
        waitMs = Math.max(waitMs, oldest + r.windowMs - now);
      }
      return recent;
    });
    if (waitMs > 0) return { ok: false, retryAfterSec: Math.max(1, Math.ceil(waitMs / 1000)) };
    rules.forEach((r, i) => this.hits.set(r.key, [...live[i], now]));
    return { ok: true };
  }

  /** Drops keys with no hits in the last day so memory stays bounded. */
  private sweep(now: number) {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [key, times] of this.hits) {
      if (!times.some((t) => t > now - DAY)) this.hits.delete(key);
    }
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Limits. Starting an SOS must keep working for someone in real trouble who retries,
 * and Indian mobile carriers put many users behind one IP (CGNAT), so the per-IP
 * cap is loose. The tight cap is per *recipient*: it's what stops this endpoint
 * being used to flood someone's phone with texts.
 *
 * A refused start is not a refused SOS — the app falls back to the phone's own
 * SMS composer.
 */
export const LIMITS = {
  startPerIp: [
    { limit: 20, windowMs: HOUR },
    { limit: 60, windowMs: DAY },
  ],
  startPerRecipient: [
    { limit: 5, windowMs: HOUR },
    { limit: 15, windowMs: DAY },
  ],
  // The app posts at most every 20 s (30 per 10 min) plus manual updates.
  locationPerSession: [{ limit: 60, windowMs: 10 * MINUTE }],
} as const;

/** One rule per window for a key prefix, e.g. rulesFor('ip:1.2.3.4', LIMITS.startPerIp). */
export const rulesFor = (key: string, windows: readonly { limit: number; windowMs: number }[]): Rule[] =>
  windows.map((w) => ({ key: `${key}|${w.windowMs}`, ...w }));

/**
 * Normalizes a client IP for use as a limit key. IPv6 clients usually control a
 * whole /64, so they're keyed by that prefix rather than the full address.
 */
export function ipKey(ip: string | null | undefined): string {
  const raw = (ip ?? '').trim().toLowerCase();
  if (!raw) return 'unknown';
  if (!raw.includes(':')) return raw;
  const v4mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(raw);
  if (v4mapped) return v4mapped[1];
  const [head, tail] = raw.split('::');
  const h = head ? head.split(':') : [];
  const t = tail != null && tail !== '' ? tail.split(':') : [];
  const groups = tail != null ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h;
  return groups
    .slice(0, 4)
    .map((g) => (parseInt(g, 16) || 0).toString(16))
    .join(':') + '::/64';
}

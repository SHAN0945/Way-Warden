/**
 * SOS server logic, independent of HTTP so it can be unit-tested.
 * API route files only parse requests and map results to responses.
 */
import { buildSafeMessage, buildSosMessage } from '@/lib/sos';
import { randomId, safeEqual } from '@/server/ids';
import { ipKey, LIMITS, rulesFor, type RateLimiter } from '@/server/rate-limit';
import {
  MAX_TRAIL,
  SESSION_TTL_MS,
  type LocationFix,
  type SessionStore,
  type SosSession,
} from '@/server/session-store';
import type { SmsProvider } from '@/server/sms-provider';
import type { LocationInput, SosStartInput } from '@/server/validate';

export type Deps = { store: SessionStore; sms: SmsProvider; limiter: RateLimiter; now: () => number };

export type Fail =
  | { ok: false; status: 404 | 410; error: string }
  | { ok: false; status: 429; error: string; retryAfterSec: number };

const tooMany = (retryAfterSec: number): Fail => ({
  ok: false,
  status: 429,
  error: 'too many requests',
  retryAfterSec,
});

export const liveUrlFor = (origin: string, id: string) => `${origin.replace(/\/$/, '')}/live/${id}`;

const isExpired = (s: SosSession, now: number) => now - s.startedAt > SESSION_TTL_MS;
const isClosed = (s: SosSession, now: number) => s.endedAt != null || isExpired(s, now);
const ended = (): Fail => ({ ok: false, status: 410, error: 'this SOS has ended' });

export async function startSos(deps: Deps, input: SosStartInput, origin: string, clientIp: string | null) {
  const now = deps.now();
  // Checked before anything is stored or texted. The per-recipient cap is what
  // stops this endpoint being used to flood someone's phone.
  const verdict = await deps.limiter.take(
    [
      ...rulesFor(`start:ip:${ipKey(clientIp)}`, LIMITS.startPerIp),
      ...input.contacts.flatMap((c) => rulesFor(`start:to:${c.phone}`, LIMITS.startPerRecipient)),
    ],
    now,
  );
  if (!verdict.ok) return tooMany(verdict.retryAfterSec);

  const session: SosSession = {
    id: randomId(),
    updateToken: randomId(24),
    startedAt: now,
    endedAt: null,
    contacts: input.contacts,
    battery: input.battery,
    tzOffsetMin: input.tzOffsetMin,
    trail: input.location ? [{ ...input.location, at: now }] : [],
  };
  await deps.store.create(session, now);

  const liveUrl = liveUrlFor(origin, session.id);
  const message = buildSosMessage(
    { coords: input.location, battery: input.battery, at: new Date(now) },
    { liveUrl, tzOffsetMin: input.tzOffsetMin ?? undefined },
  );
  const sms = await deps.sms.send(
    input.contacts.map((c) => c.phone),
    message,
  );

  return {
    ok: true as const,
    sessionId: session.id,
    updateToken: session.updateToken,
    liveUrl,
    // The app shows this text in the SMS composer when the server couldn't deliver.
    message,
    smsDelivered: sms.delivered,
  };
}

/** Loads a session the caller is allowed to modify. */
async function authorize(deps: Deps, id: string, token: string | null): Promise<SosSession | Fail> {
  const s = await deps.store.get(id, deps.now());
  // Same 404 for "no such session" and "wrong token": don't confirm which ids exist.
  if (!s || !token || !safeEqual(token, s.updateToken)) {
    return { ok: false, status: 404, error: 'not found' };
  }
  if (isClosed(s, deps.now())) return ended();
  return s;
}

export async function addLocation(deps: Deps, id: string, token: string | null, input: LocationInput) {
  const s = await authorize(deps, id, token);
  if ('ok' in s) return s;
  // Counted per session and only after auth, so someone holding just the public
  // link can't use up the owner's budget.
  const verdict = await deps.limiter.take(rulesFor(`loc:${s.id}`, LIMITS.locationPerSession), deps.now());
  if (!verdict.ok) return tooMany(verdict.retryAfterSec);
  const now = deps.now();
  const fix: LocationFix = { ...input.location, at: now };
  // Re-checked inside the atomic update: an "I'm safe" may have landed since
  // authorize(), and a late write must never bring the location back.
  let closed = false;
  const saved = await deps.store.update(s.id, now, (cur) => {
    closed = isClosed(cur, now);
    if (closed) return null;
    return {
      ...cur,
      trail: [...cur.trail, fix].slice(-MAX_TRAIL),
      battery: input.battery ?? cur.battery,
    };
  });
  if (!saved || closed) return ended();
  return { ok: true as const, points: saved.trail.length };
}

/**
 * notify=false: the app already texted contacts itself (or is retrying an end that
 * failed while offline), so only close the link.
 */
export async function endSos(deps: Deps, id: string, token: string | null, { notify = true } = {}) {
  const s = await authorize(deps, id, token);
  if ('ok' in s) return s;
  const now = deps.now();
  // Atomic, so two concurrent "I'm safe" calls can't both text contacts.
  let closed = false;
  const saved = await deps.store.update(s.id, now, (cur) => {
    closed = isClosed(cur, now);
    return closed ? null : { ...cur, endedAt: now };
  });
  if (!saved || closed) return ended();

  const message = buildSafeMessage(new Date(now), { tzOffsetMin: s.tzOffsetMin ?? undefined });
  if (!notify) return { ok: true as const, message, smsDelivered: false };
  const sms = await deps.sms.send(
    s.contacts.map((c) => c.phone),
    message,
  );
  return { ok: true as const, message, smsDelivered: sms.delivered };
}

export type PublicView =
  | {
      status: 'active';
      startedAt: number;
      battery: number | null;
      latest: LocationFix | null;
      trail: LocationFix[];
    }
  | { status: 'ended'; startedAt: number; endedAt: number }
  | { status: 'expired'; startedAt: number };

/**
 * What the live page shows. Anyone holding the link can read this, so location
 * is only exposed while the SOS is active — never after "I'm safe" or expiry.
 * Contact numbers and the update token are never included.
 */
export async function getPublicView(deps: Deps, id: string): Promise<PublicView | null> {
  const s = await deps.store.get(id, deps.now());
  if (!s) return null;
  if (s.endedAt != null) return { status: 'ended', startedAt: s.startedAt, endedAt: s.endedAt };
  if (isExpired(s, deps.now())) return { status: 'expired', startedAt: s.startedAt };
  return {
    status: 'active',
    startedAt: s.startedAt,
    battery: s.battery,
    latest: s.trail.at(-1) ?? null,
    trail: s.trail,
  };
}

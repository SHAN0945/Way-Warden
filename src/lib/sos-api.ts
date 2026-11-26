/**
 * Client for the SOS API (src/app/api/sos…). Relative URLs: on web they hit the
 * same origin; on native, Expo resolves them against the dev server in
 * development and against the expo-router `origin` (app.json) in production.
 *
 * Every call fails soft (null / 'error') — the caller falls back to the phone's
 * SMS composer, so a dead network never blocks an SOS.
 */
import type { SosSnapshot } from '@/lib/sos';

export type ServerSession = {
  id: string;
  token: string;
  liveUrl: string;
  /** The server texted contacts itself (real SMS provider). Absent in old saved state. */
  serverSms?: boolean;
};

const TIMEOUT_MS = 8000;

/** fetch with a timeout; null on network failure. */
export async function apiCall(path: string, init: RequestInit & { token?: string } = {}): Promise<Response | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(path, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      },
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const tzOffsetMin = () => new Date().getTimezoneOffset();

export async function startServerSos(
  contacts: { name: string; phone: string }[],
  snap: SosSnapshot,
): Promise<{ session: ServerSession; message: string; smsDelivered: boolean } | null> {
  const res = await apiCall('/api/sos', {
    method: 'POST',
    body: JSON.stringify({
      contacts,
      location: snap.coords,
      battery: snap.battery,
      tzOffsetMin: tzOffsetMin(),
    }),
  });
  if (!res || res.status !== 201) return null;
  try {
    const data = await res.json();
    return {
      session: {
        id: data.sessionId,
        token: data.updateToken,
        liveUrl: data.liveUrl,
        serverSms: !!data.smsDelivered,
      },
      message: data.message,
      smsDelivered: !!data.smsDelivered,
    };
  } catch {
    return null;
  }
}

/** 'gone' = the server no longer accepts updates (ended/expired/unknown) — stop tracking. */
export async function postLocation(
  session: ServerSession,
  snap: Pick<SosSnapshot, 'coords' | 'battery'>,
): Promise<'ok' | 'gone' | 'error'> {
  if (!snap.coords) return 'error';
  const res = await apiCall(`/api/sos/${encodeURIComponent(session.id)}/location`, {
    method: 'POST',
    token: session.token,
    body: JSON.stringify({ location: snap.coords, battery: snap.battery }),
  });
  if (!res) return 'error';
  if (res.ok) return 'ok';
  return res.status === 404 || res.status === 410 ? 'gone' : 'error';
}

/**
 * Closes the live link. notify=false when the app texts contacts itself.
 * 'gone' = already ended/expired (treat as done); null = couldn't reach the server.
 */
export async function endServerSos(
  session: ServerSession,
  { notify = true }: { notify?: boolean } = {},
): Promise<{ message: string; smsDelivered: boolean } | 'gone' | null> {
  const res = await apiCall(`/api/sos/${encodeURIComponent(session.id)}/end`, {
    method: 'POST',
    token: session.token,
    body: JSON.stringify({ notify }),
  });
  if (!res) return null;
  if (res.status === 404 || res.status === 410) return 'gone';
  if (!res.ok) return null;
  try {
    const data = await res.json();
    return { message: data.message, smsDelivered: !!data.smsDelivered };
  } catch {
    return null;
  }
}

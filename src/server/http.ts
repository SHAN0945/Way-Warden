/** Small helpers shared by the +api route files. */
import { getBackend } from '@/server/backend';
import type { IncidentDeps, RateLimited } from '@/server/incident-service';
import type { Deps, Fail } from '@/server/sos-service';
import { getSmsProvider } from '@/server/sms-provider';

export const deps = (): Deps => {
  const b = getBackend();
  return { store: b.sessions, sms: getSmsProvider(), limiter: b.limiter, now: Date.now };
};

export const incidentDeps = (): IncidentDeps => {
  const b = getBackend();
  return { incidents: b.incidents, limiter: b.limiter, now: Date.now, reporterSalt: b.reporterSalt };
};

const NO_STORE = { 'Cache-Control': 'no-store' };

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { ...NO_STORE, ...headers } });

export const fail = (status: number, error: string) => json({ error }, status);

/** Maps a service failure to a response, with Retry-After on 429. */
export const failWith = (f: Fail | RateLimited) =>
  f.status === 429
    ? json({ error: f.error, retryAfterSec: f.retryAfterSec }, 429, { 'Retry-After': String(f.retryAfterSec) })
    : fail(f.status, f.error);

/**
 * Client IP. EAS Hosting sets X-Real-IP on every request; the local dev server
 * doesn't, so it's null there (all local callers share one limit bucket).
 */
export const clientIp = (request: Request) => request.headers.get('x-real-ip');

/** Parses a JSON body, or returns null for malformed / oversized input. */
export async function readJson(request: Request, maxBytes = 8_000): Promise<unknown | null> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function bearerToken(request: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return m ? m[1] : null;
}

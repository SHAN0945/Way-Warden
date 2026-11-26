/**
 * POST /api/sos — start an SOS: stores the session and texts contacts a live link.
 *
 * Rate-limited per client IP and per recipient number (see server/rate-limit.ts);
 * a 429 makes the app fall back to the phone's own SMS composer.
 *
 * SECURITY: there is still no device auth — anyone can call this with any numbers.
 * The per-recipient cap bounds the damage, but before a real SMS provider is
 * enabled the limiter needs shared storage (EAS Hosting is serverless) and the
 * caller should be verified (e.g. phone-number OTP or App Attest / Play Integrity).
 */
import { clientIp, deps, fail, failWith, json, readJson } from '@/server/http';
import { startSos } from '@/server/sos-service';
import { parseSosStart } from '@/server/validate';

export async function POST(request: Request) {
  const body = await readJson(request);
  if (body == null) return fail(400, 'invalid JSON body');
  const parsed = parseSosStart(body);
  if (!parsed.ok) return fail(400, parsed.error);

  const result = await startSos(deps(), parsed.value, new URL(request.url).origin, clientIp(request));
  return result.ok ? json(result, 201) : failWith(result);
}

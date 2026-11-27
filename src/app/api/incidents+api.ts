/**
 * POST /api/incidents {category, location} — report one at your location.
 * (Nearby lookup is POST /api/incidents/nearby.)
 *
 * Reports are category-only and stored at ~110 m precision. Rate-limited per IP.
 * SECURITY: like /api/sos there's no device auth yet, so one person can still post
 * up to the per-IP limit; reports from the same IP don't raise the count.
 */
import { clientIp, fail, failWith, incidentDeps, json, readJson } from '@/server/http';
import { reportIncident } from '@/server/incident-service';
import { parseIncidentReport } from '@/server/validate';

export async function POST(request: Request) {
  const body = await readJson(request, 2_000);
  if (body == null) return fail(400, 'invalid JSON body');
  const parsed = parseIncidentReport(body);
  if (!parsed.ok) return fail(400, parsed.error);
  const result = await reportIncident(incidentDeps(), parsed.value, clientIp(request));
  return result.ok ? json(result, result.merged ? 200 : 201) : failWith(result);
}

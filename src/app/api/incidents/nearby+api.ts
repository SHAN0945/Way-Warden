/**
 * POST /api/incidents/nearby {location, radius?} — active incident reports nearby.
 *
 * POST, not GET with ?lat=&lng=: query strings land in access logs, and the app
 * promises your location is only used for the lookup. The app also rounds it to
 * ~110 m before sending.
 */
import { clientIp, fail, failWith, incidentDeps, json, readJson } from '@/server/http';
import { nearbyIncidents } from '@/server/incident-service';
import { parseNearbyRequest } from '@/server/validate';

export async function POST(request: Request) {
  const body = await readJson(request, 1_000);
  if (body == null) return fail(400, 'invalid JSON body');
  const parsed = parseNearbyRequest(body);
  if (!parsed.ok) return fail(400, parsed.error);
  const result = await nearbyIncidents(incidentDeps(), parsed.value.center, parsed.value.radiusM, clientIp(request));
  return result.ok ? json(result) : failWith(result);
}

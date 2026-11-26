/** POST /api/sos/:id/location — owner adds a location fix (Bearer update token). */
import { bearerToken, deps, fail, failWith, json, readJson } from '@/server/http';
import { addLocation } from '@/server/sos-service';
import { parseLocationUpdate } from '@/server/validate';

export async function POST(request: Request, { id }: Record<string, string>) {
  const body = await readJson(request);
  if (body == null) return fail(400, 'invalid JSON body');
  const parsed = parseLocationUpdate(body);
  if (!parsed.ok) return fail(400, parsed.error);

  const result = await addLocation(deps(), id, bearerToken(request), parsed.value);
  return result.ok ? json(result) : failWith(result);
}

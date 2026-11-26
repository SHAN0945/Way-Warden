/**
 * POST /api/sos/:id/end — owner says "I'm safe": hides location and, unless the
 * body says {"notify": false}, texts contacts.
 */
import { bearerToken, deps, failWith, json, readJson } from '@/server/http';
import { endSos } from '@/server/sos-service';

export async function POST(request: Request, { id }: Record<string, string>) {
  // Body is optional; anything other than an explicit false means notify.
  const body = await readJson(request, 1_000);
  const notify = !(body && typeof body === 'object' && (body as { notify?: unknown }).notify === false);
  const result = await endSos(deps(), id, bearerToken(request), { notify });
  return result.ok ? json(result) : failWith(result);
}

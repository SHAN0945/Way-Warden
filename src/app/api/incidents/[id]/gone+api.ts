/**
 * POST /api/incidents/:id/gone — "no longer there". Cleared once enough distinct
 * people agree (see GONE_VOTES_TO_CLEAR), or straight away if the only reporter
 * withdraws it. Rate-limited per IP; votes from one IP count once.
 */
import { clientIp, fail, failWith, incidentDeps, json } from '@/server/http';
import { voteGone } from '@/server/incident-service';

export async function POST(request: Request, { id }: Record<string, string>) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id ?? '')) return fail(404, 'not found');
  const result = await voteGone(incidentDeps(), id, clientIp(request));
  return result.ok ? json(result) : failWith(result);
}

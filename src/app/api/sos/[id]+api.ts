/** GET /api/sos/:id — public live view (the id is the capability). */
import { deps, fail, json } from '@/server/http';
import { getPublicView } from '@/server/sos-service';

export async function GET(_request: Request, { id }: Record<string, string>) {
  const view = await getPublicView(deps(), id);
  return view ? json(view) : fail(404, 'not found');
}

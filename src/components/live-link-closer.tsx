/**
 * Finishes closing a live link whose "I'm safe" couldn't reach the server, so the
 * link stops showing the user's location as soon as they're back online.
 * Contacts were already texted, so this never notifies again. Renders nothing.
 */
import { useEffect } from 'react';

import { endServerSos } from '@/lib/sos-api';
import { useSosStore } from '@/stores/sos-store';

export const RETRY_END_MS = 30_000;

export function LiveLinkCloser() {
  const pendingId = useSosStore((s) => s.pendingEnd?.id ?? null);

  useEffect(() => {
    if (!pendingId) return;
    let stopped = false;
    let busy = false;

    const attempt = async () => {
      const session = useSosStore.getState().pendingEnd;
      if (stopped || busy || !session) return;
      busy = true;
      const r = await endServerSos(session, { notify: false });
      busy = false;
      // Closed now, or already closed/expired — either way, done.
      if (r !== null && useSosStore.getState().pendingEnd?.id === session.id) {
        useSosStore.getState().setPendingEnd(null);
      }
    };

    attempt();
    const t = setInterval(attempt, RETRY_END_MS);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [pendingId]);

  return null;
}

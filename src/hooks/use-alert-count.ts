import { annotate } from '@/lib/incidents';
import { useIncidentsStore } from '@/stores/incidents-store';

/** How many nearby incidents are close / ahead right now — for the tab badge. */
export function useAlertCount(): number {
  const here = useIncidentsStore((s) => s.here);
  const heading = useIncidentsStore((s) => s.heading);
  const incidents = useIncidentsStore((s) => s.incidents);
  const enabled = useIncidentsStore((s) => s.alertsEnabled);
  if (!enabled || !here) return 0;
  return annotate(incidents, here, heading).filter((i) => i.alert).length;
}

/** Web has no background location. Same API as background-location.ts. */
import type { BackgroundIssue } from '@/stores/incidents-store';

export type BackgroundMode = 'sos' | 'alerts';

export async function syncBackgroundLocation(mode: BackgroundMode | null): Promise<BackgroundIssue | null> {
  return mode ? 'unsupported' : null;
}

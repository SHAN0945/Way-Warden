/** Web: no background task, so no incident notifications. Same API as notify.ts. */
import type { Incident, Point } from '@/lib/incidents';

export const ALERT_CHANNEL_ID = 'incident-alerts';
export type AlertNotificationData = { kind: 'incident'; incidentId: string };

export function configureNotifications() {}
export async function requestNotificationPermission() {
  return false;
}
export async function hasNotificationPermission() {
  return false;
}
export async function notifyIncident(_incident: Incident, _here: Point, _heading: number | null) {}

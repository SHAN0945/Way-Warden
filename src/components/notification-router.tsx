/**
 * Opens the Alerts tab when an incident notification is tapped — including the
 * tap that launched the app. Renders nothing.
 */
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

const isIncident = (r: Notifications.NotificationResponse | null | undefined) =>
  r?.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER &&
  (r.notification.request.content.data as { kind?: unknown } | undefined)?.kind === 'incident';

export function NotificationRouter() {
  const last = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!isIncident(last)) return;
    router.navigate('/alerts');
    // So a later remount (or relaunch) doesn't navigate again for the same tap.
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }, [last]);

  return null;
}

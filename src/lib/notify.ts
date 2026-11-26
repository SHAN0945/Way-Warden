/**
 * Local notifications for nearby incidents while the app is in the background.
 * Local, not server push: the phone already knows where it is, so the server
 * never has to track anyone's location to warn them.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { annotate, describeIncident, type Incident, type Point } from '@/lib/incidents';

export const ALERT_CHANNEL_ID = 'incident-alerts';

/** Data attached to an incident notification; a tap on it opens the Alerts tab. */
export type AlertNotificationData = { kind: 'incident'; incidentId: string };

let handlerSet = false;

/** Call once at startup (module scope is fine). Shows notifications even when foregrounded. */
export function configureNotifications() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true, // on Android, false would also suppress the heads-up banner
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  // Android 13+ won't show the permission prompt until a channel exists.
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL_ID, {
    name: 'Nearby incident alerts',
    description: 'Incidents other people reported near you, while Way-Warden is in the background.',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 150, 250],
  });
}

const isGranted = (p: Notifications.NotificationPermissionsStatus) =>
  p.granted || p.ios?.status === IosAuthorizationStatus.PROVISIONAL;

/** Asks if needed. Never throws. */
export async function requestNotificationPermission(): Promise<boolean> {
  try {
    await ensureChannel();
    const current = await Notifications.getPermissionsAsync();
    if (isGranted(current)) return true;
    if (!current.canAskAgain) return false;
    return isGranted(
      await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } }),
    );
  } catch {
    return false;
  }
}

export async function hasNotificationPermission(): Promise<boolean> {
  try {
    return isGranted(await Notifications.getPermissionsAsync());
  } catch {
    return false;
  }
}

/** Presents an incident notification now. Never throws. */
export async function notifyIncident(incident: Incident, here: Point, heading: number | null): Promise<void> {
  const [annotated] = annotate([incident], here, heading);
  const data: AlertNotificationData = { kind: 'incident', incidentId: incident.id };
  try {
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Reported nearby',
        body: `${describeIncident(annotated)}. Open Way-Warden for details.`,
        data,
      },
      // Immediate delivery; on Android, on our high-importance channel.
      trigger: Platform.OS === 'android' ? { channelId: ALERT_CHANNEL_ID } : null,
    });
  } catch {
    // Nothing useful to do from the background; the in-app list still has it.
  }
}

/**
 * Starts / stops the one background location task. Two modes:
 * - 'sos': an SOS live link is active — high accuracy, frequent.
 * - 'alerts': background incident alerts are on — balanced accuracy.
 * The task itself (tasks/background-location.ts) handles both jobs whichever
 * mode started it; the mode only sets accuracy, cadence and the Android
 * foreground-service notification.
 *
 * Never prompts for permission: the Alerts tab asks when you opt in, and an SOS
 * must never be held up by a settings screen (Android 11+ sends you to Settings
 * for "Allow all the time").
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { BACKGROUND_LOCATION_TASK, BG_MIN_POST_INTERVAL_MS } from '@/lib/background-fixes';
import { hasNotificationPermission } from '@/lib/notify';
import type { BackgroundIssue } from '@/stores/incidents-store';

export type BackgroundMode = 'sos' | 'alerts';

const NOTIFICATION_COLOR = '#D92D20';

const OPTIONS: Record<BackgroundMode, Location.LocationTaskOptions> = {
  sos: {
    accuracy: Location.Accuracy.High,
    timeInterval: BG_MIN_POST_INTERVAL_MS,
    distanceInterval: 25,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Sharing your live location',
      notificationBody: 'Your emergency contacts can see where you are until you tap "I\'m safe".',
      notificationColor: NOTIFICATION_COLOR,
    },
  },
  alerts: {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 30_000,
    distanceInterval: 50,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Watching for incidents nearby',
      notificationBody: 'Way-Warden warns you about reports near you. Turn this off in the Alerts tab.',
      notificationColor: NOTIFICATION_COLOR,
    },
  },
};

/** Mode the task was started with in this process (unknown after a relaunch). */
let running: BackgroundMode | null = null;

async function stop() {
  running = null;
  if (await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false)) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  }
}

/**
 * Makes the task match `mode` (null = off). Returns why it couldn't run, if so.
 * Never throws.
 */
export async function syncBackgroundLocation(mode: BackgroundMode | null): Promise<BackgroundIssue | null> {
  try {
    if (!mode) {
      await stop();
      return null;
    }
    if (!(await TaskManager.isAvailableAsync())) return 'unsupported';
    const bg = await Location.getBackgroundPermissionsAsync();
    const notifyOk = mode === 'sos' || (await hasNotificationPermission());
    if (bg.status !== 'granted' || !notifyOk) {
      await stop();
      return 'permission';
    }
    const started = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (started && running === mode) return null;
    if (started) await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, OPTIONS[mode]);
    running = mode;
    return null;
  } catch {
    running = null;
    return 'unsupported';
  }
}

/**
 * Registers the background location task. Imported for its side effect at the
 * top of the root layout: when iOS/Android relaunches the app in the background
 * no screen mounts, so the task must be defined at module load (per the
 * expo-task-manager docs for Expo Router projects).
 */
import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState } from 'react-native';

import { BACKGROUND_LOCATION_TASK, handleBackgroundFixes } from '@/lib/background-fixes';
import { configureNotifications } from '@/lib/notify';

configureNotifications();

if (!TaskManager.isTaskDefined(BACKGROUND_LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: LocationObject[] }>(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    if (error || !data?.locations) return;
    try {
      await handleBackgroundFixes(data.locations, { appActive: AppState.currentState === 'active' });
    } catch {
      // Never let one bad batch kill the task; the next fix tries again.
    }
  });
}

import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { BACKGROUND_LOCATION_TASK } from '@/lib/background-fixes';
import { syncBackgroundLocation } from '@/lib/background-location';
import { hasNotificationPermission } from '@/lib/notify';

jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/notify', () => ({ hasNotificationPermission: jest.fn() }));
jest.mock('expo-task-manager', () => ({ isAvailableAsync: jest.fn() }));
jest.mock('expo-location', () => {
  let started = false;
  return {
    Accuracy: { Balanced: 3, High: 4 },
    getBackgroundPermissionsAsync: jest.fn(),
    hasStartedLocationUpdatesAsync: jest.fn(async () => started),
    startLocationUpdatesAsync: jest.fn(async () => {
      started = true;
    }),
    stopLocationUpdatesAsync: jest.fn(async () => {
      started = false;
    }),
  };
});

const L = jest.mocked(Location);
const mockAvailable = jest.mocked(TaskManager.isAvailableAsync);
const mockNotifyPerm = jest.mocked(hasNotificationPermission);

beforeEach(async () => {
  mockAvailable.mockResolvedValue(true);
  L.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
  mockNotifyPerm.mockResolvedValue(true);
  await syncBackgroundLocation(null); // reset to stopped
  jest.clearAllMocks();
  mockAvailable.mockResolvedValue(true);
  L.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
  mockNotifyPerm.mockResolvedValue(true);
});

it('starts in the requested mode, and does not restart for the same mode', async () => {
  expect(await syncBackgroundLocation('alerts')).toBeNull();
  expect(L.startLocationUpdatesAsync).toHaveBeenCalledWith(
    BACKGROUND_LOCATION_TASK,
    expect.objectContaining({ accuracy: 3, foregroundService: expect.objectContaining({ notificationTitle: expect.any(String) }) }),
  );
  await syncBackgroundLocation('alerts');
  expect(L.startLocationUpdatesAsync).toHaveBeenCalledTimes(1);
});

it('switching to SOS restarts with high accuracy; null stops', async () => {
  await syncBackgroundLocation('alerts');
  await syncBackgroundLocation('sos');
  expect(L.stopLocationUpdatesAsync).toHaveBeenCalledTimes(1);
  expect(L.startLocationUpdatesAsync).toHaveBeenLastCalledWith(BACKGROUND_LOCATION_TASK, expect.objectContaining({ accuracy: 4 }));
  expect(await syncBackgroundLocation(null)).toBeNull();
  expect(L.stopLocationUpdatesAsync).toHaveBeenCalledTimes(2);
});

it('reports a permission issue (and stops) without "Always" location', async () => {
  await syncBackgroundLocation('alerts');
  L.getBackgroundPermissionsAsync.mockResolvedValue({ status: 'denied' } as never);
  expect(await syncBackgroundLocation('alerts')).toBe('permission');
  expect(L.stopLocationUpdatesAsync).toHaveBeenCalled();
});

it('alerts also need notification permission; SOS does not', async () => {
  mockNotifyPerm.mockResolvedValue(false);
  expect(await syncBackgroundLocation('alerts')).toBe('permission');
  expect(await syncBackgroundLocation('sos')).toBeNull();
  expect(L.startLocationUpdatesAsync).toHaveBeenCalledTimes(1);
});

it('is unsupported where background tasks are unavailable (Expo Go) or start fails', async () => {
  mockAvailable.mockResolvedValue(false);
  expect(await syncBackgroundLocation('alerts')).toBe('unsupported');
  mockAvailable.mockResolvedValue(true);
  L.startLocationUpdatesAsync.mockRejectedValueOnce(new Error('nope'));
  expect(await syncBackgroundLocation('alerts')).toBe('unsupported');
});

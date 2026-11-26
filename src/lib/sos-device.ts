/**
 * Device side of SOS: location, battery, SMS composer, phone dialer.
 * Every call degrades gracefully — an SOS must never throw because one sensor failed.
 */
import * as Battery from 'expo-battery';
import * as Location from 'expo-location';
import * as SMS from 'expo-sms';
import { Linking, Platform } from 'react-native';

import {
  EMERGENCY_NUMBER,
  smsUrl,
  withTimeout,
  type SmsStatus,
  type SosCoords,
  type SosSnapshot,
} from '@/lib/sos';

const FIX_TIMEOUT_MS = 8000;

async function getCoords(): Promise<SosCoords | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;

    const fresh = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      FIX_TIMEOUT_MS,
      null,
    );
    // Indoors a fresh fix can take ages; a recent cached one beats nothing.
    const pos = fresh ?? (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 }));
    if (!pos) return null;
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? null,
    };
  } catch {
    return null;
  }
}

export async function getBattery(): Promise<number | null> {
  try {
    if (!(await Battery.isAvailableAsync())) return null;
    const level = await Battery.getBatteryLevelAsync();
    return level >= 0 ? level : null; // -1 = unknown (simulators)
  } catch {
    return null;
  }
}

export async function captureSnapshot(): Promise<SosSnapshot> {
  const [coords, battery] = await Promise.all([getCoords(), getBattery()]);
  return { coords, battery, at: new Date() };
}

/**
 * Opens the SMS composer pre-filled for all contacts. Without a backend the user
 * still has to tap Send — server-side SMS (once contacts sync to the API) removes that step.
 */
export async function sendSosSms(numbers: string[], message: string): Promise<SmsStatus> {
  try {
    if (await SMS.isAvailableAsync()) {
      const { result } = await SMS.sendSMSAsync(numbers, message);
      return result;
    }
    await Linking.openURL(smsUrl(numbers, message, Platform.OS));
    return 'unknown';
  } catch {
    return 'failed';
  }
}

export async function callEmergencyNumber(): Promise<boolean> {
  try {
    await Linking.openURL(`tel:${EMERGENCY_NUMBER}`);
    return true;
  } catch {
    return false;
  }
}

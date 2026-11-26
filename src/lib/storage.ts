/**
 * Key-value storage used by persisted stores.
 * Native (iOS/Android): encrypted via expo-secure-store (Keychain / Keystore).
 * Web: see storage.web.ts (localStorage) — Metro picks that file automatically on web.
 */
import * as SecureStore from 'expo-secure-store';
import type { StateStorage } from 'zustand/middleware';

// iOS: the default (WHEN_UNLOCKED) can't be read while the phone is locked, which
// is exactly when the background location task runs (live SOS link, nearby
// alerts). AFTER_FIRST_UNLOCK stays encrypted until the first unlock after a
// restart. Passing it on every write also upgrades entries saved with the old
// default the next time each store saves.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export const appStorage: StateStorage = {
  getItem: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
  removeItem: (key) => SecureStore.deleteItemAsync(key, OPTIONS),
};

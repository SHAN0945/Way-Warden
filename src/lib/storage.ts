/**
 * Key-value storage used by persisted stores.
 * Native (iOS/Android): encrypted via expo-secure-store (Keychain / Keystore).
 * Web: see storage.web.ts (localStorage) — Metro picks that file automatically on web.
 */
import * as SecureStore from 'expo-secure-store';
import type { StateStorage } from 'zustand/middleware';

export const appStorage: StateStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

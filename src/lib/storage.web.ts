/**
 * Web fallback for appStorage. localStorage is NOT encrypted — fine for the
 * browser demo, but real users run the native build, which uses SecureStore.
 */
import type { StateStorage } from 'zustand/middleware';

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback; // private mode / blocked storage
  }
}

export const appStorage: StateStorage = {
  getItem: (key) => safe(() => window.localStorage.getItem(key), null),
  setItem: (key, value) => safe(() => window.localStorage.setItem(key, value), undefined),
  removeItem: (key) => safe(() => window.localStorage.removeItem(key), undefined),
};

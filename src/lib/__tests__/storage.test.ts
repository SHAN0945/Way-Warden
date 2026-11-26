import * as SecureStore from 'expo-secure-store';

import { appStorage } from '@/lib/storage';

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

it('uses AFTER_FIRST_UNLOCK so the background task can read stores while the phone is locked', async () => {
  const opts = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
  await appStorage.setItem('k', 'v');
  await appStorage.getItem('k');
  await appStorage.removeItem('k');
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('k', 'v', opts);
  expect(SecureStore.getItemAsync).toHaveBeenCalledWith('k', opts);
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('k', opts);
});

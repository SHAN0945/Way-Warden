import { render, screen, userEvent } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import { Linking } from 'react-native';

import { CrashScreen } from '@/components/crash-screen';

jest.mock('expo-splash-screen', () => ({ hideAsync: jest.fn().mockResolvedValue(undefined) }));

it('still offers the emergency call, can retry, and gets out from behind the splash', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  const retry = jest.fn();
  const user = userEvent.setup();
  await render(<CrashScreen error={new Error('boom')} retry={retry} />);

  expect(screen.getByText('Something went wrong')).toBeOnTheScreen();
  expect(SplashScreen.hideAsync).toHaveBeenCalled();

  await user.press(screen.getByRole('button', { name: 'Call 112' }));
  expect(open).toHaveBeenCalledWith('tel:112');

  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});

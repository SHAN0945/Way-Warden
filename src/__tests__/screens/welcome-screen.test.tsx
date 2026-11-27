import { render, screen, userEvent } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';

import WelcomeScreen from '@/app/welcome';
import { useContactsStore } from '@/stores/contacts-store';
import { useOnboardingStore } from '@/stores/onboarding-store';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('expo-location', () => ({ requestForegroundPermissionsAsync: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { replace: jest.fn() },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

const mockPerm = jest.mocked(Location.requestForegroundPermissionsAsync);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useContactsStore.setState({ contacts: [], hydrated: true });
  useOnboardingStore.setState({ done: false, hydrated: true });
});
afterEach(() => jest.useRealTimers());

const setup = async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  await render(<WelcomeScreen />);
  return user;
};

it('walks through contact and location, then finishes', async () => {
  mockPerm.mockResolvedValue({ status: 'granted' } as never);
  const user = await setup();
  expect(screen.getByText(/doesn.t replace emergency services/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Get started' }));

  await user.type(screen.getByLabelText('Contact name'), 'Priya');
  await user.type(screen.getByLabelText('Contact phone number'), '98765 43210');
  await user.press(screen.getByText('Save and continue'));
  expect(useContactsStore.getState().contacts).toHaveLength(1);

  await user.press(screen.getByRole('button', { name: 'Allow location' }));
  expect(mockPerm).toHaveBeenCalled();
  expect(screen.getByText("You're set")).toBeOnTheScreen();

  await user.press(screen.getByRole('button', { name: 'Go to SOS' }));
  expect(useOnboardingStore.getState().done).toBe(true);
  expect(router.replace).toHaveBeenCalledWith('/');
});

it('can skip everything, and then says what is still missing', async () => {
  mockPerm.mockResolvedValue({ status: 'denied' } as never);
  const user = await setup();
  await user.press(screen.getByRole('button', { name: 'Get started' }));
  await user.press(screen.getByRole('button', { name: 'Skip for now' }));

  await user.press(screen.getByRole('button', { name: 'Allow location' }));
  expect(screen.getByText(/Without location, SOS texts go out without where you are/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Continue' }));

  expect(screen.getByText('Almost set')).toBeOnTheScreen();
  expect(screen.getByText(/until then SOS calls 112/)).toBeOnTheScreen();
  expect(screen.getByText(/Allow location so SOS texts/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Go to SOS' }));
  expect(useOnboardingStore.getState().done).toBe(true);
});

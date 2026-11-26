import { act, render, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import SosScreen from '@/app/(tabs)/index';
import { HOLD_MS } from '@/components/sos-button';
import { callEmergencyNumber, captureSnapshot, sendSosSms } from '@/lib/sos-device';
import { useContactsStore } from '@/stores/contacts-store';
import { useSosStore } from '@/stores/sos-store';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));
jest.mock('@/lib/sos-api', () => ({
  startServerSos: jest.fn().mockResolvedValue(null),
  postLocation: jest.fn().mockResolvedValue('error'),
  endServerSos: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/sos-device', () => ({
  captureSnapshot: jest.fn(),
  sendSosSms: jest.fn(),
  callEmergencyNumber: jest.fn(),
}));

const contact = {
  id: 'c1',
  name: 'Priya',
  phone: '+919876543210',
  relation: 'Family',
  isPrimary: true,
  createdAt: 1,
};

const sosButton = () => screen.getByRole('button', { name: /press and hold/i });

async function tick(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(captureSnapshot).mockResolvedValue({ coords: null, battery: null, at: new Date() });
  jest.mocked(sendSosSms).mockResolvedValue('unknown');
  jest.mocked(callEmergencyNumber).mockResolvedValue(true);
  useContactsStore.setState({ contacts: [contact], hydrated: true });
  useSosStore.setState({ activeSince: null, history: [], hydrated: true });
});

afterEach(() => jest.useRealTimers());

describe('SOS screen', () => {
  it('a short tap does not start an SOS', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<SosScreen />);
    await user.press(sosButton());
    await tick(HOLD_MS + 100);
    expect(sosButton()).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeOnTheScreen();
  });

  it('holding starts the countdown, and Cancel returns to idle', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<SosScreen />);
    await user.longPress(sosButton(), { duration: HOLD_MS + 100 });

    expect(await screen.findByText('5')).toBeOnTheScreen();
    expect(screen.getByText(/Alerting 1 contact with your location/)).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(sosButton()).toBeOnTheScreen();
    expect(sendSosSms).not.toHaveBeenCalled();
  });

  it('full SOS shows the result and then the active panel', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<SosScreen />);
    await user.longPress(sosButton(), { duration: HOLD_MS + 100 });
    for (let i = 0; i < 5; i++) await tick(1000);

    expect(await screen.findByText(/Alert prepared for 1 contact/)).toBeOnTheScreen();
    expect(screen.getByText(/location was unavailable/)).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByText(/SOS active since/)).toBeOnTheScreen();
    expect(screen.getByText('Recent activity')).toBeOnTheScreen();
    expect(screen.getByText('SOS alert')).toBeOnTheScreen();
  });

  it("I'm safe needs a second tap", async () => {
    useSosStore.setState({ activeSince: Date.now() });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await render(<SosScreen />);

    await user.press(screen.getByRole('button', { name: /I'm safe/ }));
    expect(sendSosSms).not.toHaveBeenCalled();

    await user.press(screen.getByRole('button', { name: 'Tap again to confirm' }));
    expect(await screen.findByText(/"I'm safe" message prepared/)).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'OK' }));
    expect(sosButton()).toBeOnTheScreen();
  });

  it('shows the no-contacts notice and 112 fallback', async () => {
    useContactsStore.setState({ contacts: [] });
    await render(<SosScreen />);
    expect(screen.getByText('No emergency contacts')).toBeOnTheScreen();

    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(screen.getByRole('button', { name: 'Call 112 now' }));
    expect(callEmergencyNumber).toHaveBeenCalledTimes(1);
  });

  it('disables SOS until saved data has loaded', async () => {
    useSosStore.setState({ hydrated: false });
    await render(<SosScreen />);
    expect(sosButton()).toBeDisabled();
  });
});

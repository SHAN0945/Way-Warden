import { render, screen, userEvent } from '@testing-library/react-native';

import ContactsScreen from '@/app/(tabs)/contacts';
import { MAX_CONTACTS, useContactsStore } from '@/stores/contacts-store';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('@/lib/storage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
}));

const contact = (n: number, isPrimary = false) => ({
  id: `c${n}`,
  name: `Person ${n}`,
  phone: `+91987654321${n}`,
  relation: 'Friend',
  isPrimary,
  createdAt: n,
});

beforeEach(() => {
  jest.useFakeTimers();
  useContactsStore.setState({ contacts: [], hydrated: true });
});
afterEach(() => jest.useRealTimers());

const setup = async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  await render(<ContactsScreen />);
  return user;
};

describe('Contacts screen', () => {
  it('shows a spinner until storage has loaded', async () => {
    useContactsStore.setState({ hydrated: false });
    await render(<ContactsScreen />);
    expect(screen.queryByText('+ Add contact')).not.toBeOnTheScreen();
  });

  it('adds a contact with a 10-digit Indian number', async () => {
    const user = await setup();
    expect(screen.getByText('No contacts yet')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: '+ Add contact' }));
    await user.type(screen.getByLabelText('Contact name'), 'Priya Sharma');
    await user.type(screen.getByLabelText('Contact phone number'), '98765 43210');
    await user.press(screen.getByRole('radio', { name: 'Partner' }));
    await user.press(screen.getByText('Save contact'));

    expect(screen.getByText('Priya Sharma')).toBeOnTheScreen();
    expect(screen.getByText('+91 98765 43210 · Partner')).toBeOnTheScreen();
    expect(screen.getByText('Primary')).toBeOnTheScreen();
    expect(useContactsStore.getState().contacts[0].phone).toBe('+919876543210');
  });

  it('shows validation errors and keeps the form open', async () => {
    const user = await setup();
    await user.press(screen.getByRole('button', { name: '+ Add contact' }));

    await user.press(screen.getByText('Save contact'));
    expect(screen.getByText('Enter a name.')).toBeOnTheScreen();

    await user.type(screen.getByLabelText('Contact name'), 'A');
    await user.type(screen.getByLabelText('Contact phone number'), '12345 67890');
    await user.press(screen.getByText('Save contact'));
    expect(screen.getByText('Indian mobile numbers start with 6, 7, 8 or 9.')).toBeOnTheScreen();
    expect(useContactsStore.getState().contacts).toHaveLength(0);
  });

  it('rejects a duplicate number', async () => {
    useContactsStore.setState({ contacts: [contact(1, true)] });
    const user = await setup();
    await user.press(screen.getByRole('button', { name: '+ Add contact' }));
    await user.type(screen.getByLabelText('Contact name'), 'Dup');
    await user.type(screen.getByLabelText('Contact phone number'), '9876543211');
    await user.press(screen.getByText('Save contact'));
    expect(screen.getByText('This number is already saved.')).toBeOnTheScreen();
  });

  it('cancel discards the form', async () => {
    const user = await setup();
    await user.press(screen.getByRole('button', { name: '+ Add contact' }));
    await user.type(screen.getByLabelText('Contact name'), 'Temp');
    await user.press(screen.getByText('Cancel'));
    expect(screen.getByText('No contacts yet')).toBeOnTheScreen();
  });

  it('edits a contact', async () => {
    useContactsStore.setState({ contacts: [contact(1, true)] });
    const user = await setup();
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    const name = screen.getByLabelText('Contact name');
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.press(screen.getByText('Save changes'));
    expect(screen.getByText('Renamed')).toBeOnTheScreen();
  });

  it('delete needs a confirming second tap and moves primary', async () => {
    useContactsStore.setState({ contacts: [contact(1, true), contact(2)] });
    const user = await setup();

    await user.press(screen.getAllByRole('button', { name: 'Delete' })[0]);
    expect(screen.getByText('Person 1')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Tap to confirm' }));

    expect(screen.queryByText('Person 1')).not.toBeOnTheScreen();
    expect(useContactsStore.getState().contacts[0]).toMatchObject({ id: 'c2', isPrimary: true });
  });

  it('make primary moves the badge', async () => {
    useContactsStore.setState({ contacts: [contact(1, true), contact(2)] });
    const user = await setup();
    await user.press(screen.getByRole('button', { name: 'Make primary' }));
    expect(useContactsStore.getState().contacts.map((c) => c.isPrimary)).toEqual([false, true]);
  });

  it('disables adding at the limit', async () => {
    useContactsStore.setState({
      contacts: Array.from({ length: MAX_CONTACTS }, (_, i) => contact(i + 1, i === 0)),
    });
    await setup();
    expect(screen.getByRole('button', { name: `Limit of ${MAX_CONTACTS} reached` })).toBeDisabled();
  });
});

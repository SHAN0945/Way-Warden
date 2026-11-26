import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { HOLD_MS, SosButton } from '@/components/sos-button';

const btn = () => screen.getByRole('button', { name: /press and hold/i });
const tick = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('SosButton', () => {
  it('does not trigger when released early', async () => {
    const onTrigger = jest.fn();
    await render(<SosButton onTrigger={onTrigger} />);
    await fireEvent(btn(), 'pressIn');
    await tick(HOLD_MS - 100);
    await fireEvent(btn(), 'pressOut');
    await tick(HOLD_MS * 2);
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it('triggers once after a full hold', async () => {
    const onTrigger = jest.fn();
    await render(<SosButton onTrigger={onTrigger} />);
    await fireEvent(btn(), 'pressIn');
    await tick(HOLD_MS);
    await fireEvent(btn(), 'pressOut');
    await tick(HOLD_MS * 2);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('a second hold after an early release still needs the full duration', async () => {
    const onTrigger = jest.fn();
    await render(<SosButton onTrigger={onTrigger} />);
    await fireEvent(btn(), 'pressIn');
    await tick(HOLD_MS - 100);
    await fireEvent(btn(), 'pressOut');
    await fireEvent(btn(), 'pressIn');
    await tick(200);
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it('screen-reader activate starts SOS without a hold', async () => {
    const onTrigger = jest.fn();
    await render(<SosButton onTrigger={onTrigger} />);
    await fireEvent(btn(), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('ignores everything while disabled', async () => {
    const onTrigger = jest.fn();
    await render(<SosButton onTrigger={onTrigger} disabled />);
    await fireEvent(btn(), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it('does not fire after unmounting mid-hold', async () => {
    const onTrigger = jest.fn();
    const { unmount } = await render(<SosButton onTrigger={onTrigger} />);
    await fireEvent(btn(), 'pressIn');
    await unmount();
    await tick(HOLD_MS * 2);
    expect(onTrigger).not.toHaveBeenCalled();
  });
});

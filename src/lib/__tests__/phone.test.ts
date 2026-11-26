import { formatPhone, normalizePhone } from '@/lib/phone';

describe('normalizePhone', () => {
  it.each([
    ['9876543210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['09876543210', '+919876543210'],
    ['+91 98765-43210', '+919876543210'],
    ['0091 9876543210', '+919876543210'],
    ['+44 7700 900123', '+447700900123'],
    ['(+1) 415-555-0123', '+14155550123'],
  ])('normalizes %s to %s', (input, e164) => {
    expect(normalizePhone(input)).toEqual({ ok: true, e164 });
  });

  it('rejects empty input', () => {
    expect(normalizePhone('   ')).toEqual({ ok: false, error: 'Enter a phone number.' });
  });

  it.each(['12345', '+1234567890123456'])('rejects bad length: %s', (input) => {
    expect(normalizePhone(input).ok).toBe(false);
  });

  it('rejects Indian numbers not starting 6-9', () => {
    const r = normalizePhone('5876543210');
    expect(r).toEqual({ ok: false, error: 'Indian mobile numbers start with 6, 7, 8 or 9.' });
  });
});

describe('formatPhone', () => {
  it('groups Indian mobiles', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
  });

  it('leaves other numbers untouched', () => {
    expect(formatPhone('+447700900123')).toBe('+447700900123');
  });
});

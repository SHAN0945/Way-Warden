/**
 * Phone number helpers. Numbers are stored in E.164 form (e.g. +919876543210)
 * so the SMS provider can use them directly.
 */

export const DEFAULT_COUNTRY_CODE = '91'; // India

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

export function normalizePhone(input: string): PhoneResult {
  const trimmed = input.trim();
  if (!trimmed) return { ok: false, error: 'Enter a phone number.' };

  // Keep a leading + and digits only (drop spaces, dashes, brackets).
  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');

  if (!hasPlus) {
    if (digits.startsWith('00')) {
      digits = digits.slice(2); // 0091... international prefix
    } else if (digits.length === 11 && digits.startsWith('0')) {
      digits = DEFAULT_COUNTRY_CODE + digits.slice(1); // 09876543210
    } else if (digits.length === 10) {
      digits = DEFAULT_COUNTRY_CODE + digits; // 9876543210
    }
  }

  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, error: 'That number looks too short or too long.' };
  }

  // Indian mobiles: +91 followed by 10 digits starting 6-9.
  if (digits.startsWith(DEFAULT_COUNTRY_CODE) && digits.length === 12 && !/^91[6-9]/.test(digits)) {
    return { ok: false, error: 'Indian mobile numbers start with 6, 7, 8 or 9.' };
  }

  return { ok: true, e164: `+${digits}` };
}

/** +919876543210 -> +91 98765 43210 (display only). */
export function formatPhone(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

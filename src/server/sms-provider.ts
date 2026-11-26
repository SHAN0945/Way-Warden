/**
 * Outgoing SMS. Only a console provider exists until a real one is chosen
 * (MSG91 / Twilio / Fast2SMS — Indian delivery needs DLT-registered templates).
 *
 * `delivered: false` tells the app to fall back to the phone's SMS composer, so
 * contacts still get the message (with the live link) while no provider is set.
 */
export type SmsResult = { delivered: boolean; provider: string };

export interface SmsProvider {
  readonly name: string;
  send(to: string[], body: string): Promise<SmsResult>;
}

export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';
  async send(to: string[], body: string): Promise<SmsResult> {
    // Numbers are masked: server logs shouldn't become a contact list.
    const masked = to.map((n) => n.slice(0, 3) + '…' + n.slice(-2));
    console.log(`[sms:console] to ${masked.join(', ')}\n${body}`);
    return { delivered: false, provider: this.name };
  }
}

export function getSmsProvider(): SmsProvider {
  switch (process.env.SMS_PROVIDER) {
    case undefined:
    case '':
    case 'console':
      return new ConsoleSmsProvider();
    default:
      // Fail loudly rather than silently not sending emergency texts.
      throw new Error(`Unknown SMS_PROVIDER "${process.env.SMS_PROVIDER}"`);
  }
}

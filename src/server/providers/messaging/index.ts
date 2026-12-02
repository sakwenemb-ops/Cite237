/**
 * SMS / WhatsApp sending. Only the mock exists until a provider is chosen
 * (candidates: a local aggregator, Africa's Talking, Twilio, WhatsApp Cloud API).
 * Adding one = implement MessagingProvider and register it in getMessagingProvider().
 */
export type OutgoingMessage = { to: string; text: string; channel: "sms" | "whatsapp" };

export interface MessagingProvider {
  readonly name: string;
  send(message: OutgoingMessage): Promise<{ providerMessageId: string }>;
}

type Sent = OutgoingMessage & { at: Date };
const globalStore = globalThis as unknown as { __citeOutbox?: Sent[] };

/** Keeps messages in memory (and logs them in development) instead of sending. */
export class MockMessagingProvider implements MessagingProvider {
  readonly name = "mock";
  get outbox(): Sent[] {
    return (globalStore.__citeOutbox ??= []);
  }
  async send(message: OutgoingMessage) {
    this.outbox.push({ ...message, at: new Date() });
    if (this.outbox.length > 500) this.outbox.splice(0, this.outbox.length - 500);
    if (process.env.NODE_ENV === "development") console.info(`[mock-${message.channel}] → ${message.to}: ${message.text}`);
    return { providerMessageId: `mock-${Date.now()}` };
  }
  lastTo(to: string): Sent | undefined {
    return [...this.outbox].reverse().find((m) => m.to === to);
  }
}

let instance: MessagingProvider | null = null;

export function getMessagingProvider(): MessagingProvider {
  if (instance) return instance;
  const name = process.env.SMS_PROVIDER ?? "mock";
  if (name === "mock") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_SMS !== "true") {
      throw new Error("SMS_PROVIDER=mock is not allowed in production");
    }
    instance = new MockMessagingProvider();
    return instance;
  }
  throw new Error(`Unknown SMS_PROVIDER "${name}"`);
}

/** For tests. */
export function setMessagingProvider(p: MessagingProvider): void {
  instance = p;
}

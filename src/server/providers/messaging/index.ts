/**
 * SMS / WhatsApp sending, one provider per channel:
 * - WhatsApp: `WHATSAPP_PROVIDER=cloud` (Meta WhatsApp Cloud API) or `mock`.
 * - SMS: only the mock for now (`SMS_PROVIDER=mock`); a local SMS aggregator is a launch item.
 * Adding one = implement MessagingProvider and register it in getMessagingProvider().
 */
export type OutgoingMessage = {
  to: string;
  text: string;
  channel: "sms" | "whatsapp";
  /** WhatsApp messages sent outside a 24-hour chat window must use a pre-approved template. */
  template?: { name: string; language: string; params: string[] };
};

export interface MessagingProvider {
  readonly name: string;
  send(message: OutgoingMessage): Promise<{ providerMessageId: string }>;
}

export class MessagingError extends Error {
  constructor(
    message: string,
    /** false = retrying the same message won't help (bad number, not on WhatsApp, template missing). */
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

type Sent = OutgoingMessage & { at: Date };
const store = globalThis as unknown as { __citeOutbox?: Sent[]; __citeFailWhatsApp?: Set<string> };

/** Keeps messages in memory (and logs them in development) instead of sending. Shared by both channels. */
export class MockMessagingProvider implements MessagingProvider {
  readonly name = "mock";
  get outbox(): Sent[] {
    return (store.__citeOutbox ??= []);
  }
  /** Tests: make WhatsApp fail for a number (e.g. someone without WhatsApp) to exercise the SMS fallback. */
  static failWhatsAppFor(phone: string, fail = true) {
    store.__citeFailWhatsApp ??= new Set();
    if (fail) store.__citeFailWhatsApp.add(phone);
    else store.__citeFailWhatsApp.delete(phone);
  }
  async send(message: OutgoingMessage) {
    if (message.channel === "whatsapp" && store.__citeFailWhatsApp?.has(message.to)) {
      throw new MessagingError("mock: recipient not on WhatsApp", false);
    }
    this.outbox.push({ ...message, at: new Date() });
    if (this.outbox.length > 500) this.outbox.splice(0, this.outbox.length - 500);
    if (process.env.NODE_ENV === "development") console.info(`[mock-${message.channel}] → ${message.to}: ${message.text}`);
    return { providerMessageId: `mock-${Date.now()}-${this.outbox.length}` };
  }
  lastTo(to: string, channel?: "sms" | "whatsapp"): Sent | undefined {
    return [...this.outbox].reverse().find((m) => m.to === to && (!channel || m.channel === channel));
  }
  allTo(to: string): Sent[] {
    return this.outbox.filter((m) => m.to === to);
  }
}

/**
 * Meta WhatsApp Cloud API: POST https://graph.facebook.com/<version>/<phone-number-id>/messages.
 * Uses the approved template when one is given; plain text otherwise (only allowed within 24 h of the
 * person's last message to us).
 */
export class WhatsAppCloudProvider implements MessagingProvider {
  readonly name = "whatsapp-cloud";
  constructor(
    private readonly cfg: { token: string; phoneNumberId: string; apiVersion: string; baseUrl?: string },
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: OutgoingMessage) {
    const to = message.to.replace(/^\+/, ""); // E.164 digits, no "+"
    const body = message.template
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "template",
          template: {
            name: message.template.name,
            language: { code: message.template.language },
            components: [{ type: "body", parameters: message.template.params.map((text) => ({ type: "text", text })) }],
          },
        }
      : { messaging_product: "whatsapp", recipient_type: "individual", to, type: "text", text: { body: message.text, preview_url: true } };

    const url = `${this.cfg.baseUrl ?? "https://graph.facebook.com"}/${this.cfg.apiVersion}/${this.cfg.phoneNumberId}/messages`;
    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method: "POST",
        headers: { authorization: `Bearer ${this.cfg.token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new MessagingError(`whatsapp: network error (${(err as Error).message})`, true);
    }
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } };
    if (!res.ok || !json.messages?.[0]?.id) {
      const code = json.error?.code;
      // Rate limits and server errors are worth retrying; bad numbers / missing templates are not.
      const retryable = res.status >= 500 || res.status === 429 || code === 130429 || code === 131016;
      throw new MessagingError(`whatsapp: ${res.status} ${code ?? ""} ${json.error?.message ?? ""}`.trim(), retryable);
    }
    return { providerMessageId: json.messages[0].id };
  }
}

const instances: Partial<Record<"sms" | "whatsapp", MessagingProvider>> = {};

function mockAllowed(kind: string) {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_SMS !== "true") {
    throw new Error(`${kind}=mock is not allowed in production`);
  }
  return new MockMessagingProvider();
}

export function getMessagingProvider(channel: "sms" | "whatsapp" = "sms"): MessagingProvider {
  const existing = instances[channel];
  if (existing) return existing;
  let p: MessagingProvider;
  if (channel === "sms") {
    const name = process.env.SMS_PROVIDER ?? "mock";
    if (name !== "mock") throw new Error(`Unknown SMS_PROVIDER "${name}"`);
    p = mockAllowed("SMS_PROVIDER");
  } else {
    const name = process.env.WHATSAPP_PROVIDER ?? "mock";
    if (name === "mock") p = mockAllowed("WHATSAPP_PROVIDER");
    else if (name === "cloud") {
      const token = process.env.WHATSAPP_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (!token || !phoneNumberId) throw new Error("WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required for WHATSAPP_PROVIDER=cloud");
      p = new WhatsAppCloudProvider({ token, phoneNumberId, apiVersion: process.env.WHATSAPP_API_VERSION ?? "v26.0" });
    } else throw new Error(`Unknown WHATSAPP_PROVIDER "${name}"`);
  }
  instances[channel] = p;
  return p;
}

/** For tests. Without a channel, replaces both. */
export function setMessagingProvider(p: MessagingProvider, channel?: "sms" | "whatsapp"): void {
  if (!channel || channel === "sms") instances.sms = p;
  if (!channel || channel === "whatsapp") instances.whatsapp = p;
}

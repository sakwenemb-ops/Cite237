import { describe, expect, it, vi } from "vitest";
import { MessagingError, WhatsAppCloudProvider } from "@/server/providers/messaging";

const cfg = { token: "TEST_TOKEN", phoneNumberId: "1234567890", apiVersion: "v26.0" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("WhatsApp Cloud API adapter", () => {
  it("sends an approved template with its variables in order", async () => {
    const fetchMock = vi.fn(async () => reply(200, { messaging_product: "whatsapp", messages: [{ id: "wamid.ABC" }] }));
    const p = new WhatsAppCloudProvider(cfg, fetchMock as unknown as typeof fetch);
    const r = await p.send({ to: "+237677123456", channel: "whatsapp", text: "ignored", template: { name: "viewing_reminder_tenant", language: "fr", params: ["A", "B"] } });

    expect(r.providerMessageId).toBe("wamid.ABC");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v26.0/1234567890/messages");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer TEST_TOKEN");
    expect(JSON.parse(String(init.body))).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "237677123456",
      type: "template",
      template: { name: "viewing_reminder_tenant", language: { code: "fr" }, components: [{ type: "body", parameters: [{ type: "text", text: "A" }, { type: "text", text: "B" }] }] },
    });
  });

  it("rate limits and server errors can be retried; a bad number can't", async () => {
    const limited = new WhatsAppCloudProvider(cfg, (async () => reply(429, { error: { code: 130429, message: "rate" } })) as unknown as typeof fetch);
    await expect(limited.send({ to: "+237677123456", channel: "whatsapp", text: "x" })).rejects.toMatchObject({ retryable: true });

    const invalid = new WhatsAppCloudProvider(cfg, (async () => reply(400, { error: { code: 131026, message: "undeliverable" } })) as unknown as typeof fetch);
    const err = await invalid.send({ to: "+237677123456", channel: "whatsapp", text: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(MessagingError);
    expect(err.retryable).toBe(false);
    expect(err.message).toContain("131026");

    const down = new WhatsAppCloudProvider(cfg, (async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch);
    await expect(down.send({ to: "+237677123456", channel: "whatsapp", text: "x" })).rejects.toMatchObject({ retryable: true });
  });
});

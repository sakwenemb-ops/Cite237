import { describe, expect, it } from "vitest";
import { cloudMessageBody, Dialog360Provider, MessagingError, WhatsAppCloudProvider } from "@/server/providers/messaging";

const otp = { to: "+237677123456", channel: "whatsapp" as const, text: "x", template: { name: "cite237_code", language: "fr", params: ["123456"], otpCode: "123456" } };

function recorder(status = 200, json: unknown = { messages: [{ id: "wamid.1" }] }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  return { calls, f };
}

describe("WhatsApp message bodies", () => {
  it("login codes go in the body and again in the copy-code button", () => {
    expect(cloudMessageBody(otp)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "237677123456",
      type: "template",
      template: {
        name: "cite237_code",
        language: { code: "fr" },
        components: [
          { type: "body", parameters: [{ type: "text", text: "123456" }] },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] },
        ],
      },
    });
  });
  it("ordinary templates have no button", () => {
    const b = cloudMessageBody({ ...otp, template: { name: "viewing_confirmed", language: "en", params: ["a", "b"] } });
    expect((b as { template: { components: unknown[] } }).template.components).toHaveLength(1);
  });
});

describe("360dialog", () => {
  it("posts the Cloud API body to waba-v2 with the D360-API-KEY header", async () => {
    const { calls, f } = recorder();
    const r = await new Dialog360Provider({ apiKey: "secret-key" }, f).send(otp);
    expect(r.providerMessageId).toBe("wamid.1");
    expect(calls[0].url).toBe("https://waba-v2.360dialog.io/messages");
    expect((calls[0].init.headers as Record<string, string>)["D360-API-KEY"]).toBe("secret-key");
    expect(JSON.parse(calls[0].init.body as string)).toEqual(cloudMessageBody(otp));
  });
  it("a refused number is not retried; a server error is", async () => {
    const bad = recorder(400, { error: { code: 131026, message: "Receiver is incapable of receiving this message" } });
    await expect(new Dialog360Provider({ apiKey: "k" }, bad.f).send(otp)).rejects.toMatchObject({ retryable: false });
    const down = recorder(503, {});
    const err = await new Dialog360Provider({ apiKey: "k" }, down.f).send(otp).catch((e) => e);
    expect(err).toBeInstanceOf(MessagingError);
    expect(err.retryable).toBe(true);
  });
  it("Meta direct still uses graph.facebook.com with a bearer token", async () => {
    const { calls, f } = recorder();
    await new WhatsAppCloudProvider({ token: "t", phoneNumberId: "42", apiVersion: "v26.0" }, f).send(otp);
    expect(calls[0].url).toBe("https://graph.facebook.com/v26.0/42/messages");
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe("Bearer t");
  });
});

import { describe, expect, it, vi } from "vitest";
import { hmacSha256Hex } from "@/server/providers/payments/crypto";
import { NotchPayProvider } from "@/server/providers/payments/notchpay";

const cfg = { baseUrl: "https://api.notchpay.co", publicKey: "pk_test", privateKey: "sk_test", webhookHash: "hash_test" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
type Call = [string, RequestInit];

describe("Notch Pay adapter", () => {
  it("collect: initialize, then PUT the Mobile Money charge with the right channel and digits-only phone", async () => {
    const f = vi.fn(async (url: string) =>
      url.endsWith("/payments") ? reply(201, { status: "Accepted", transaction: { reference: "trx.abc" } }) : reply(202, { status: "Accepted", transaction: "trx.abc" }),
    );
    const p = new NotchPayProvider(cfg, f as unknown as typeof fetch);
    const r = await p.collect({ reference: "11111111-1111-1111-1111-111111111111", amountXaf: 103_000, phone: "+237699123456", description: "x" });
    expect(r).toEqual({ providerReference: "trx.abc", status: "pending" });
    const [[u1, i1], [u2, i2]] = f.mock.calls as unknown as Call[];
    expect(u1).toBe("https://api.notchpay.co/payments");
    expect(i1.method).toBe("POST");
    expect(JSON.parse(String(i1.body))).toMatchObject({ amount: 103_000, currency: "XAF", reference: "11111111-1111-1111-1111-111111111111" });
    expect((i1.headers as Record<string, string>).Authorization).toBe("pk_test");
    expect(u2).toBe("https://api.notchpay.co/payments/trx.abc");
    expect(i2.method).toBe("PUT");
    expect(JSON.parse(String(i2.body))).toEqual({ channel: "cm.orange", data: { phone: "237699123456", country: "CM" } });
  });

  it("status: complete → successful, keeps the amount for our check", async () => {
    const p = new NotchPayProvider(cfg, (async () => reply(202, { transaction: { status: "complete", amount: 103000, currency: "XAF" } })) as unknown as typeof fetch);
    expect(await p.getStatus("trx.abc")).toMatchObject({ status: "successful", amount: 103_000, currency: "XAF" });
  });

  it("transfer: sends with the private key (X-Grant) to an MTN number; maps statuses", async () => {
    const f = vi.fn(async (url: string) => (url.endsWith("/transfers") ? reply(201, { status: "Accepted", transfer: { reference: "trf.1", status: "sent" } }) : reply(202, { transfer: { status: "reversed" } })));
    const p = new NotchPayProvider(cfg, f as unknown as typeof fetch);
    expect(await p.payouts.transfer({ reference: "ref-1", amountXaf: 100_000, phone: "+237677123456", description: "loyer" })).toEqual({ providerReference: "trf.1", status: "processing" });
    const [, init] = f.mock.calls[0] as unknown as Call;
    expect((init.headers as Record<string, string>)["X-Grant"]).toBe("sk_test");
    expect(JSON.parse(String(init.body))).toEqual({ amount: 100_000, currency: "XAF", description: "loyer", recipient: "237677123456", channel: "cm.mtn", reference: "ref-1" });
    expect((await p.payouts.getTransferStatus("trf.1")).status).toBe("failed");
  });

  it("errors: 5xx can be retried, 4xx can't", async () => {
    const down = new NotchPayProvider(cfg, (async () => reply(503, { message: "maintenance" })) as unknown as typeof fetch);
    await expect(down.getStatus("x")).rejects.toMatchObject({ retryable: true });
    const bad = new NotchPayProvider(cfg, (async () => reply(422, { message: "invalid phone" })) as unknown as typeof fetch);
    await expect(bad.payouts.transfer({ reference: "r", amountXaf: 1, phone: "+237677123456", description: "d" })).rejects.toMatchObject({ retryable: false });
  });

  it("webhook: HMAC-SHA256 of the raw body with the webhook hash", async () => {
    const p = new NotchPayProvider(cfg);
    const raw = JSON.stringify({ type: "transfer.complete", data: { id: "trf_1", reference: "trf.1", status: "complete" } });
    const ok = await p.verifyWebhook({ rawBody: raw, headers: new Headers({ "x-notch-signature": hmacSha256Hex("hash_test", raw) }), query: new URLSearchParams() });
    expect(ok).toMatchObject({ authentic: true, providerReference: "trf.1", dedupeKey: "transfer.complete:trf_1:complete" });
    const forged = await p.verifyWebhook({ rawBody: raw, headers: new Headers({ "x-notch-signature": hmacSha256Hex("wrong", raw) }), query: new URLSearchParams() });
    expect(forged.authentic).toBe(false);
  });
});

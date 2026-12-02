import type { ProviderStatus } from "@/server/domain/payment-status";
import { detectNetwork } from "@/lib/phone";
import { hmacSha256Hex, safeEqual, sha256Hex } from "./crypto";
import {
  ProviderError,
  type CollectRequest,
  type CollectResult,
  type IncomingWebhook,
  type PaymentProvider,
  type StatusResult,
  type VerifiedWebhook,
} from "./types";

export type NotchPayConfig = {
  baseUrl: string; // https://api.notchpay.co
  publicKey: string;
  privateKey: string; // "X-Grant" for privileged calls
  webhookHash: string;
};

function mapStatus(s: unknown): ProviderStatus {
  switch (String(s ?? "").toLowerCase()) {
    case "complete":
      return "successful";
    case "failed":
    case "canceled":
    case "cancelled":
      return "failed";
    case "expired":
      return "expired";
    default:
      return "pending";
  }
}

/**
 * Notch Pay adapter.
 * Initialize: POST /payments, then charge mobile money: POST /payments/{reference}
 * Status:     GET  /payments/{reference}
 * Webhook:    X-Notch-Signature = hex HMAC-SHA256(raw body, webhook hash)  (documented)
 * ⚠ Request/response field names must be confirmed against the Notch Pay sandbox before go-live.
 */
export class NotchPayProvider implements PaymentProvider {
  readonly name = "notchpay" as const;
  constructor(private readonly cfg: NotchPayConfig) {}

  private headers(): HeadersInit {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: this.cfg.publicKey,
      "X-Grant": this.cfg.privateKey,
    };
  }

  async collect(req: CollectRequest): Promise<CollectResult> {
    const init = await fetch(`${this.cfg.baseUrl}/payments`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        amount: req.amountXaf,
        currency: "XAF",
        reference: req.reference,
        description: req.description,
        customer: { phone: req.phone },
      }),
    });
    if (!init.ok) throw new ProviderError(`notchpay init failed: ${init.status}`, "notchpay", init.status >= 500);
    const json = (await init.json()) as { transaction?: { reference?: string } };
    const providerReference = json.transaction?.reference;
    if (!providerReference) throw new ProviderError("notchpay init: missing reference", "notchpay", false);

    const channel = detectNetwork(req.phone) === "orange" ? "cm.orange" : "cm.mtn";
    const charge = await fetch(`${this.cfg.baseUrl}/payments/${encodeURIComponent(providerReference)}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ channel, data: { phone: req.phone } }),
    });
    if (!charge.ok) throw new ProviderError(`notchpay charge failed: ${charge.status}`, "notchpay", charge.status >= 500);
    return { providerReference, status: "pending" };
  }

  async getStatus(providerReference: string): Promise<StatusResult> {
    const res = await fetch(`${this.cfg.baseUrl}/payments/${encodeURIComponent(providerReference)}`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new ProviderError(`notchpay status failed: ${res.status}`, "notchpay", true);
    const json = (await res.json()) as { transaction?: Record<string, unknown> };
    const t = json.transaction ?? {};
    return {
      status: mapStatus(t.status),
      amount: t.amount != null ? Number(t.amount) : null,
      currency: (t.currency as string) ?? null,
      externalReference: (t.merchant_reference as string) ?? (t.trxref as string) ?? null,
    };
  }

  async verifyWebhook({ rawBody, headers }: IncomingWebhook): Promise<VerifiedWebhook> {
    const sig = headers.get("x-notch-signature") ?? "";
    const authentic = sig.length > 0 && safeEqual(sig, hmacSha256Hex(this.cfg.webhookHash, rawBody));
    let evt: { id?: string; data?: { id?: string; reference?: string } } = {};
    try {
      evt = JSON.parse(rawBody);
    } catch {
      /* ignore */
    }
    return {
      authentic,
      dedupeKey: evt.id ?? sha256Hex(rawBody),
      providerReference: evt.data?.id ?? null,
      externalReference: evt.data?.reference ?? null,
      payload: evt,
    };
  }
}

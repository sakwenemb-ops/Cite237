import type { ProviderStatus } from "@/server/domain/payment-status";
import { safeEqual, sha256Hex } from "./crypto";
import {
  ProviderError,
  type CollectRequest,
  type CollectResult,
  type IncomingWebhook,
  type PaymentProvider,
  type StatusResult,
  type VerifiedWebhook,
} from "./types";

export type FapshiConfig = {
  baseUrl: string; // https://sandbox.fapshi.com | https://live.fapshi.com
  apiUser: string;
  apiKey: string;
  /** Fapshi does not sign webhooks; we put a secret token in the webhook URL (?token=...). */
  webhookToken: string;
};

function mapStatus(s: unknown): ProviderStatus {
  switch (String(s ?? "").toUpperCase()) {
    case "SUCCESSFUL":
      return "successful";
    case "FAILED":
      return "failed";
    case "EXPIRED":
      return "expired";
    default:
      return "pending"; // CREATED | PENDING
  }
}

/**
 * Fapshi adapter.
 * Collect: POST /direct-pay { amount, phone, externalId, message }  → { transId }
 *          (Direct Pay must be enabled by Fapshi support for live mode.)
 * Status:  GET  /payment-status/{transId}
 * Fees: 3% per collection, 100 XAF minimum.
 */
export class FapshiProvider implements PaymentProvider {
  readonly name = "fapshi" as const;
  constructor(private readonly cfg: FapshiConfig) {}

  private headers(): HeadersInit {
    return { "Content-Type": "application/json", apiuser: this.cfg.apiUser, apikey: this.cfg.apiKey };
  }

  async collect(req: CollectRequest): Promise<CollectResult> {
    const res = await fetch(`${this.cfg.baseUrl}/direct-pay`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        amount: req.amountXaf,
        phone: req.phone.replace(/^\+237/, ""),
        externalId: req.reference,
        message: req.description,
      }),
    });
    if (!res.ok) throw new ProviderError(`fapshi direct-pay failed: ${res.status}`, "fapshi", res.status >= 500);
    const json = (await res.json()) as { transId: string };
    return { providerReference: json.transId, status: "pending" };
  }

  async getStatus(providerReference: string): Promise<StatusResult> {
    const res = await fetch(`${this.cfg.baseUrl}/payment-status/${encodeURIComponent(providerReference)}`, {
      headers: this.headers(),
    });
    if (!res.ok) throw new ProviderError(`fapshi status failed: ${res.status}`, "fapshi", true);
    const json = (await res.json()) as Record<string, unknown>;
    return {
      status: mapStatus(json.status),
      amount: json.amount != null ? Number(json.amount) : null,
      currency: "XAF",
      externalReference: (json.externalId as string) ?? null,
    };
  }

  async verifyWebhook({ rawBody, query }: IncomingWebhook): Promise<VerifiedWebhook> {
    const authentic = safeEqual(query.get("token") ?? "", this.cfg.webhookToken);
    let body: { transId?: string; externalId?: string; status?: string } = {};
    try {
      body = JSON.parse(rawBody);
    } catch {
      /* ignore */
    }
    return {
      authentic,
      dedupeKey: body.transId ? `${body.transId}:${body.status ?? ""}` : sha256Hex(rawBody),
      providerReference: body.transId ?? null,
      externalReference: body.externalId ?? null,
      payload: body,
    };
  }
}

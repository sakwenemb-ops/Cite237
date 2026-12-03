import type { ProviderStatus } from "@/server/domain/payment-status";
import { detectNetwork } from "@/lib/phone";
import { hmacSha256Hex, safeEqual, sha256Hex } from "./crypto";
import {
  ProviderError,
  type CollectRequest,
  type CollectResult,
  type IncomingWebhook,
  type PaymentProvider,
  type PayoutProvider,
  type StatusResult,
  type TransferRequest,
  type TransferStatus,
  type VerifiedWebhook,
} from "./types";

export type NotchPayConfig = {
  baseUrl: string; // https://api.notchpay.co
  publicKey: string; // "Authorization" header
  privateKey: string; // "X-Grant" header, needed for transfers
  webhookHash: string; // Business suite → Settings → API Keys → webhook hash
};

function mapStatus(s: unknown): ProviderStatus {
  switch (String(s ?? "").toLowerCase()) {
    case "complete":
    case "completed":
      return "successful";
    case "failed":
    case "canceled":
    case "cancelled":
    case "rejected":
      return "failed";
    case "expired":
      return "expired";
    default:
      return "pending";
  }
}

function mapTransferStatus(s: unknown): TransferStatus {
  switch (String(s ?? "").toLowerCase()) {
    case "complete":
    case "completed":
      return "complete";
    case "failed":
    case "reversed":
    case "canceled":
    case "cancelled":
      return "failed";
    case "pending":
      return "pending";
    default: // sent, processing
      return "processing";
  }
}

/** Notch Pay wants Cameroon numbers as digits with the country code and no "+": 2376XXXXXXXX. */
const digits = (phone: string) => phone.replace(/\D/g, "");
const channelFor = (phone: string) => (detectNetwork(phone) === "orange" ? "cm.orange" : detectNetwork(phone) === "mtn" ? "cm.mtn" : "cm.mobile");

/** The API returns `transaction` / `transfer` either as an object or as a bare id depending on the endpoint. */
function pick(obj: unknown): { id: string | null; data: Record<string, unknown> } {
  if (typeof obj === "string") return { id: obj, data: {} };
  if (obj && typeof obj === "object") {
    const o = obj as Record<string, unknown>;
    return { id: (o.reference as string) ?? (o.id as string) ?? null, data: o };
  }
  return { id: null, data: {} };
}

/**
 * Notch Pay adapter (https://developer.notchpay.co).
 * Collect:   POST /payments (initialize) → PUT /payments/{reference} { channel: cm.mtn | cm.orange, data: { phone } }
 * Status:    GET  /payments/{reference}
 * Transfers: POST /transfers { amount, currency, description, recipient, channel, reference } → GET /transfers/{reference}
 * Webhooks:  header x-notch-signature = hex HMAC-SHA256(raw body, webhook hash); body { type, data }.
 * ⚠ Field names follow the public docs; confirm each call in the Notch Pay test mode before going live.
 */
export class NotchPayProvider implements PaymentProvider {
  readonly name = "notchpay" as const;
  constructor(
    private readonly cfg: NotchPayConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private headers(grant = false): HeadersInit {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: this.cfg.publicKey,
      ...(grant ? { "X-Grant": this.cfg.privateKey } : {}),
    };
  }

  private async call(path: string, init: RequestInit, what: string): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.cfg.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch (err) {
      throw new ProviderError(`notchpay ${what}: network error (${(err as Error).message})`, "notchpay", true);
    }
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new ProviderError(`notchpay ${what} failed: ${res.status} ${String(json.message ?? "")}`.trim(), "notchpay", res.status >= 500 || res.status === 429);
    }
    return json;
  }

  async collect(req: CollectRequest): Promise<CollectResult> {
    const init = await this.call(
      "/payments",
      {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          amount: req.amountXaf,
          currency: "XAF",
          reference: req.reference,
          description: req.description,
          phone: req.phone,
          locked_currency: "XAF",
          locked_country: "CM",
        }),
      },
      "init",
    );
    const providerReference = pick(init.transaction).id;
    if (!providerReference) throw new ProviderError("notchpay init: missing reference", "notchpay", false);

    await this.call(
      `/payments/${encodeURIComponent(providerReference)}`,
      { method: "PUT", headers: this.headers(), body: JSON.stringify({ channel: channelFor(req.phone), data: { phone: digits(req.phone), country: "CM" } }) },
      "charge",
    );
    return { providerReference, status: "pending" };
  }

  async getStatus(providerReference: string): Promise<StatusResult> {
    const json = await this.call(`/payments/${encodeURIComponent(providerReference)}`, { headers: this.headers() }, "status");
    const t = pick(json.transaction).data;
    return {
      status: mapStatus(t.status),
      amount: t.amount != null ? Number(t.amount) : null,
      currency: (t.currency as string) ?? null,
      externalReference: (t.merchant_reference as string) ?? (t.trxref as string) ?? null,
      failureReason: t.status === "failed" ? String(t.message ?? "failed") : undefined,
    };
  }

  readonly payouts: PayoutProvider = {
    transfer: async (req: TransferRequest) => {
      const json = await this.call(
        "/transfers",
        {
          method: "POST",
          headers: this.headers(true),
          body: JSON.stringify({
            amount: req.amountXaf,
            currency: "XAF",
            description: req.description,
            recipient: digits(req.phone),
            channel: channelFor(req.phone),
            reference: req.reference,
          }),
        },
        "transfer",
      );
      const t = pick(json.transfer);
      if (!t.id) throw new ProviderError("notchpay transfer: missing reference", "notchpay", false);
      return { providerReference: t.id, status: t.data.status ? mapTransferStatus(t.data.status) : "pending" };
    },
    getTransferStatus: async (providerReference: string) => {
      const json = await this.call(`/transfers/${encodeURIComponent(providerReference)}`, { headers: this.headers(true) }, "transfer status");
      const t = pick(json.transfer).data;
      return { status: mapTransferStatus(t.status), failureReason: t.status === "failed" || t.status === "reversed" ? String(t.message ?? t.status) : undefined };
    },
  };

  async verifyWebhook({ rawBody, headers }: IncomingWebhook): Promise<VerifiedWebhook> {
    const sig = headers.get("x-notch-signature") ?? "";
    const authentic = sig.length > 0 && safeEqual(sig, hmacSha256Hex(this.cfg.webhookHash, rawBody));
    let evt: { id?: string; type?: string; data?: { id?: string; reference?: string; merchant_reference?: string; status?: string } } = {};
    try {
      evt = JSON.parse(rawBody);
    } catch {
      /* ignore */
    }
    return {
      authentic,
      // No event id is documented: type + object id + status identifies one event.
      dedupeKey: evt.id ?? (evt.data?.id ? `${evt.type}:${evt.data.id}:${evt.data.status ?? ""}` : sha256Hex(rawBody)),
      providerReference: evt.data?.reference ?? evt.data?.id ?? null,
      externalReference: evt.data?.merchant_reference ?? null,
      payload: evt,
    };
  }
}

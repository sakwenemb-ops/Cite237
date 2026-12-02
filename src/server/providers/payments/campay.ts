import type { ProviderStatus } from "@/server/domain/payment-status";
import { toAggregatorMsisdn } from "@/lib/phone";
import { sha256Hex, verifyHs256Jwt } from "./crypto";
import {
  ProviderError,
  type CollectRequest,
  type CollectResult,
  type IncomingWebhook,
  type PaymentProvider,
  type StatusResult,
  type VerifiedWebhook,
} from "./types";

export type CampayConfig = {
  baseUrl: string; // https://demo.campay.net/api (sandbox) | https://www.campay.net/api (live)
  username: string;
  password: string;
  webhookKey: string;
};

function mapStatus(s: unknown): ProviderStatus {
  switch (String(s ?? "").toUpperCase()) {
    case "SUCCESSFUL":
      return "successful";
    case "FAILED":
      return "failed";
    default:
      return "pending";
  }
}

/**
 * CamPay adapter.
 * Collect: POST /collect/ { amount, currency, from, description, external_reference }
 * Status:  GET  /transaction/{reference}/
 * Webhook: carries a `signature` JWT (HS256, signed with the app's webhook key).
 * ⚠ Field names follow CamPay's public SDKs — confirm against the sandbox before go-live.
 */
export class CampayProvider implements PaymentProvider {
  readonly name = "campay" as const;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly cfg: CampayConfig) {}

  private async auth(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await fetch(`${this.cfg.baseUrl}/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: this.cfg.username, password: this.cfg.password }),
    });
    if (!res.ok) throw new ProviderError(`campay auth failed: ${res.status}`, "campay", res.status >= 500);
    const json = (await res.json()) as { token: string; expires_in?: number };
    this.token = { value: json.token, expiresAt: Date.now() + (json.expires_in ?? 3000) * 1000 };
    return json.token;
  }

  async collect(req: CollectRequest): Promise<CollectResult> {
    const res = await fetch(`${this.cfg.baseUrl}/collect/`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Token ${await this.auth()}` },
      body: JSON.stringify({
        amount: String(req.amountXaf),
        currency: "XAF",
        from: toAggregatorMsisdn(req.phone),
        description: req.description,
        external_reference: req.reference,
      }),
    });
    if (!res.ok) throw new ProviderError(`campay collect failed: ${res.status}`, "campay", res.status >= 500);
    const json = (await res.json()) as { reference: string; status?: string };
    return { providerReference: json.reference, status: mapStatus(json.status) };
  }

  async getStatus(providerReference: string): Promise<StatusResult> {
    const res = await fetch(`${this.cfg.baseUrl}/transaction/${encodeURIComponent(providerReference)}/`, {
      headers: { Authorization: `Token ${await this.auth()}` },
    });
    if (!res.ok) throw new ProviderError(`campay status failed: ${res.status}`, "campay", true);
    const json = (await res.json()) as Record<string, unknown>;
    return {
      status: mapStatus(json.status),
      amount: json.amount != null ? Number(json.amount) : null,
      currency: (json.currency as string) ?? null,
      externalReference: (json.external_reference as string) ?? null,
      failureReason: json.reason as string | undefined,
    };
  }

  async verifyWebhook({ rawBody, query }: IncomingWebhook): Promise<VerifiedWebhook> {
    // CamPay may deliver as query string (GET) or JSON body (POST); accept both.
    let params: Record<string, string> = Object.fromEntries(query.entries());
    if (rawBody) {
      try {
        params = { ...params, ...(JSON.parse(rawBody) as Record<string, string>) };
      } catch {
        params = { ...params, ...Object.fromEntries(new URLSearchParams(rawBody).entries()) };
      }
    }
    const authentic = !!params.signature && verifyHs256Jwt(params.signature, this.cfg.webhookKey) !== null;
    return {
      authentic,
      dedupeKey: `${params.reference ?? ""}:${params.status ?? ""}:${sha256Hex(JSON.stringify(params)).slice(0, 16)}`,
      providerReference: params.reference ?? null,
      externalReference: params.external_reference ?? null,
      payload: params,
    };
  }
}

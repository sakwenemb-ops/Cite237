import { randomUUID } from "node:crypto";
import type { ProviderStatus } from "@/server/domain/payment-status";
import { hmacSha256Hex, safeEqual, sha256Hex } from "./crypto";
import type {
  CollectRequest,
  CollectResult,
  IncomingWebhook,
  PaymentProvider,
  PayoutProvider,
  StatusResult,
  TransferRequest,
  TransferStatus,
  VerifiedWebhook,
} from "./types";

type MockTx = { externalReference: string; amount: number; currency: string; status: ProviderStatus };

// Process-wide store: Next.js bundles Server Actions and Route Handlers separately,
// so module-level state would otherwise be duplicated between them.
type MockTransfer = { reference: string; amount: number; phone: string; status: TransferStatus; failureReason?: string };
const store = globalThis as unknown as { __citeMockPayments?: Map<string, MockTx>; __citeMockTransfers?: Map<string, MockTransfer>; __citeMockFailNextTransfer?: boolean };
const sharedTxs = (store.__citeMockPayments ??= new Map<string, MockTx>());
const sharedTransfers = (store.__citeMockTransfers ??= new Map<string, MockTransfer>());

/**
 * In-process fake aggregator for development and tests.
 * - `collect` creates a pending transaction (like a USSD prompt sent to the phone).
 * - `settle` simulates the customer approving / rejecting on their phone.
 * - `buildWebhook` produces a signed webhook exactly like a real provider would.
 * - `tamperAmount` lets tests simulate a provider reporting a different amount.
 */
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock" as const;
  private readonly txs = sharedTxs;
  readonly transfers = sharedTransfers;

  /** Payouts: a transfer starts "processing" and completes when settled (tests) or instantly when autoComplete. */
  readonly payouts: PayoutProvider = {
    transfer: async (req: TransferRequest) => {
      if (store.__citeMockFailNextTransfer) {
        store.__citeMockFailNextTransfer = false;
        throw Object.assign(new Error("mock: insufficient balance"), { retryable: true });
      }
      // Same reference twice = same transfer (like a real idempotent API).
      const existing = [...this.transfers.entries()].find(([, t]) => t.reference === req.reference);
      if (existing) return { providerReference: existing[0], status: existing[1].status };
      const providerReference = `MOCKTRF-${randomUUID()}`;
      const status: TransferStatus = process.env.MOCK_TRANSFERS_AUTOCOMPLETE === "true" ? "complete" : "processing";
      this.transfers.set(providerReference, { reference: req.reference, amount: req.amountXaf, phone: req.phone, status });
      return { providerReference, status };
    },
    getTransferStatus: async (providerReference: string) => {
      const t = this.transfers.get(providerReference);
      return t ? { status: t.status, failureReason: t.failureReason } : { status: "failed" as const, failureReason: "not_found" };
    },
  };

  settleTransfer(providerReference: string, status: "complete" | "failed"): void {
    const t = this.transfers.get(providerReference);
    if (!t) throw new Error(`unknown mock transfer ${providerReference}`);
    t.status = status;
    if (status === "failed") t.failureReason = "mock: recipient wallet unavailable";
  }
  static failNextTransfer(): void {
    store.__citeMockFailNextTransfer = true;
  }

  constructor(private readonly webhookSecret = "mock-webhook-secret") {}

  async collect(req: CollectRequest): Promise<CollectResult> {
    const providerReference = `MOCK-${randomUUID()}`;
    this.txs.set(providerReference, {
      externalReference: req.reference,
      amount: req.amountXaf,
      currency: "XAF",
      status: "pending",
    });
    return { providerReference, status: "pending" };
  }

  async getStatus(providerReference: string): Promise<StatusResult> {
    const tx = this.txs.get(providerReference);
    if (!tx) return { status: "failed", amount: null, currency: null, externalReference: null, failureReason: "not_found" };
    return { status: tx.status, amount: tx.amount, currency: tx.currency, externalReference: tx.externalReference };
  }

  async verifyWebhook({ rawBody, headers }: IncomingWebhook): Promise<VerifiedWebhook> {
    const sig = headers.get("x-mock-signature") ?? "";
    const authentic = safeEqual(sig, hmacSha256Hex(this.webhookSecret, rawBody));
    let payload: { id?: string; providerReference?: string; externalReference?: string } = {};
    try {
      payload = JSON.parse(rawBody);
    } catch {
      /* invalid JSON → not authentic enough to act on */
    }
    return {
      authentic,
      dedupeKey: payload.id ?? sha256Hex(rawBody),
      providerReference: payload.providerReference ?? null,
      externalReference: payload.externalReference ?? null,
      payload,
    };
  }

  // ── test / dev helpers ──
  settle(providerReference: string, status: Exclude<ProviderStatus, "pending">): void {
    const tx = this.txs.get(providerReference);
    if (!tx) throw new Error(`unknown mock transaction ${providerReference}`);
    tx.status = status;
  }

  tamperAmount(providerReference: string, amount: number): void {
    const tx = this.txs.get(providerReference);
    if (tx) tx.amount = amount;
  }

  buildWebhook(providerReference: string, opts: { eventId?: string; claimedStatus?: string; secret?: string } = {}) {
    const tx = this.txs.get(providerReference);
    const body = JSON.stringify({
      id: opts.eventId ?? randomUUID(),
      providerReference,
      externalReference: tx?.externalReference,
      status: opts.claimedStatus ?? tx?.status, // deliberately not trusted by the service
    });
    const headers = new Headers({ "x-mock-signature": hmacSha256Hex(opts.secret ?? this.webhookSecret, body) });
    return { rawBody: body, headers, query: new URLSearchParams() };
  }
}

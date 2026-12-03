import type { ProviderStatus } from "@/server/domain/payment-status";

export type ProviderName = "mock" | "campay" | "notchpay" | "fapshi";

export type CollectRequest = {
  /** Our payment_transactions.reference (UUID) — sent as external reference. */
  reference: string;
  amountXaf: number;
  /** E.164, e.g. +237677123456 */
  phone: string;
  description: string;
};

export type CollectResult = {
  providerReference: string;
  status: ProviderStatus;
};

export type StatusResult = {
  status: ProviderStatus;
  amount: number | null;
  currency: string | null;
  /** Our reference echoed back by the provider, when it returns one. */
  externalReference: string | null;
  failureReason?: string;
};

export type IncomingWebhook = {
  rawBody: string;
  headers: Headers;
  query: URLSearchParams;
};

export type VerifiedWebhook = {
  authentic: boolean;
  /** Stable id for duplicate detection. */
  dedupeKey: string;
  /** Provider's transaction id and/or our reference, whichever the payload carries. */
  providerReference: string | null;
  externalReference: string | null;
  payload: unknown;
};

export type TransferRequest = {
  /** Our payouts.reference (UUID); also our idempotency key at the provider. */
  reference: string;
  amountXaf: number;
  /** E.164 Mobile Money number of the recipient. */
  phone: string;
  description: string;
};
export type TransferStatus = "pending" | "processing" | "complete" | "failed";

/** Sending money out (protected payments: pay the landlord, refund the tenant). Not every aggregator offers it. */
export interface PayoutProvider {
  transfer(req: TransferRequest): Promise<{ providerReference: string; status: TransferStatus }>;
  getTransferStatus(providerReference: string): Promise<{ status: TransferStatus; failureReason?: string }>;
}

/**
 * Contract every aggregator adapter implements.
 *
 * Security rule: a webhook is only a *signal*. Its content is never trusted to
 * grant anything; the service always re-reads the status with `getStatus`
 * using our own credentials before fulfilling a purchase.
 */
export interface PaymentProvider {
  readonly name: ProviderName;
  collect(req: CollectRequest): Promise<CollectResult>;
  getStatus(providerReference: string): Promise<StatusResult>;
  verifyWebhook(input: IncomingWebhook): Promise<VerifiedWebhook>;
  /** Present only on aggregators we can pay out with (Notch Pay, mock). */
  readonly payouts?: PayoutProvider;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly provider: ProviderName,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

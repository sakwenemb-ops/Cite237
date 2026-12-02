import { env } from "@/lib/env";
import { CampayProvider } from "./campay";
import { FapshiProvider } from "./fapshi";
import { MockPaymentProvider } from "./mock";
import { NotchPayProvider } from "./notchpay";
import type { PaymentProvider, ProviderName } from "./types";

export * from "./types";
export { MockPaymentProvider };

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

const instances = new Map<ProviderName, PaymentProvider>();

/** Returns a singleton adapter. Real adapters fail fast if their credentials are missing. */
export function getPaymentProvider(name: ProviderName = env().PAYMENT_PROVIDER): PaymentProvider {
  const existing = instances.get(name);
  if (existing) return existing;
  const e = env();
  let provider: PaymentProvider;
  switch (name) {
    case "mock":
      if (e.NODE_ENV === "production" && process.env.ALLOW_MOCK_PAYMENTS !== "true") {
        throw new Error("Mock payment provider is disabled in production");
      }
      provider = new MockPaymentProvider(e.MOCK_WEBHOOK_SECRET);
      break;
    case "campay":
      provider = new CampayProvider({
        baseUrl: e.CAMPAY_BASE_URL,
        username: required(e.CAMPAY_USERNAME, "CAMPAY_USERNAME"),
        password: required(e.CAMPAY_PASSWORD, "CAMPAY_PASSWORD"),
        webhookKey: required(e.CAMPAY_WEBHOOK_KEY, "CAMPAY_WEBHOOK_KEY"),
      });
      break;
    case "notchpay":
      provider = new NotchPayProvider({
        baseUrl: e.NOTCHPAY_BASE_URL,
        publicKey: required(e.NOTCHPAY_PUBLIC_KEY, "NOTCHPAY_PUBLIC_KEY"),
        privateKey: required(e.NOTCHPAY_PRIVATE_KEY, "NOTCHPAY_PRIVATE_KEY"),
        webhookHash: required(e.NOTCHPAY_WEBHOOK_HASH, "NOTCHPAY_WEBHOOK_HASH"),
      });
      break;
    case "fapshi":
      provider = new FapshiProvider({
        baseUrl: e.FAPSHI_BASE_URL,
        apiUser: required(e.FAPSHI_API_USER, "FAPSHI_API_USER"),
        apiKey: required(e.FAPSHI_API_KEY, "FAPSHI_API_KEY"),
        webhookToken: required(e.FAPSHI_WEBHOOK_TOKEN, "FAPSHI_WEBHOOK_TOKEN"),
      });
      break;
  }
  instances.set(name, provider);
  return provider;
}

/** For tests: inject a provider instance. */
export function setPaymentProvider(provider: PaymentProvider): void {
  instances.set(provider.name, provider);
}

export function isProviderName(v: string): v is ProviderName {
  return v === "mock" || v === "campay" || v === "notchpay" || v === "fapshi";
}

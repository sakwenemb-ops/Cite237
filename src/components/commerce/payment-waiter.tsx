"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import type { PaymentView } from "@/server/services/payments";

type Props = {
  initial: PaymentView;
  priceLabel: string;
  continueHref: string;
  retryHref: string;
  testMode: boolean;
};

const POLL_MS = 3000;
const MAX_WAIT_MS = 5 * 60_000;

export function PaymentWaiter({ initial, priceLabel, continueHref, retryHref, testMode }: Props) {
  const t = useTranslations("Checkout");
  const router = useRouter();
  const [payment, setPayment] = useState(initial);
  const [simulating, setSimulating] = useState(false);
  const started = useRef<number | null>(null);

  // Poll while pending (stops on its own after 5 minutes; the server-side cron keeps reconciling).
  useEffect(() => {
    if (payment.status !== "pending") return;
    started.current ??= Date.now();
    const id = setInterval(async () => {
      if (Date.now() - (started.current ?? Date.now()) > MAX_WAIT_MS) return clearInterval(id);
      try {
        const res = await fetch(`/api/payments/${payment.reference}`, { cache: "no-store" });
        if (res.ok) setPayment(await res.json());
      } catch {
        /* offline for a moment: keep polling */
      }
    }, POLL_MS);
    return () => clearInterval(id);
  }, [payment.status, payment.reference]);

  // On success, take the user back to where they were after a short confirmation.
  useEffect(() => {
    if (payment.status !== "successful") return;
    const id = setTimeout(() => {
      router.push(continueHref);
      router.refresh();
    }, 2000);
    return () => clearTimeout(id);
  }, [payment.status, continueHref, router]);

  async function simulate(outcome: "successful" | "failed") {
    setSimulating(true);
    try {
      const res = await fetch(`/api/dev/mock-payments/${payment.reference}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outcome }),
      });
      const body = await res.json();
      if (body.payment) setPayment(body.payment);
    } finally {
      setSimulating(false);
    }
  }

  if (payment.status === "successful") {
    return (
      <div role="status" className="space-y-4 rounded-[var(--radius-card)] bg-forest-700 p-6 text-white">
        <h2 className="font-sign text-[1.9rem]">{t("successTitle")}</h2>
        <p className="text-forest-100">{t("successText")}</p>
        <a href={continueHref} className={buttonClasses({ variant: "gold" })}>{t("continue")}</a>
      </div>
    );
  }

  if (payment.status === "failed" || payment.status === "expired") {
    return (
      <div role="status" className="space-y-4 rounded-[var(--radius-card)] bg-white p-6 ring-1 ring-line">
        <h2 className="font-sign text-[1.9rem] text-ink">{t("failedTitle")}</h2>
        <p className="text-muted">{payment.status === "expired" ? t("expiredText") : t("failedText")}</p>
        <a href={retryHref} className={buttonClasses({ variant: "primary" })}>{t("retry")}</a>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div role="status" aria-live="polite" className="space-y-4 rounded-[var(--radius-card)] bg-white p-6 ring-1 ring-line">
        {/* Pulsing phone: the one animated element, because it's what the user is waiting on. */}
        <div aria-hidden className="relative grid size-16 place-items-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-taxi-400/40" />
          <span className="relative grid size-14 place-items-center rounded-full bg-taxi-400 text-ink">
            <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="7" y="2" width="10" height="20" rx="2" />
              <path d="M11 18h2" strokeLinecap="round" />
            </svg>
          </span>
        </div>
        <h2 className="font-sign text-[1.9rem] text-ink">{t("waitingTitle")}</h2>
        <p className="text-lg text-ink">{t("waitingText", { price: priceLabel })}</p>
        <p className="text-sm text-muted">{t("waitingHelp")}</p>
        <p className="text-sm font-semibold text-forest-500">{t("checking")}</p>
      </div>
      {testMode && (
        <div className="flex flex-wrap gap-2 rounded-[var(--radius-card)] border-2 border-dashed border-line p-4">
          <button type="button" disabled={simulating} onClick={() => simulate("successful")} className={buttonClasses({ variant: "secondary" })}>
            {t("devApprove")}
          </button>
          <button type="button" disabled={simulating} onClick={() => simulate("failed")} className={buttonClasses({ variant: "ghost" })}>
            {t("devReject")}
          </button>
        </div>
      )}
    </div>
  );
}

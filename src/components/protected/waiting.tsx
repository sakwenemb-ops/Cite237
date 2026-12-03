"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/button";

/** While the Mobile Money prompt is open: refresh every 3 s for up to 5 minutes (the cron keeps checking after). */
export function Waiting({ reference, testMode }: { reference: string; testMode: boolean }) {
  const t = useTranslations("Protected");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      if (++n > 100) return clearInterval(id);
      router.refresh();
    }, 3000);
    return () => clearInterval(id);
  }, [router]);

  async function simulate(outcome: "successful" | "failed") {
    setBusy(true);
    await fetch(`/api/dev/mock-payments/${reference}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outcome }) });
    router.refresh();
    setBusy(false);
  }

  return (
    <div role="status" className="space-y-3 rounded-[var(--radius-card)] bg-taxi-100 p-5 ring-1 ring-taxi-400">
      <p className="font-bold text-ink">{t("approveOnPhone")}</p>
      <p className="text-sm text-ink">{t("approveHint")}</p>
      {testMode && (
        <div className="flex flex-wrap gap-2 border-t border-taxi-400 pt-3">
          <span className="w-full text-xs font-bold text-muted">{t("testMode")}</span>
          <button type="button" disabled={busy} onClick={() => simulate("successful")} className={buttonClasses({ variant: "primary" })}>{t("simulateOk")}</button>
          <button type="button" disabled={busy} onClick={() => simulate("failed")} className={buttonClasses({ variant: "secondary" })}>{t("simulateFail")}</button>
        </div>
      )}
    </div>
  );
}

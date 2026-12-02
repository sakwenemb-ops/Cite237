"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { detectNetwork, normalizeCameroonMobile } from "@/lib/phone";
import { startCheckoutAction, type CheckoutState } from "@/server/actions/commerce";

export function CheckoutForm(props: { productCode: string; listingId?: string; next?: string; defaultPhone: string; priceLabel: string }) {
  const t = useTranslations("Checkout");
  const locale = useLocale();
  const [state, action, pending] = useActionState<CheckoutState, FormData>(startCheckoutAction, {});
  // One key per checkout screen: retries of the same form reuse it, so only one payment is ever created.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [phone, setPhone] = useState(props.defaultPhone.replace(/^\+237/, ""));
  const e164 = normalizeCameroonMobile(phone);
  const network = e164 ? detectNetwork(e164) : null;

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="productCode" value={props.productCode} />
      <input type="hidden" name="listingId" value={props.listingId ?? ""} />
      <input type="hidden" name="next" value={props.next ?? ""} />
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <div className="space-y-2">
        <label htmlFor="phone" className="block font-bold text-ink">{t("phoneLabel")}</label>
        <div className="flex h-14 items-stretch overflow-hidden rounded-[var(--radius-control)] bg-white ring-2 ring-line focus-within:ring-forest-500">
          <span aria-hidden className="flex items-center border-r border-line bg-mist px-3 font-bold text-ink">+237</span>
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel-national"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-describedby="phone-hint network"
            className="min-w-0 flex-1 bg-transparent px-3 text-lg font-semibold tracking-wide text-ink outline-none"
          />
        </div>
        <p id="phone-hint" className="text-sm text-muted">{t("phoneHint")}</p>
        {network && (
          <p id="network" className="flex items-center gap-2 text-sm font-bold text-ink">
            <span aria-hidden className={`size-3 rounded-full ${network === "mtn" ? "bg-taxi-400" : network === "orange" ? "bg-orange-500" : "bg-line"}`} />
            {t(`network.${network}`)}
          </p>
        )}
      </div>

      {state.error && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">
          {t(`errors.${state.error}`)}
        </p>
      )}

      <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
        {pending ? t("paying") : t("pay", { price: props.priceLabel })}
      </button>
      <p className="text-center text-sm text-muted">{t("secure")}</p>
    </form>
  );
}

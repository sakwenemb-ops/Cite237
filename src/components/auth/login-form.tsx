"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { loginAction, type LoginState } from "@/server/actions/auth";

function formatDisplay(e164: string) {
  const d = e164.replace(/^\+237/, "");
  return `+237 ${d.slice(0, 1)} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
}

function useCountdown(until?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [until]);
  return until ? Math.min(60, Math.max(0, Math.ceil((until - now) / 1000))) : 0;
}

export function LoginForm() {
  const t = useTranslations("Auth");
  const next = useSearchParams().get("next") ?? "";
  const locale = useLocale();
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { step: "phone" });

  // Login state changed: full page load so every page (header, cached routes) is fresh.
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);
  const secondsLeft = useCountdown(state.resendAt);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.step === "code") codeRef.current?.focus();
  }, [state.step, state.resendAt]);

  const error = state.error && (
    <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">
      {t(`errors.${state.error.key}` as "errors.generic", state.error.values ?? {})}
    </p>
  );

  if (state.step === "done") {
    return <p role="status" className="font-semibold text-forest-500">{t("verifying")}</p>;
  }

  if (state.step === "phone") {
    return (
      <form action={action} className="space-y-5" noValidate>
        <input type="hidden" name="intent" value="send" />
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="locale" value={locale} />
        <div className="space-y-2">
          <label htmlFor="phone" className="block font-bold text-ink">{t("phoneLabel")}</label>
          <div className="flex h-14 items-stretch overflow-hidden rounded-[var(--radius-control)] bg-white ring-2 ring-line focus-within:ring-forest-500">
            <span className="flex items-center gap-2 border-r border-line bg-mist px-3 font-bold text-ink" aria-hidden>
              🇨🇲 +237
            </span>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              required
              maxLength={16}
              defaultValue={state.phone ? state.phone.replace(/^\+237/, "") : ""}
              aria-describedby="phone-hint"
              aria-invalid={state.error ? true : undefined}
              className="min-w-0 flex-1 bg-transparent px-3 text-lg font-semibold tracking-wide text-ink outline-none placeholder:font-normal placeholder:text-muted/60"
              placeholder="6 77 12 34 56"
            />
          </div>
          <p id="phone-hint" className="text-sm text-muted">{t("phoneHint")}</p>
        </div>
        {error}
        <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
          {pending ? t("sending") : t("sendCode")}
        </button>
      </form>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-muted">{t(state.channel === "whatsapp" ? "codeSentToWhatsApp" : "codeSentTo", { phone: formatDisplay(state.phone!) })}</p>
      <form action={action} className="space-y-5" noValidate>
        <input type="hidden" name="intent" value="verify" />
        <input type="hidden" name="next" value={next} />
        <input type="hidden" name="locale" value={locale} />
        <div className="space-y-2">
          <label htmlFor="code" className="block font-bold text-ink">{t("codeLabel")}</label>
          <input
            ref={codeRef}
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            required
            aria-invalid={state.error ? true : undefined}
            className="font-sign-tight h-16 w-full rounded-[var(--radius-control)] bg-white text-center text-[2rem] tracking-[0.5em] indent-[0.5em] text-ink ring-2 ring-line outline-none focus:ring-forest-500"
          />
        </div>
        {error}
        <button type="submit" disabled={pending} className={buttonClasses({ variant: "primary", size: "lg", className: "w-full" })}>
          {pending ? t("verifying") : t("verify")}
        </button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <form action={action}>
          <input type="hidden" name="intent" value="resend" />
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" disabled={pending || secondsLeft > 0} className="font-bold text-forest-500 underline-offset-4 hover:underline disabled:text-muted disabled:no-underline">
            {secondsLeft > 0 ? t("resendIn", { seconds: secondsLeft }) : t("resend")}
          </button>
        </form>
        {state.channel === "whatsapp" && state.smsAvailable && (
          <form action={action} className="basis-full">
            <input type="hidden" name="intent" value="sms" />
            <input type="hidden" name="locale" value={locale} />
            <button type="submit" disabled={pending || secondsLeft > 0} className="font-bold text-forest-500 underline-offset-4 hover:underline disabled:text-muted disabled:no-underline">
              {t("bySms")}
            </button>
          </form>
        )}
        <form action={action}>
          <input type="hidden" name="intent" value="change" />
          <button type="submit" className="font-semibold text-muted underline-offset-4 hover:text-ink hover:underline">
            {t("changeNumber")}
          </button>
        </form>
      </div>
    </div>
  );
}

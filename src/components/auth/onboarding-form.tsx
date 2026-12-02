"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect } from "react";
import { buttonClasses } from "@/components/ui/button";
import { onboardingAction, type OnboardingState } from "@/server/actions/auth";

const ROLES = ["tenant", "landlord", "agent"] as const;

export function OnboardingForm({ defaultName }: { defaultName?: string }) {
  const t = useTranslations("Auth");
  const next = useSearchParams().get("next") ?? "";
  const locale = useLocale();
  const [state, action, pending] = useActionState<OnboardingState, FormData>(onboardingAction, {});

  // Login state changed: full page load so every page (header, cached routes) is fresh.
  useEffect(() => {
    if (state.redirectTo) window.location.assign(state.redirectTo);
  }, [state.redirectTo]);

  return (
    // Keyed on the returned values: React resets forms after an action, this restores what was typed.
    <form key={JSON.stringify([state.fullName, state.role])} action={action} className="space-y-7">
      <input type="hidden" name="next" value={next} />
        <input type="hidden" name="locale" value={locale} />
      <div className="space-y-2">
        <label htmlFor="fullName" className="block font-bold text-ink">{t("nameLabel")}</label>
        <input
          id="fullName"
          name="fullName"
          autoComplete="name"
          required
          minLength={2}
          maxLength={80}
          defaultValue={state.fullName ?? defaultName ?? ""}
          placeholder={t("namePlaceholder")}
          aria-invalid={state.error?.key === "invalid_name" ? true : undefined}
          className="h-14 w-full rounded-[var(--radius-control)] bg-white px-4 text-lg text-ink ring-2 ring-line outline-none focus:ring-forest-500"
        />
        {state.error?.key === "invalid_name" && <p role="alert" className="text-sm font-medium text-danger">{t("invalid_name")}</p>}
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 font-bold text-ink">{t("roleLabel")}</legend>
        {ROLES.map((r) => (
          <label
            key={r}
            className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-card)] bg-white p-4 ring-2 ring-line has-[:checked]:bg-forest-50 has-[:checked]:ring-forest-500"
          >
            <input type="radio" name="role" value={r} defaultChecked={(state.role ?? "tenant") === r} className="mt-1 size-5 accent-[var(--color-forest-700)]" />
            <span>
              <span className="block font-bold text-ink">{t(`roles.${r}.title`)}</span>
              <span className="block text-sm text-muted">{t(`roles.${r}.text`)}</span>
            </span>
          </label>
        ))}
        <p className="text-sm text-muted">{t("roleFinal")}</p>
        {state.error?.key === "invalid_role" && <p role="alert" className="text-sm font-medium text-danger">{t("invalid_role")}</p>}
      </fieldset>

      {state.error?.key === "generic" && <p role="alert" className="text-sm font-medium text-danger">{t("errors.generic")}</p>}
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
        {t("finish")}
      </button>
    </form>
  );
}

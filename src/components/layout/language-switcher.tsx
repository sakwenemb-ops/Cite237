"use client";

import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";

const LABELS: Record<Locale, string> = { fr: "FR", en: "EN" };

export function LanguageSwitcher() {
  const t = useTranslations("Nav");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const [pending, startTransition] = useTransition();

  return (
    <div role="group" aria-label={t("language")} className="flex rounded-lg bg-surface p-0.5 text-sm font-semibold">
      {routing.locales.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={l === locale}
          disabled={pending}
          onClick={() =>
            startTransition(() =>
              // @ts-expect-error -- params always match the current pathname
              router.replace({ pathname, params }, { locale: l }),
            )
          }
          className={`min-w-11 rounded-md px-2.5 py-1.5 ${l === locale ? "bg-white text-brand-700 shadow-sm" : "text-muted hover:text-ink"}`}
        >
          {LABELS[l]}
        </button>
      ))}
    </div>
  );
}

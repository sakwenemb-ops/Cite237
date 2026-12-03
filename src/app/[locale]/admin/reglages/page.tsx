import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { ProductForm, SettingForm } from "@/components/admin/settings-forms";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname } from "@/i18n/navigation";
import { adminProducts, adminSettings } from "@/server/services/admin-settings";

export const metadata: Metadata = { robots: { index: false } };

export default function AdminSettingsPage({ params }: PageProps<"/[locale]/admin/reglages">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body params={params} />
      </Suspense>
    </Container>
  );
}

async function Body({ params }: { params: PageProps<"/[locale]/admin/reglages">["params"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/admin/reglages", locale }), ["admin"]);
  const [t, settings, items] = await Promise.all([getTranslations("Admin"), adminSettings(me.id), adminProducts(me.id)]);
  const box = "rounded-[var(--radius-card)] bg-white px-5 ring-1 ring-line";
  return (
    <div className="space-y-8">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("tabs.settings")}</h1>
      <AdminNav current="/admin/reglages" />

      <section aria-labelledby="prices" className="space-y-2">
        <h2 id="prices" className="text-lg font-bold text-ink">{t("pricesTitle")}</h2>
        <p className="text-sm text-muted">{t("pricesHint")}</p>
        <div className={`divide-y divide-line ${box}`}>
          {items.map((p) => (
            <ProductForm key={p.code} code={p.code} name={locale === "en" ? p.nameEn : p.nameFr} price={p.priceXaf} regular={p.regularPriceXaf} active={p.isActive} />
          ))}
        </div>
      </section>

      <section aria-labelledby="rules" className="space-y-2">
        <h2 id="rules" className="text-lg font-bold text-ink">{t("rulesTitle")}</h2>
        <div className={`divide-y divide-line ${box}`}>
          {settings.map((s) => (
            <SettingForm key={s.key} settingKey={s.key} value={s.value as number | boolean} spec={s.spec} />
          ))}
        </div>
      </section>
    </div>
  );
}

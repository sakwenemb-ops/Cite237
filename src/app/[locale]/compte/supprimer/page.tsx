import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { DeleteForm } from "@/components/account/delete-form";
import { Container } from "@/components/ui/primitives";
import { getPathname, redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/server/dal/session";

export const metadata: Metadata = { robots: { index: false } };

export default async function DeleteAccountPage({ params }: PageProps<"/[locale]/compte/supprimer">) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "DeleteAccount" });
  return (
    <Container className="max-w-xl py-8 sm:py-12">
      <h1 className="font-sign text-[2rem] text-ink sm:text-[2.6rem]">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body locale={locale} />
      </Suspense>
    </Container>
  );
}

async function Body({ locale }: { locale: "fr" | "en" }) {
  await connection();
  const user = await getSessionUser();
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: getPathname({ href: "/compte/supprimer", locale }) } }, locale });
  const t = await getTranslations("DeleteAccount");
  return (
    <div className="mt-6 space-y-5">
      <section className="space-y-2 rounded-[var(--radius-card)] bg-red-50 p-5">
        <h2 className="font-bold text-ink">{t("what")}</h2>
        <ul className="list-disc space-y-1 pl-5 text-ink">
          {(t.raw("erased") as string[]).map((x) => <li key={x}>{x}</li>)}
        </ul>
        <p className="text-sm text-ink">{t("kept")}</p>
        <p className="text-sm font-bold text-danger">{t("irreversible")}</p>
      </section>
      <DeleteForm />
    </div>
  );
}

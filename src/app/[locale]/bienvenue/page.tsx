import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { OnboardingForm } from "@/components/auth/onboarding-form";
import { redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/server/dal/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: (await rootLocale()) as "fr" | "en", namespace: "Auth" });
  return { title: t("welcomeTitle"), robots: { index: false } };
}

export default function WelcomePage() {
  const t = useTranslations("Auth");
  return (
    <AuthShell title={t("welcomeTitle")} subtitle={t("welcomeSubtitle")}>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-white" />}>
        <Gate />
      </Suspense>
    </AuthShell>
  );
}

async function Gate() {
  await connection();
  const locale = (await rootLocale()) as "fr" | "en";
  const user = await getSessionUser();
  if (!user) redirect({ href: "/connexion", locale });
  if (user!.onboarded) redirect({ href: "/compte", locale });
  return <OnboardingForm defaultName={user!.fullName ?? undefined} />;
}

import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/login-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: (await rootLocale()) as "fr" | "en", namespace: "Auth" });
  return { title: t("loginTitle"), robots: { index: false } };
}

export default function LoginPage() {
  const t = useTranslations("Auth");
  return (
    <AuthShell title={t("loginTitle")} subtitle={t("loginSubtitle")}>
      <Suspense fallback={<div className="h-48 animate-pulse rounded-[var(--radius-card)] bg-white" />}>
        <LoginForm />
      </Suspense>
      <p className="mt-8 text-sm text-muted">{t("terms")}</p>
    </AuthShell>
  );
}

import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { connection } from "next/server";
import { Suspense } from "react";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { Link, redirect } from "@/i18n/navigation";
import { logoutAction } from "@/server/actions/auth";
import { getSessionUser } from "@/server/dal/session";
import { db } from "@/server/db";
import { products } from "@/server/db/schema";
import { getContactBalance } from "@/server/services/contact";
import { getActivePlan } from "@/server/services/plans";
import { pendingRequestCount } from "@/server/services/viewings";
import { ChannelForm } from "@/components/visits/channel-form";
import { users } from "@/server/db/schema";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: (await rootLocale()) as "fr" | "en", namespace: "Auth" });
  return { title: t("accountTitle"), robots: { index: false } };
}

export default function AccountPage() {
  const t = useTranslations("Auth");
  return (
    <Container className="max-w-3xl py-10 sm:py-14">
      <Suspense fallback={<p className="text-muted">{t("loading")}</p>}>
        <Account />
      </Suspense>
    </Container>
  );
}

function maskPhone(e164: string) {
  const d = e164.replace(/^\+237/, "");
  return `+237 ${d.slice(0, 1)} ${d.slice(1, 3)} •• •• ${d.slice(7, 9)}`;
}

async function Account() {
  await connection();
  const locale = (await rootLocale()) as "fr" | "en";
  const user = await getSessionUser();
  if (!user) redirect({ href: { pathname: "/connexion", query: { next: locale === "en" ? "/en/account" : "/compte" } }, locale });
  if (!user!.onboarded) redirect({ href: "/bienvenue", locale });
  const u = user!;

  const isPublisher = u.role === "landlord" || u.role === "agent";
  const [t, tNav, tv, format, balance, plan, [prefs], pending] = await Promise.all([
    getTranslations("Auth"),
    getTranslations("Nav"),
    getTranslations("Visits"),
    getFormatter(),
    getContactBalance(u.id),
    getActivePlan(db, u.id),
    db.select({ channel: users.notifyChannel }).from(users).where(eq(users.id, u.id)),
    isPublisher ? pendingRequestCount(u.id) : Promise.resolve(0),
  ]);
  const [planProduct] = plan ? await db.select().from(products).where(eq(products.code, plan.productCode)) : [];
  const date = (d: Date) => format.dateTime(d, { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="space-y-8">
      <header className="flex items-center gap-4">
        <span aria-hidden className="font-sign grid size-16 shrink-0 place-items-center rounded-full bg-taxi-400 text-[1.6rem] text-ink">
          {(u.fullName ?? "?").trim().charAt(0).toUpperCase()}
        </span>
        <div>
          <h1 className="font-sign text-[1.9rem] text-ink sm:text-[2.4rem]">{t("hello", { name: u.fullName ?? "" })}</h1>
          <p className="text-muted">{t(`roleNames.${u.role}`)}</p>
        </div>
      </header>

      <dl className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] bg-white ring-1 ring-line">
        <Row label={t("phone")} value={maskPhone(u.phone)} />
        <Row label={t("accountType")} value={t(`roleNames.${u.role}`)} />
        {u.role === "tenant" ? (
          <Row
            label={t("contacts")}
            value={
              <>
                <span className="block">{t("credits", { count: balance.credits })}</span>
                <span className="block text-sm text-muted">{balance.passEndsAt ? t("passUntil", { date: date(balance.passEndsAt) }) : t("noPass")}</span>
              </>
            }
          />
        ) : null}
        {isPublisher ? (
          <Row
            label={t("plan")}
            value={plan && planProduct ? t("planUntil", { name: locale === "en" ? planProduct.nameEn : planProduct.nameFr, date: date(plan.currentPeriodEnd) }) : t("freePlan")}
          />
        ) : null}
      </dl>

      {pending > 0 && (
        <Link href="/mes-annonces" className="flex items-center justify-between rounded-[var(--radius-card)] bg-taxi-100 p-4 font-bold text-ink ring-1 ring-taxi-400 hover:bg-taxi-400">
          {tv("pendingRequests", { count: pending })} <span aria-hidden>→</span>
        </Link>
      )}

      <section aria-labelledby="channel" className="space-y-2 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
        <h2 id="channel" className="font-bold text-ink">{tv("channelTitle")}</h2>
        <p className="text-sm text-muted">{tv("channelHint")}</p>
        <ChannelForm current={prefs?.channel ?? "whatsapp"} />
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href="/mes-visites" className={buttonClasses({ variant: "secondary" })}>{tNav("myVisits")}</Link>
        <Link href="/favoris" className={buttonClasses({ variant: "secondary" })}>{tNav("favorites")}</Link>
        {u.role === "agent" && (
          <Link href="/compte/identite" className={buttonClasses({ variant: "secondary" })}>{tNav("identity")}</Link>
        )}
        {u.role === "verifier" && (
          <Link href="/verifications" className={buttonClasses({ variant: "primary" })}>{tNav("visits")}</Link>
        )}
        {u.role === "admin" && (
          <Link href="/admin" className={buttonClasses({ variant: "primary" })}>{tNav("admin")}</Link>
        )}
        {isPublisher && (
          <Link href="/mes-annonces" className={buttonClasses({ variant: "primary" })}>
            {tNav("myListings")}
          </Link>
        )}
        <Link href="/tarifs" className={buttonClasses({ variant: "gold" })}>
          {t("seePricing")}
        </Link>
        <form action={logoutAction}>
          <input type="hidden" name="locale" value={locale} />
          <button type="submit" className={buttonClasses({ variant: "secondary" })}>
            {t("logout")}
          </button>
        </form>
      </div>
      <p className="border-t border-line pt-6">
        <Link href="/compte/supprimer" className="text-sm font-semibold text-danger underline underline-offset-4">{tNav("deleteAccount")}</Link>
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-5 py-4 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-sm font-semibold text-muted">{label}</dt>
      <dd className="font-semibold text-ink">{value}</dd>
    </div>
  );
}

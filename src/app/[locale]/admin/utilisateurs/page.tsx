import type { Metadata } from "next";
import Form from "next/form";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { AdminNav } from "@/components/admin/admin-nav";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { resetStrikesAction, userStatusAction } from "@/server/actions/admin";
import { findUsers } from "@/server/services/admin";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/admin/utilisateurs">;

export default function AdminUsers({ params, searchParams }: P) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Users params={params} searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}

async function Users({ params, searchParams }: { params: P["params"]; searchParams: P["searchParams"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const self = getPathname({ href: "/admin/utilisateurs", locale });
  const me = await requireStaff(locale, self, ["admin"]);
  const raw = (await searchParams).q;
  const q = (Array.isArray(raw) ? raw[0] : raw ?? "").slice(0, 60);
  const [t, format, rows] = await Promise.all([getTranslations("Admin"), getFormatter(), findUsers(me.id, q)]);

  return (
    <div className="space-y-8">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("tabs.users")}</h1>
      <AdminNav current="/admin/utilisateurs" />
      <Form action={self} className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">{t("userSearch")}</label>
        <input id="q" name="q" defaultValue={q} placeholder={t("userSearch")} className="h-12 min-w-0 flex-1 rounded-[var(--radius-control)] bg-white px-4 ring-2 ring-line outline-none focus:ring-forest-500" />
        <button type="submit" className={buttonClasses({ variant: "primary" })}>{t("find")}</button>
      </Form>
      <p className="text-sm text-muted">{q ? t("userResults", { count: rows.length }) : t("latestUsers")}</p>

      <ul className="space-y-3">
        {rows.map((u) => (
          <li key={u.id} className="grid gap-4 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line md:grid-cols-[1fr_auto]">
            <div className="space-y-1">
              <p className="font-bold text-ink">
                {u.fullName ?? t("noName")}{" "}
                {u.status === "suspended" && <span className="ml-1 rounded-full bg-danger px-2 py-0.5 text-xs font-bold text-white">{t("suspended")}</span>}
              </p>
              <p className="text-sm text-muted">
                {u.phone} · {t(`roles.${u.role}`)} · {t("joined", { date: format.dateTime(u.createdAt, { day: "numeric", month: "short", year: "numeric" }) })}
              </p>
              <p className="text-sm text-muted">
                {t("listingsN", { count: u.listingCount })} · {t("paid", { amount: formatXAF(u.paid, locale) })} ·{" "}
                <span className={u.strikes > 0 ? "font-bold text-danger" : ""}>{t("strikes", { count: u.strikes })}</span>
              </p>
            </div>
            {u.id !== me.id && u.role !== "admin" && (
              <div className="space-y-3 md:w-72">
                {u.status === "active" ? (
                  <ActionForm action={userStatusAction} fields={{ userId: u.id, status: "suspended" }} reasonLabel={t("suspendReason")} buttons={[{ label: t("suspend"), variant: "danger" }]} />
                ) : (
                  <ActionForm action={userStatusAction} fields={{ userId: u.id, status: "active" }} buttons={[{ label: t("reactivate"), variant: "primary" }]} />
                )}
                {u.strikes > 0 && <ActionForm action={resetStrikesAction} fields={{ userId: u.id }} buttons={[{ label: t("resetStrikes") }]} />}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ListingDetail } from "@/server/services/contact";
import { protectedEligibility } from "@/server/services/protected";

/** Listing page: offer to pay the deposit through Cite237 (held until move-in). Hidden while the feature is off. */
export async function ProtectedBox({ listing, viewerId }: { listing: ListingDetail; viewerId: string | null }) {
  if (!viewerId || listing.isOwner) return null;
  const el = await protectedEligibility(viewerId, listing.id);
  if (!el.ok && (el.reason === "disabled" || el.reason === "own_listing" || el.reason === "not_live")) return null;
  const t = await getTranslations("Protected");
  return (
    <section aria-labelledby="protected-title" className="mt-4 space-y-3 rounded-[var(--radius-card)] bg-forest-900 p-5 text-white">
      <h2 id="protected-title" className="text-lg font-bold">{t("boxTitle")}</h2>
      <p className="text-sm text-forest-100">{t("boxIntro", { percent: el.ok ? el.feePercent : 3 })}</p>
      {el.ok ? (
        <Link href={{ pathname: "/paiement-protege/nouveau", query: { annonce: listing.id } }} className="inline-flex h-11 items-center rounded-[var(--radius-control)] bg-taxi-400 px-5 font-bold text-ink hover:bg-taxi-300">
          {t("boxCta")}
        </Link>
      ) : (
        <p className="rounded-[var(--radius-control)] bg-white/10 p-3 text-sm">{t(`notYet.${el.reason}`)}</p>
      )}
    </section>
  );
}

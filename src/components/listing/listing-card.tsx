import { useTranslations } from "next-intl";
import { PinIcon, ShieldIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import type { PublicListingCard } from "@/server/services/listings";

const TYPES = ["room", "studio", "apartment", "house", "duplex", "shop"] as const;
type PropertyType = (typeof TYPES)[number];

/** Until photos ship (Phase 3) the image area is typographic: what it is, in big signage letters. */
const TYPE_TONE: Record<PropertyType, string> = {
  room: "bg-mist text-forest-700",
  studio: "bg-forest-50 text-forest-700",
  apartment: "bg-forest-100 text-forest-900",
  house: "bg-forest-700 text-forest-50",
  duplex: "bg-forest-900 text-taxi-400",
  shop: "bg-taxi-100 text-ink",
};

export function ListingCard({ listing, locale }: { listing: PublicListingCard; locale: "fr" | "en" }) {
  const t = useTranslations("Listing");
  const type = (TYPES as readonly string[]).includes(listing.propertyType) ? (listing.propertyType as PropertyType) : "apartment";

  return (
    <article
      className={`@container group relative flex hover:ring-forest-500 h-full flex-col overflow-hidden rounded-[var(--radius-card)] bg-white ring-1 ${
        listing.featured ? "ring-2 ring-taxi-400" : "ring-line"
      }`}
    >
      {listing.featured && <div aria-hidden className="taxi-stripe h-2" />}
      <div className={`relative flex aspect-[16/10] flex-col justify-end p-4 ${listing.coverKey ? "bg-forest-900 text-white" : TYPE_TONE[type]}`}>
        {listing.coverKey ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- moderated WebP from our media route */}
            <img src={`/api/media/${listing.coverKey}`} alt="" loading="lazy" decoding="async" width={640} height={400} className="absolute inset-0 size-full object-cover" />
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/70 to-transparent" />
            <p className="relative text-sm font-bold">
              {t(`types.${type}`)}
              {listing.bedrooms > 0 && type !== "room" && type !== "studio" && <> · {t("bedrooms", { count: listing.bedrooms })}</>}
            </p>
          </>
        ) : (
          <>
            <p className={t(`types.${type}`).length > 8 ? "font-sign-tight text-[clamp(1.2rem,11cqi,2.3rem)]" : "font-sign text-[clamp(1.35rem,12.5cqi,2.3rem)]"}>
              {t(`types.${type}`)}
            </p>
            {listing.bedrooms > 0 && type !== "room" && type !== "studio" && (
              <p className="mt-1 text-sm font-semibold opacity-80">{t("bedrooms", { count: listing.bedrooms })}</p>
            )}
          </>
        )}
        <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-1.5">
          {listing.verified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-forest-700 shadow-sm ring-1 ring-forest-700/15">
              <ShieldIcon /> {t("verified")}
            </span>
          )}
          {listing.featured && (
            <span className="rounded-full bg-taxi-400 px-2.5 py-1 text-xs font-bold text-ink">{t("featured")}</span>
          )}
          {listing.verifiedAgent && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-bold text-forest-700">
              <ShieldIcon /> {t("verifiedAgent")}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-4">
        <p className="text-ink">
          <span className="font-sign-tight text-[1.35rem]">{formatXAF(listing.rentMonthly, locale)}</span>
          <span className="text-sm text-muted"> {t("perMonth")}</span>
        </p>
        <h3 className="line-clamp-2 text-[0.95rem] font-semibold leading-snug text-ink">
          {/* Stretched link: the whole card is clickable, with one accessible name. */}
          <Link href={{ pathname: "/logement/[id]", params: { id: listing.id } }} className="after:absolute after:inset-0 after:content-['']">
            {listing.title}
          </Link>
        </h3>
        <p className="mt-auto flex items-center gap-1 pt-2 text-sm font-medium text-forest-500">
          <PinIcon /> {listing.neighbourhood}
        </p>
      </div>
    </article>
  );
}

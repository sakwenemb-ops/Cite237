import { useTranslations } from "next-intl";
import { Badge, Card } from "@/components/ui/primitives";
import { HomeIcon, PinIcon, ShieldIcon, StarIcon } from "@/components/ui/icons";
import { formatXAF } from "@/lib/money";
import type { PublicListingCard } from "@/server/services/listings";

export function ListingCard({ listing, locale }: { listing: PublicListingCard; locale: "fr" | "en" }) {
  const t = useTranslations("Listing");
  return (
    <Card className={`flex h-full flex-col overflow-hidden ${listing.featured ? "ring-2 ring-gold-400" : ""}`}>
      {/* Photo placeholder until media upload ships (Phase 3) */}
      <div className="relative grid aspect-[4/3] place-items-center bg-brand-50 text-brand-500">
        <HomeIcon className="size-12" />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {listing.featured && (
            <Badge tone="gold">
              <StarIcon /> {t("featured")}
            </Badge>
          )}
          {listing.verifiedAgent && (
            <Badge tone="brand">
              <ShieldIcon /> {t("verifiedAgent")}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <p className="text-lg font-bold text-ink">
          {formatXAF(listing.rentMonthly, locale)}
          <span className="text-sm font-normal text-muted"> {t("perMonth")}</span>
        </p>
        <h3 className="line-clamp-2 font-semibold text-ink">{listing.title}</h3>
        <p className="mt-auto flex items-center gap-1 text-sm text-muted">
          <PinIcon /> {listing.neighbourhood}
        </p>
      </div>
    </Card>
  );
}

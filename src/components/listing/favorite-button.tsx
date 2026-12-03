import { getTranslations } from "next-intl/server";
import { toggleFavoriteAction } from "@/server/actions/favorites";

/** Heart on the listing page. A plain form: works before the page's JavaScript has loaded. */
export async function FavoriteButton({ listingId, saved, locale, returnTo }: { listingId: string; saved: boolean; locale: "fr" | "en"; returnTo: string }) {
  const t = await getTranslations("Favorites");
  return (
    <form action={toggleFavoriteAction}>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <button
        type="submit"
        aria-pressed={saved}
        className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold ring-2 ${saved ? "bg-taxi-100 text-ink ring-taxi-400" : "bg-white text-ink ring-line hover:ring-forest-500"}`}
      >
        <svg viewBox="0 0 24 24" className={`size-5 ${saved ? "fill-danger text-danger" : "fill-none text-ink"}`} stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.5 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2Z" strokeLinejoin="round" />
        </svg>
        {saved ? t("saved") : t("save")}
      </button>
    </form>
  );
}

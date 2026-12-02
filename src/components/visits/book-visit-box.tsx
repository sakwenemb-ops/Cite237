import { eq } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { getPathname, Link } from "@/i18n/navigation";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import type { ListingDetail } from "@/server/services/contact";
import { getSetting } from "@/server/services/settings";
import { myOpenViewingFor, openSlots } from "@/server/services/viewings";
import { BookForm } from "./book-form";
import { dayKey, dayLabel, timeLabel } from "./when";

/** Listing page: free visit booking under the contact box. */
export async function BookVisitBox({ listing, viewerId, locale }: { listing: ListingDetail; viewerId: string | null; locale: "fr" | "en" }) {
  const t = await getTranslations("Visits");
  const box = "mt-4 space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line";
  const title = <h2 id="book-title" className="text-lg font-bold text-ink">{t("boxTitle")}</h2>;

  if (listing.isOwner) {
    return (
      <section className={box} aria-labelledby="book-title">
        {title}
        <Link href={{ pathname: "/mes-annonces/[id]", params: { id: listing.id } }} className="font-bold text-forest-700 underline underline-offset-4">{t("manageSlots")}</Link>
      </section>
    );
  }
  if (!viewerId) {
    const next = getPathname({ href: { pathname: "/logement/[id]", params: { id: listing.id } }, locale });
    return (
      <section className={box} aria-labelledby="book-title">
        {title}
        <p className="text-sm text-muted">{t("loginToBook")}</p>
        <Link href={{ pathname: "/connexion", query: { next } }} className="font-bold text-forest-700 underline underline-offset-4">{t("login")}</Link>
      </section>
    );
  }

  const [mine, slots, requiresUnlock, [me]] = await Promise.all([
    myOpenViewingFor(viewerId, listing.id),
    openSlots(listing.id),
    getSetting(db, "viewingRequiresUnlock"),
    db.select({ phone: users.phone, channel: users.notifyChannel }).from(users).where(eq(users.id, viewerId)),
  ]);

  if (mine) {
    return (
      <section className={box} aria-labelledby="book-title">
        {title}
        <p role="status" className="rounded-[var(--radius-control)] bg-forest-50 p-3 font-semibold text-forest-900">
          {t(mine.status === "confirmed" ? "yourConfirmed" : "yourRequested", { when: `${dayLabel(mine.startsAt, locale)} ${timeLabel(mine.startsAt)}` })}
        </p>
        <Link href="/mes-visites" className="font-bold text-forest-700 underline underline-offset-4">{t("seeMyVisits")}</Link>
      </section>
    );
  }
  if (requiresUnlock && listing.contact.locked) {
    return (
      <section className={box} aria-labelledby="book-title">
        {title}
        <p className="text-sm text-muted">{t("unlockFirst")}</p>
      </section>
    );
  }
  if (slots.length === 0) {
    return (
      <section className={box} aria-labelledby="book-title">
        {title}
        <p className="text-sm text-muted">{t("noSlots")}</p>
      </section>
    );
  }

  const days = new Map<string, { label: string; slots: { id: string; label: string; remainingLabel: string }[] }>();
  for (const s of slots) {
    const k = dayKey(s.startsAt);
    if (!days.has(k)) days.set(k, { label: dayLabel(s.startsAt, locale), slots: [] });
    days.get(k)!.slots.push({ id: s.id, label: timeLabel(s.startsAt), remainingLabel: t("placesLeft", { count: s.remaining }) });
  }
  const d = me.phone.replace(/^\+237/, "");
  return (
    <section className={box} aria-labelledby="book-title">
      {title}
      <p className="text-sm text-muted">{t("boxIntro")}</p>
      <BookForm days={[...days.values()]} channel={me.channel} phoneLabel={`+237 ${d[0]} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`} />
    </section>
  );
}

import { getTranslations } from "next-intl/server";
import { requestTime } from "@/lib/clock";
import { cancelSlotAction, viewingAction } from "@/server/actions/viewings";
import { VIEWING_POLICY } from "@/server/domain/viewings";
import { slotsForOwner } from "@/server/services/viewings";
import { AddSlotForm } from "./add-slot-form";
import { VisitAction } from "./visit-action";
import { dayKey, dayLabel, timeLabel } from "./when";

const STATUS_TONE: Record<string, string> = {
  requested: "bg-taxi-400 text-ink",
  confirmed: "bg-forest-700 text-white",
  completed: "bg-mist text-ink",
  no_show: "bg-red-50 text-danger",
};

/** Owner: offer visit times and answer requests. */
export async function OwnerVisits({ ownerId, listingId, live, locale }: { ownerId: string; listingId: string; live: boolean; locale: "fr" | "en" }) {
  const [t, slots] = await Promise.all([getTranslations("Visits"), slotsForOwner(ownerId, listingId)]);
  const now = requestTime();
  const minDate = dayKey(new Date(now + VIEWING_POLICY.minLeadMinutes * 60_000));
  const maxDate = dayKey(new Date(now + VIEWING_POLICY.maxDaysAhead * 86_400_000));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t("ownerIntro")}</p>
      {live ? <AddSlotForm listingId={listingId} minDate={minDate} maxDate={maxDate} /> : <p className="text-sm text-muted">{t("onlyLive")}</p>}
      {slots.length === 0 ? (
        <p className="text-sm text-muted">{t("noSlotsYet")}</p>
      ) : (
        <ul className="space-y-3">
          {slots.map((s) => {
            const started = s.startsAt.getTime() <= now;
            const open = s.bookings.filter((b) => b.status === "requested" || b.status === "confirmed").length;
            return (
              <li key={s.id} className="space-y-3 rounded-[var(--radius-control)] p-4 ring-1 ring-line">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-bold text-ink first-letter:uppercase">{dayLabel(s.startsAt, locale)} · {timeLabel(s.startsAt)}–{timeLabel(s.endsAt)}</p>
                  <p className="text-sm text-muted">{t("booked", { count: open, capacity: s.capacity })}</p>
                </div>
                {s.bookings.length > 0 && (
                  <ul className="divide-y divide-line">
                    {s.bookings.map((b) => (
                      <li key={b.id} className="space-y-2 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{b.tenantName ?? t("someone")}</span>
                          <a href={`tel:${b.tenantPhone}`} className="text-sm font-bold text-forest-700 underline">{b.tenantPhone.replace(/^\+237(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+237 $1 $2 $3 $4 $5")}</a>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_TONE[b.status]}`}>{t(`status.${b.status}`)}</span>
                        </div>
                        {b.note && <p className="text-sm text-muted">« {b.note} »</p>}
                        {b.status === "requested" && (
                          <VisitAction
                            action={viewingAction}
                            fields={{ viewingId: b.id }}
                            buttons={[
                              { label: t("confirm"), value: "confirm", variant: "primary" },
                              { label: t("decline"), value: "decline", variant: "danger", askReason: true },
                            ]}
                          />
                        )}
                        {b.status === "confirmed" && !started && (
                          <VisitAction action={viewingAction} fields={{ viewingId: b.id }} buttons={[{ label: t("cancelVisit"), value: "cancel", variant: "ghost", askReason: true }]} />
                        )}
                        {b.status === "confirmed" && started && (
                          <VisitAction
                            action={viewingAction}
                            fields={{ viewingId: b.id }}
                            buttons={[
                              { label: t("markDone"), value: "complete", variant: "primary" },
                              { label: t("markNoShow"), value: "no_show" },
                            ]}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!started && (
                  <VisitAction action={cancelSlotAction} fields={{ slotId: s.id }} buttons={[{ label: t("removeSlot"), value: "remove", variant: "ghost", askReason: open > 0 }]} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

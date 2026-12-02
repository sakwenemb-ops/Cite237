/** Yaoundé-time labels for visit slots (the server may run in another time zone). */
const TZ = "Africa/Douala";
export const dayKey = (d: Date) => new Date(d.getTime() + 3600_000).toISOString().slice(0, 10);
export const dayLabel = (d: Date, locale: "fr" | "en") =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: TZ }).format(d);
export const timeLabel = (d: Date) => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d);

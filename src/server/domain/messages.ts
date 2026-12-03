/**
 * Every outgoing WhatsApp/SMS message. Each one has:
 * - the text (FR/EN) used for SMS and for the mock;
 * - the name of the WhatsApp template to get approved in WhatsApp Manager (category "Utility"),
 *   with its variables in order ({{1}}, {{2}}, …). docs/WHATSAPP_TEMPLATES.md lists them for submission.
 */
export type Locale = "fr" | "en";

type Def<P extends string> = { params: readonly P[]; fr: (p: Record<P, string>) => string; en: (p: Record<P, string>) => string };
const def = <P extends string>(params: readonly P[], fr: Def<P>["fr"], en: Def<P>["en"]): Def<P> => ({ params, fr, en });

export const TEMPLATES = {
  viewing_requested_owner: def(
    ["tenant", "title", "when", "link"] as const,
    (p) => `Cite237 : ${p.tenant} souhaite visiter « ${p.title} » le ${p.when}. Confirmez ou refusez ici : ${p.link}`,
    (p) => `Cite237: ${p.tenant} would like to visit "${p.title}" on ${p.when}. Confirm or decline here: ${p.link}`,
  ),
  viewing_confirmed_tenant: def(
    ["title", "when", "place", "phone", "link"] as const,
    (p) => `Cite237 : visite confirmée pour « ${p.title} » le ${p.when}. Lieu : ${p.place}. Propriétaire : ${p.phone}. Détails : ${p.link}`,
    (p) => `Cite237: visit confirmed for "${p.title}" on ${p.when}. Place: ${p.place}. Owner: ${p.phone}. Details: ${p.link}`,
  ),
  viewing_declined_tenant: def(
    ["title", "when", "reason", "link"] as const,
    (p) => `Cite237 : la visite de « ${p.title} » le ${p.when} n'est pas possible (${p.reason}). Choisissez un autre créneau : ${p.link}`,
    (p) => `Cite237: the visit to "${p.title}" on ${p.when} isn't possible (${p.reason}). Pick another time: ${p.link}`,
  ),
  viewing_cancelled_by_tenant: def(
    ["tenant", "title", "when"] as const,
    (p) => `Cite237 : ${p.tenant} a annulé sa visite de « ${p.title} » du ${p.when}.`,
    (p) => `Cite237: ${p.tenant} cancelled their visit to "${p.title}" on ${p.when}.`,
  ),
  viewing_cancelled_by_owner: def(
    ["title", "when", "reason", "link"] as const,
    (p) => `Cite237 : le propriétaire a annulé la visite de « ${p.title} » du ${p.when} (${p.reason}). Autres créneaux : ${p.link}`,
    (p) => `Cite237: the owner cancelled the visit to "${p.title}" on ${p.when} (${p.reason}). Other times: ${p.link}`,
  ),
  viewing_reminder_tenant: def(
    ["title", "when", "place", "phone"] as const,
    (p) => `Rappel Cite237 : visite de « ${p.title} » le ${p.when}. Lieu : ${p.place}. Propriétaire : ${p.phone}. Ne payez jamais de frais de visite.`,
    (p) => `Cite237 reminder: visit to "${p.title}" on ${p.when}. Place: ${p.place}. Owner: ${p.phone}. Never pay a viewing fee.`,
  ),
  viewing_reminder_owner: def(
    ["tenant", "phone", "title", "when"] as const,
    (p) => `Rappel Cite237 : ${p.tenant} (${p.phone}) vient visiter « ${p.title} » le ${p.when}.`,
    (p) => `Cite237 reminder: ${p.tenant} (${p.phone}) is coming to visit "${p.title}" on ${p.when}.`,
  ),
  kyc_approved: def(
    ["link"] as const,
    (p) => `Cite237 : votre identité d'agent est vérifiée. Avec le forfait Agent Pro, vos annonces affichent le badge « Agent vérifié » : ${p.link}`,
    (p) => `Cite237: your agent identity is verified. With the Pro Agent plan, your listings show the "Verified agent" badge: ${p.link}`,
  ),
  kyc_rejected: def(
    ["reason", "link"] as const,
    (p) => `Cite237 : vérification d'identité refusée (${p.reason}). Vous pouvez renvoyer vos documents : ${p.link}`,
    (p) => `Cite237: identity check refused (${p.reason}). You can send your documents again: ${p.link}`,
  ),
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export type TemplateParams<K extends TemplateKey> = Record<(typeof TEMPLATES)[K]["params"][number], string>;

/** WhatsApp variables can't contain new lines or long runs of spaces, and max ~1000 chars. */
const clean = (v: string) => v.replace(/\s+/g, " ").trim().slice(0, 200) || "-";

export function renderText<K extends TemplateKey>(key: K, locale: Locale, params: TemplateParams<K>): string {
  const t = TEMPLATES[key] as unknown as Def<string>;
  const p = Object.fromEntries(t.params.map((k) => [k, clean(String((params as Record<string, string>)[k] ?? ""))]));
  return (locale === "en" ? t.en : t.fr)(p);
}

export function whatsappTemplate<K extends TemplateKey>(key: K, locale: Locale, params: TemplateParams<K>) {
  const t = TEMPLATES[key] as unknown as Def<string>;
  return { name: key, language: locale === "en" ? "en" : "fr", params: t.params.map((k) => clean(String((params as Record<string, string>)[k] ?? ""))) };
}

/** "jeudi 3 décembre à 10:00" — always Yaoundé time, whatever the server's time zone. */
export function formatWhen(d: Date, locale: Locale): string {
  const date = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Douala" }).format(d);
  const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Douala" }).format(d);
  return locale === "en" ? `${date} at ${time}` : `${date} à ${time}`;
}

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
  protected_held_tenant: def(
    ["amount", "title", "date", "link"] as const,
    (p) => `Cite237 : paiement protégé reçu, ${p.amount} pour « ${p.title} ». L'argent est gardé jusqu'à votre entrée dans le logement. Confirmez l'entrée ou signalez un problème avant le ${p.date} : ${p.link}`,
    (p) => `Cite237: protected payment received, ${p.amount} for "${p.title}". The money is held until you move in. Confirm move-in or report a problem before ${p.date}: ${p.link}`,
  ),
  protected_held_landlord: def(
    ["tenant", "amount", "title", "date"] as const,
    (p) => `Cite237 : ${p.tenant} a payé ${p.amount} pour « ${p.title} ». L'argent vous sera versé dès qu'il confirme son entrée, au plus tard le ${p.date} sauf litige.`,
    (p) => `Cite237: ${p.tenant} paid ${p.amount} for "${p.title}". You'll be paid as soon as they confirm move-in, by ${p.date} at the latest unless there's a dispute.`,
  ),
  protected_release_soon_tenant: def(
    ["amount", "title", "date", "link"] as const,
    (p) => `Rappel Cite237 : les ${p.amount} payés pour « ${p.title} » seront versés au propriétaire le ${p.date}. Un problème ? Signalez-le avant : ${p.link}`,
    (p) => `Cite237 reminder: the ${p.amount} paid for "${p.title}" will be paid to the owner on ${p.date}. A problem? Report it before then: ${p.link}`,
  ),
  protected_dispute_landlord: def(
    ["tenant", "title", "amount"] as const,
    (p) => `Cite237 : ${p.tenant} a signalé un problème pour « ${p.title} ». Les ${p.amount} restent bloqués pendant que Cite237 examine. Nous vous appellerons.`,
    (p) => `Cite237: ${p.tenant} reported a problem with "${p.title}". The ${p.amount} stay on hold while Cite237 reviews it. We'll call you.`,
  ),
  protected_paid_out: def(
    ["amount", "title", "phone"] as const,
    (p) => `Cite237 : ${p.amount} envoyés sur votre Mobile Money ${p.phone} pour « ${p.title} ».`,
    (p) => `Cite237: ${p.amount} sent to your Mobile Money ${p.phone} for "${p.title}".`,
  ),
  protected_decision: def(
    ["title", "outcome"] as const,
    (p) => `Cite237 : décision pour le paiement protégé « ${p.title} » : ${p.outcome}`,
    (p) => `Cite237: decision on the protected payment for "${p.title}": ${p.outcome}`,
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

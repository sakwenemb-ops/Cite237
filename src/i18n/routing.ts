import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["fr", "en"],
  defaultLocale: "fr",
  // French lives at "/", English at "/en/...".
  localePrefix: "as-needed",
  // Localised URLs: /tarifs (fr) ↔ /en/pricing (en)
  pathnames: {
    "/": "/",
    "/tarifs": { fr: "/tarifs", en: "/pricing" },
    "/recherche": { fr: "/recherche", en: "/search" },
    "/connexion": { fr: "/connexion", en: "/login" },
    "/bienvenue": { fr: "/bienvenue", en: "/welcome" },
    "/compte": { fr: "/compte", en: "/account" },
    "/logement/[id]": { fr: "/logement/[id]", en: "/listing/[id]" },
    "/paiement": { fr: "/paiement", en: "/checkout" },
    "/paiement/[reference]": { fr: "/paiement/[reference]", en: "/checkout/[reference]" },
    "/mes-visites": { fr: "/mes-visites", en: "/my-visits" },
    "/mes-annonces": { fr: "/mes-annonces", en: "/my-listings" },
    "/mes-annonces/nouvelle": { fr: "/mes-annonces/nouvelle", en: "/my-listings/new" },
    "/mes-annonces/[id]": { fr: "/mes-annonces/[id]", en: "/my-listings/[id]" },
    "/verifications": "/verifications",
    "/verifications/[taskId]": "/verifications/[taskId]",
    "/admin": "/admin",
    "/admin/annonces": { fr: "/admin/annonces", en: "/admin/listings" },
    "/admin/utilisateurs": { fr: "/admin/utilisateurs", en: "/admin/users" },
    "/admin/paiements": { fr: "/admin/paiements", en: "/admin/payments" },
    "/admin/proteges": { fr: "/admin/proteges", en: "/admin/protected" },
    "/paiement-protege/nouveau": { fr: "/paiement-protege/nouveau", en: "/protected-payment/new" },
    "/paiement-protege/[reference]": { fr: "/paiement-protege/[reference]", en: "/protected-payment/[reference]" },
    "/admin/verifications": "/admin/verifications",
  },
});

export type Locale = (typeof routing.locales)[number];

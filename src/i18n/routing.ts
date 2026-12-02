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
    "/connexion": { fr: "/connexion", en: "/login" },
    "/bienvenue": { fr: "/bienvenue", en: "/welcome" },
    "/compte": { fr: "/compte", en: "/account" },
    "/logement/[id]": { fr: "/logement/[id]", en: "/listing/[id]" },
    "/paiement": { fr: "/paiement", en: "/checkout" },
    "/paiement/[reference]": { fr: "/paiement/[reference]", en: "/checkout/[reference]" },
  },
});

export type Locale = (typeof routing.locales)[number];

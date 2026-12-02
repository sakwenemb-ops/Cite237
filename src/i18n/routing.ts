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
  },
});

export type Locale = (typeof routing.locales)[number];

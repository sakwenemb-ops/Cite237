import { sql } from "drizzle-orm";
import type { DbOrTx } from "./index";
import { cities, neighbourhoods, products } from "./schema";
import { LAUNCH_CATALOG } from "@/server/domain/catalog";

const YAOUNDE_NEIGHBOURHOODS = [
  "Bastos", "Biyem-Assi", "Odza", "Emana", "Ngousso", "Omnisport", "Essos", "Mvog-Mbi",
  "Nkolbisson", "Mendong", "Efoulan", "Etoudi", "Santa Barbara", "Simbock", "Ekounou", "Nkoabang",
];
const DOUALA_NEIGHBOURHOODS = ["Bonamoussadi", "Bonapriso", "Akwa", "Makepe", "Kotto", "Logpom", "Bonaberi", "Deido"];

const slugify = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/**
 * Idempotent: inserts missing products and places. For existing products it refreshes names, durations and
 * features but never prices or the on/off switch, which admins set from /admin/reglages.
 */
export async function seedReferenceData(database: DbOrTx) {
  for (const p of LAUNCH_CATALOG) {
    const values = {
      code: p.code,
      kind: p.kind,
      audience: p.audience,
      nameFr: p.nameFr,
      nameEn: p.nameEn,
      priceXaf: p.priceXaf,
      regularPriceXaf: p.regularPriceXaf ?? null,
      durationDays: p.durationDays ?? null,
      creditQuantity: p.creditQuantity ?? null,
      features: p.features ?? {},
      sortOrder: p.sortOrder,
    };
    const descriptive = { kind: values.kind, audience: values.audience, nameFr: values.nameFr, nameEn: values.nameEn, durationDays: values.durationDays, creditQuantity: values.creditQuantity, features: values.features, sortOrder: values.sortOrder };
    await database.insert(products).values(values).onConflictDoUpdate({ target: products.code, set: descriptive });
  }

  for (const [slug, name, hoods, active] of [
    ["yaounde", "Yaoundé", YAOUNDE_NEIGHBOURHOODS, true],
    ["douala", "Douala", DOUALA_NEIGHBOURHOODS, true],
  ] as const) {
    const [city] = await database
      .insert(cities)
      .values({ slug, name, isActive: active })
      .onConflictDoUpdate({ target: cities.slug, set: { name: sql`excluded.name` } })
      .returning();
    for (const n of hoods) {
      await database
        .insert(neighbourhoods)
        .values({ cityId: city.id, slug: slugify(n), name: n })
        .onConflictDoNothing();
    }
  }
}

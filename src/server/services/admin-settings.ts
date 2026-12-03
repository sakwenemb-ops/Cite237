import { asc, eq } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { auditLog, platformSettings, products } from "@/server/db/schema";
import { EDITABLE_SETTINGS, isEditableSetting, parsePrice, parseSettingValue, type EditableSetting } from "@/server/domain/settings";
import { AppError } from "@/server/errors";
import { requireAdmin } from "./admin";
import { getSetting } from "./settings";

export async function adminSettings(adminId: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const keys = Object.keys(EDITABLE_SETTINGS) as EditableSetting[];
  return Promise.all(keys.map(async (key) => ({ key, spec: EDITABLE_SETTINGS[key], value: await getSetting(database, key) })));
}

export async function updateSetting(adminId: string, key: string, raw: string, database: Db = db) {
  await requireAdmin(database, adminId);
  if (!isEditableSetting(key)) throw new AppError("invalid_input", "unknown_setting");
  const r = parseSettingValue(key, raw);
  if (!r.ok) throw new AppError("invalid_input", r.reason);
  const before = await getSetting(database, key);
  await database.transaction(async (tx) => {
    await tx.insert(platformSettings).values({ key, value: r.value }).onConflictDoUpdate({ target: platformSettings.key, set: { value: r.value } });
    await tx.insert(auditLog).values({ actorId: adminId, entityType: "setting", entityId: key, action: "setting_changed", metadata: { from: before, to: r.value } });
  });
}

export async function adminProducts(adminId: string, database: Db = db) {
  await requireAdmin(database, adminId);
  return database.select().from(products).orderBy(asc(products.sortOrder));
}

/** New prices apply to the next purchases only: payments already started keep their price snapshot. */
export async function updateProduct(adminId: string, code: string, input: { price: string; regular: string; active: boolean }, database: Db = db) {
  await requireAdmin(database, adminId);
  const r = parsePrice(input.price, input.regular);
  if (!r.ok) throw new AppError("invalid_input", r.reason);
  await database.transaction(async (tx) => {
    const [before] = await tx.select().from(products).where(eq(products.code, code)).for("update");
    if (!before) throw new AppError("not_found", "product_not_found");
    await tx.update(products).set({ priceXaf: r.price, regularPriceXaf: r.regular, isActive: input.active }).where(eq(products.code, code));
    await tx.insert(auditLog).values({
      actorId: adminId,
      entityType: "product",
      entityId: code,
      action: "price_changed",
      metadata: { from: { price: before.priceXaf, regular: before.regularPriceXaf, active: before.isActive }, to: { price: r.price, regular: r.regular, active: input.active } },
    });
  });
}

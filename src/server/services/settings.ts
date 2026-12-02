import { eq } from "drizzle-orm";
import { type DbOrTx } from "@/server/db";
import { platformSettings } from "@/server/db/schema";
import { DEFAULT_SETTINGS, type SettingKey } from "@/server/domain/catalog";

export async function getSetting<K extends SettingKey>(db: DbOrTx, key: K): Promise<(typeof DEFAULT_SETTINGS)[K]> {
  const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
  return (row?.value as (typeof DEFAULT_SETTINGS)[K] | undefined) ?? DEFAULT_SETTINGS[key];
}

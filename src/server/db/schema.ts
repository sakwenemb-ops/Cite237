import { pgTable, uuid, text, timestamp } from "drizzle-orm/pg-core";

// Temporary smoke-test table — replaced by the real schema in Phase 0/1.
export const envCheck = pgTable("env_check", {
  id: uuid("id").primaryKey().defaultRandom(),
  note: text("note").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

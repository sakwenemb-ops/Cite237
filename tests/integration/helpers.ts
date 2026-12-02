import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { listings, neighbourhoods, paymentTransactions, platformSettings, properties, users } from "@/server/db/schema";
import { seedReferenceData } from "@/server/db/seed";
import { MockPaymentProvider, setPaymentProvider } from "@/server/providers/payments";
import { handlePaymentWebhook, startPurchase } from "@/server/services/payments";

export const mock = new MockPaymentProvider("mock-webhook-secret");

export async function resetDb() {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public' and tablename not like '__drizzle%'`,
  );
  await db.execute(sql.raw(`truncate ${rows.map((r) => `"${r.tablename}"`).join(", ")} restart identity cascade`));
  await seedReferenceData(db);
  setPaymentProvider(mock);
}

let phoneCounter = 0;
export async function createUser(role: "tenant" | "landlord" | "agent" | "verifier" | "admin", extra: Partial<typeof users.$inferInsert> = {}) {
  phoneCounter++;
  const phone = `+2376770${String(phoneCounter).padStart(5, "0")}`;
  const [u] = await db
    .insert(users)
    .values({ phone, phoneVerifiedAt: new Date(), fullName: `${role} ${phoneCounter}`, role, ...extra })
    .returning();
  return u;
}

export async function createPublishedListing(publisherId: string, title = "Appartement 2 chambres à Odza") {
  const [n] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, "odza"));
  const [publisher] = await db.select().from(users).where(eq(users.id, publisherId));
  const [p] = await db.insert(properties).values({ ownerId: publisherId, neighbourhoodId: n.id, type: "apartment", bedrooms: 2 }).returning();
  const [l] = await db
    .insert(listings)
    .values({
      propertyId: p.id,
      publisherId,
      title,
      description: "Bel appartement sécurisé, forage, parking.",
      rentMonthly: 120000,
      contactPhone: publisher.phone,
      contactWhatsapp: publisher.phone,
      status: "published",
      publishedAt: new Date(),
    })
    .returning();
  return l;
}

/** Full happy path through the real webhook pipeline. */
export async function buy(userId: string, productCode: string, listingId?: string) {
  const started = await startPurchase({
    userId,
    productCode,
    phone: "677123456",
    idempotencyKey: randomUUID(),
    targetListingId: listingId,
  });
  const providerRef = await providerRefOf(started.reference);
  mock.settle(providerRef, "successful");
  const outcome = await handlePaymentWebhook("mock", mock.buildWebhook(providerRef));
  return { started, outcome, providerRef };
}

export async function providerRefOf(reference: string) {
  const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.reference, reference));
  return tx.providerReference!;
}

export async function setSetting(key: string, value: unknown) {
  await db
    .insert(platformSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value } });
}

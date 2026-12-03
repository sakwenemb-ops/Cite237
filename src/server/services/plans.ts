import { and, desc, eq, gt, lte } from "drizzle-orm";
import { type DbOrTx } from "@/server/db";
import { products, userSubscriptions, type PlanFeatures } from "@/server/db/schema";

export type ActivePlan = {
  subscriptionId: string;
  productCode: string;
  audience: "tenant" | "landlord" | "agent" | "all";
  features: PlanFeatures;
  currentPeriodEnd: Date;
};

/** The subscription period covering `now`, if any (queued future periods are ignored). */
export async function getActivePlan(db: DbOrTx, userId: string, now = new Date()): Promise<ActivePlan | null> {
  const [row] = await db
    .select({
      subscriptionId: userSubscriptions.id,
      productCode: products.code,
      audience: products.audience,
      features: products.features,
      currentPeriodEnd: userSubscriptions.currentPeriodEnd,
    })
    .from(userSubscriptions)
    .innerJoin(products, eq(products.id, userSubscriptions.productId))
    .where(
      and(
        eq(userSubscriptions.userId, userId),
        eq(userSubscriptions.status, "active"),
        lte(userSubscriptions.currentPeriodStart, now),
        gt(userSubscriptions.currentPeriodEnd, now),
      ),
    )
    .orderBy(desc(userSubscriptions.currentPeriodEnd))
    .limit(1);
  return row ?? null;
}

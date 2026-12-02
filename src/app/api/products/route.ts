import { asc, eq } from "drizzle-orm";
import { connection, NextResponse } from "next/server";
import { db } from "@/server/db";
import { products } from "@/server/db/schema";

/** GET /api/products — the public price list (boosts, passes, plans). */
export async function GET() {
  await connection(); // prices change in the DB: always read fresh
  const rows = await db
    .select({
      code: products.code,
      kind: products.kind,
      audience: products.audience,
      nameFr: products.nameFr,
      nameEn: products.nameEn,
      priceXaf: products.priceXaf,
      regularPriceXaf: products.regularPriceXaf,
      durationDays: products.durationDays,
      creditQuantity: products.creditQuantity,
      features: products.features,
    })
    .from(products)
    .where(eq(products.isActive, true))
    .orderBy(asc(products.sortOrder));
  return NextResponse.json({ products: rows });
}

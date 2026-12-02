import { eq } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { paymentTransactions } from "@/server/db/schema";
import { getPaymentProvider, MockPaymentProvider } from "@/server/providers/payments";
import { handlePaymentWebhook } from "@/server/services/payments";
import { mockPaymentsEnabled } from "@/server/providers/payments/mock-enabled";

const Body = z.object({ outcome: z.enum(["successful", "failed"]) });

/**
 * DEV ONLY — simulates the customer approving/rejecting the Mobile Money prompt,
 * then delivers a signed webhook through the real webhook pipeline.
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/dev/mock-payments/[reference]">) {
  if (!mockPaymentsEnabled()) return NextResponse.json({ ok: false }, { status: 404 });
  const { reference } = await ctx.params;
  const { outcome } = Body.parse(await req.json());
  const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.reference, reference));
  const mock = getPaymentProvider("mock");
  if (!tx?.providerReference || !(mock instanceof MockPaymentProvider)) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  mock.settle(tx.providerReference, outcome);
  const result = await handlePaymentWebhook("mock", mock.buildWebhook(tx.providerReference));
  return NextResponse.json(result, { status: result.httpStatus });
}

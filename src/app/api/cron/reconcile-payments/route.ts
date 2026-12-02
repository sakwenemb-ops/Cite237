import { connection, NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/server/providers/payments/crypto";
import { reconcilePendingPayments } from "@/server/services/payments";

/** Run every minute: `Authorization: Bearer $CRON_SECRET`. Safety net for lost webhooks. */
export async function GET(req: NextRequest) {
  await connection(); // never prerender: this job must run on every call
  const secret = env().CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await reconcilePendingPayments()) });
}

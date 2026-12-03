import { connection, NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/server/providers/payments/crypto";
import { runProtectedJobs } from "@/server/services/protected";

/**
 * Run every 5 minutes: `Authorization: Bearer $CRON_SECRET`.
 * Protected payments: re-check pending collections, remind tenants the day before release,
 * release automatically after the hold period, send and check payouts.
 */
export async function GET(req: NextRequest) {
  await connection();
  const secret = env().CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await runProtectedJobs()) });
}

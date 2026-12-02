import { connection, NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { safeEqual } from "@/server/providers/payments/crypto";
import { runViewingJobs } from "@/server/services/viewings";

/**
 * Run every 5 minutes: `Authorization: Bearer $CRON_SECRET`.
 * Visit reminders (24 h / 2 h), unanswered requests, and sending/retrying queued WhatsApp/SMS messages.
 */
export async function GET(req: NextRequest) {
  await connection();
  const secret = env().CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await runViewingJobs()) });
}

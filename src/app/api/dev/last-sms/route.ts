import { NextResponse, type NextRequest } from "next/server";
import { connection } from "next/server";
import { getMessagingProvider, MockMessagingProvider } from "@/server/providers/messaging";
import { normalizeCameroonMobile } from "@/lib/phone";

/** DEV/TEST ONLY — the last SMS or WhatsApp message the mock "sent" to a number (`?channel=whatsapp` to filter). 404 in production. */
export async function GET(req: NextRequest) {
  await connection();
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_MOCK_SMS !== "true") {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  const to = normalizeCameroonMobile(req.nextUrl.searchParams.get("to") ?? "");
  const provider = getMessagingProvider();
  if (!to || !(provider instanceof MockMessagingProvider)) return NextResponse.json({ ok: false }, { status: 404 });
  const ch = req.nextUrl.searchParams.get("channel");
  const msg = provider.lastTo(to, ch === "sms" || ch === "whatsapp" ? ch : undefined);
  return NextResponse.json({
    ok: !!msg,
    text: msg?.text ?? null,
    channel: msg?.channel ?? null,
    template: msg?.template?.name ?? null,
    code: msg?.text.match(/\b(\d{6})\b/)?.[1] ?? null,
  });
}

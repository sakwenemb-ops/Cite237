import { NextResponse, type NextRequest } from "next/server";
import { isProviderName } from "@/server/providers/payments";
import { handlePaymentWebhook } from "@/server/services/payments";
import { reportError } from "@/server/observability";

/**
 * Aggregator callbacks: /api/webhooks/payments/{campay|notchpay|fapshi}
 * Accepts POST (JSON or form) and GET (query string), because aggregators differ.
 * Returns 200 for processed/duplicate/unknown so providers stop retrying;
 * 500 only when we want a redelivery (e.g. the status API was unreachable).
 */
async function handle(req: NextRequest, ctx: RouteContext<"/api/webhooks/payments/[provider]">) {
  const { provider } = await ctx.params;
  if (!isProviderName(provider) || (provider === "mock" && process.env.NODE_ENV === "production")) {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  const rawBody = req.method === "POST" ? await req.text() : "";
  if (rawBody.length > 64_000) return NextResponse.json({ ok: false }, { status: 413 });

  try {
    const outcome = await handlePaymentWebhook(provider, {
      rawBody,
      headers: req.headers,
      query: req.nextUrl.searchParams,
    });
    return NextResponse.json({ ok: outcome.httpStatus === 200, result: outcome.result }, { status: outcome.httpStatus });
  } catch (err) {
    void reportError(err, { where: "webhook error" });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export const POST = handle;
export const GET = handle;

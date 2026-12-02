import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { noStore, toErrorResponse } from "@/server/http";
import { getPaymentForUser } from "@/server/services/payments";

/** GET /api/payments/{reference} — payer polls this on the "approve on your phone" screen. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/payments/[reference]">) {
  try {
    const user = await requireUser();
    const { reference } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(reference)) throw new AppError("not_found", "Paiement introuvable");
    return noStore(NextResponse.json(await getPaymentForUser(user.id, reference)));
  } catch (err) {
    return toErrorResponse(err);
  }
}

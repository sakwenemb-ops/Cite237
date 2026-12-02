import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { noStore, toErrorResponse } from "@/server/http";
import { unlockContact } from "@/server/services/contact";

/**
 * POST /api/listings/{id}/unlock
 * Uses (in order) an existing unlock, an active pass, or a single credit.
 * 402 { code: "payment_required", options: [...] } → show the paywall.
 */
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/listings/[id]/unlock">) {
  try {
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("not_found", "Annonce introuvable");
    return noStore(NextResponse.json(await unlockContact(user.id, id)));
  } catch (err) {
    return toErrorResponse(err);
  }
}

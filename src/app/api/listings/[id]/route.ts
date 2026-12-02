import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { noStore, toErrorResponse } from "@/server/http";
import { getListingForViewer } from "@/server/services/contact";

/** GET /api/listings/{id} — full details for everyone; contact fields only for entitled viewers. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/listings/[id]">) {
  try {
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("not_found", "Annonce introuvable");
    const viewer = await getSessionUser();
    const detail = await getListingForViewer(id, viewer ? { id: viewer.id, role: viewer.role } : null);
    // Responses differ per viewer: never cache them in shared caches.
    return noStore(NextResponse.json(detail));
  } catch (err) {
    return toErrorResponse(err);
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { toErrorResponse } from "@/server/http";
import { whatsappRedirectUrl } from "@/server/services/contact";

/** GET /api/listings/{id}/whatsapp — counts the click, then redirects to wa.me with a Cite237 message. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/listings/[id]/whatsapp">) {
  try {
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("not_found", "Annonce introuvable");
    const res = NextResponse.redirect(await whatsappRedirectUrl(user.id, id), 302);
    res.headers.set("Cache-Control", "private, no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  } catch (err) {
    return toErrorResponse(err);
  }
}

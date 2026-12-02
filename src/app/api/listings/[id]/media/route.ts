import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/server/dal/session";
import { MEDIA_POLICY } from "@/server/domain/images";
import { AppError } from "@/server/errors";
import { noStore, toErrorResponse } from "@/server/http";
import { addListingPhoto } from "@/server/services/media";

/**
 * POST /api/listings/{id}/media — multipart form with one "photo" file.
 * (A route handler rather than a Server Action: photos exceed the 1 MB action body limit.)
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/listings/[id]/media">) {
  try {
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new AppError("not_found", "listing_not_found");

    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > MEDIA_POLICY.maxUploadBytes + 64 * 1024) throw new AppError("invalid_input", "too_large");

    const form = await req.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) throw new AppError("invalid_input", "missing_file");
    if (file.size > MEDIA_POLICY.maxUploadBytes) throw new AppError("invalid_input", "too_large");

    const media = await addListingPhoto(user.id, id, Buffer.from(await file.arrayBuffer()));
    return noStore(NextResponse.json(media, { status: 201 }));
  } catch (err) {
    return toErrorResponse(err);
  }
}

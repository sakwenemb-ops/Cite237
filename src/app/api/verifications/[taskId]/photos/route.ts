import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/server/dal/session";
import { MEDIA_POLICY } from "@/server/domain/images";
import { AppError } from "@/server/errors";
import { noStore, toErrorResponse } from "@/server/http";
import { addEvidencePhoto } from "@/server/services/verification";

/** POST /api/verifications/{taskId}/photos — evidence photo from the assigned verifier ("photo" field). */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/verifications/[taskId]/photos">) {
  try {
    const user = await requireUser();
    const { taskId } = await ctx.params;
    if (!/^[0-9a-f-]{36}$/i.test(taskId)) throw new AppError("not_found", "task_not_found");
    if (Number(req.headers.get("content-length") ?? 0) > MEDIA_POLICY.maxUploadBytes + 64 * 1024) throw new AppError("invalid_input", "too_large");
    const file = (await req.formData()).get("photo");
    if (!(file instanceof File)) throw new AppError("invalid_input", "missing_file");
    const p = await addEvidencePhoto(user.id, taskId, Buffer.from(await file.arrayBuffer()));
    return noStore(NextResponse.json({ id: p.id }, { status: 201 }));
  } catch (err) {
    return toErrorResponse(err);
  }
}

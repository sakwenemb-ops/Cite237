import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { toErrorResponse } from "@/server/http";
import { submitKyc } from "@/server/services/kyc";

const MAX = 12 * 1024 * 1024;
async function file(form: FormData, key: string): Promise<Buffer | null> {
  const f = form.get(key);
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > MAX) throw new AppError("invalid_input", "too_large");
  return Buffer.from(await f.arrayBuffer());
}

/** POST /api/kyc — multipart: idType, last4, agencyName, front, back, selfie (photos shrunk on the phone first). */
export async function POST(req: NextRequest) {
  try {
    const user = await getSessionUser();
    if (!user) throw new AppError("unauthenticated", "login_required");
    const form = await req.formData();
    const s = (k: string) => String(form.get(k) ?? "").slice(0, 100);
    const row = await submitKyc(user.id, { idType: s("idType"), last4: s("last4"), agencyName: s("agencyName") }, { front: await file(form, "front"), back: await file(form, "back"), selfie: await file(form, "selfie") });
    return NextResponse.json({ ok: true, status: row.status });
  } catch (err) {
    return toErrorResponse(err);
  }
}

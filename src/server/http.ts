import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "./errors";
import { reportError } from "@/server/observability";

/** Uniform JSON errors for route handlers. Unknown errors are logged and hidden. */
export function toErrorResponse(err: unknown): NextResponse {
  unstable_rethrow(err); // let Next.js internal control-flow errors through
  if (err instanceof AppError) {
    return NextResponse.json({ error: { code: err.code, message: err.message, ...err.details } }, { status: err.httpStatus });
  }
  if (err instanceof ZodError) {
    return NextResponse.json({ error: { code: "invalid_input", issues: err.issues.map((i) => i.path.join(".")) } }, { status: 400 });
  }
  void reportError(err, { where: "unhandled error" });
  return NextResponse.json({ error: { code: "internal", message: "Erreur interne" } }, { status: 500 });
}

export function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

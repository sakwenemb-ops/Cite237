import { NextResponse, type NextRequest } from "next/server";
import { connection } from "next/server";
import { getSessionUser } from "@/server/dal/session";
import { readMediaForViewer } from "@/server/services/media";

/** GET /api/media/listings/{listingId}/{uuid}.webp — public once moderated; otherwise owner-only. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/media/[...key]">) {
  await connection();
  const { key } = await ctx.params;
  const storageKey = key.join("/");
  if (!/^listings\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/i.test(storageKey)) return new NextResponse(null, { status: 404 });

  const viewer = await getSessionUser();
  const file = await readMediaForViewer(storageKey, viewer?.id ?? null);
  if (!file) return new NextResponse(null, { status: 404 });

  return new NextResponse(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.data.byteLength),
      // Keys are immutable (new upload = new key). Private drafts must never sit in shared caches.
      "Cache-Control": file.isPublic ? "public, max-age=31536000, immutable" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

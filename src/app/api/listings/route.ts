import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { toErrorResponse } from "@/server/http";
import { searchListings } from "@/server/services/listings";

const Query = z.object({
  neighbourhoodId: z.string().uuid().optional(),
  cityId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** GET /api/listings — public search. Featured listings first. Never contains contact fields. */
export async function GET(req: NextRequest) {
  try {
    const q = Query.parse(Object.fromEntries(req.nextUrl.searchParams));
    return NextResponse.json({ listings: await searchListings(q) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

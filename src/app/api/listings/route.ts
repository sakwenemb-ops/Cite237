import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseSearchParams } from "@/server/domain/search";
import { toErrorResponse } from "@/server/http";
import { countListings, searchListings } from "@/server/services/listings";

const Query = z.object({
  neighbourhoodId: z.string().uuid().optional(),
  cityId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

/**
 * GET /api/listings — public search. Accepts the same filters as the /recherche page
 * (type, prix_min, prix_max, chambres, verifiee, tri). Never contains contact fields.
 */
export async function GET(req: NextRequest) {
  try {
    const params = Object.fromEntries(req.nextUrl.searchParams);
    const q = Query.parse({ neighbourhoodId: params.neighbourhoodId, cityId: params.cityId, limit: params.limit, offset: params.offset });
    const f = parseSearchParams(params);
    const query = { ...q, types: f.types, minRent: f.minRent, maxRent: f.maxRent, minBedrooms: f.minBedrooms, verifiedOnly: f.verifiedOnly, sort: f.sort };
    const [listings, total] = await Promise.all([searchListings(query), countListings(query)]);
    return NextResponse.json({ listings, total });
  } catch (err) {
    return toErrorResponse(err);
  }
}

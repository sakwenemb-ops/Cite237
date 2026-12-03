import { and, asc, eq, sql } from "drizzle-orm";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import sharp from "sharp";
import { db } from "@/server/db";
import { listingMedia, listings, neighbourhoods, properties } from "@/server/db/schema";
import { getStorage } from "@/server/providers/storage";
import { reportError } from "@/server/observability";

const UUID = /^[0-9a-f-]{36}$/i;
const TYPES: Record<string, [string, string]> = {
  room: ["Chambre", "Room"], studio: ["Studio", "Studio"], apartment: ["Appartement", "Apartment"],
  house: ["Maison", "House"], duplex: ["Duplex", "Duplex"], shop: ["Boutique", "Shop"],
};

/**
 * Link preview picture for WhatsApp, Facebook… (1200×630): cover photo, rent, neighbourhood.
 * Public fields only, never contact details. Only published listings.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/og/listing/[id]">) {
  await connection();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const en = new URL(req.url).searchParams.get("lang") === "en";

  const [l] = await db
    .select({
      title: listings.title,
      rent: listings.rentMonthly,
      hood: neighbourhoods.name,
      type: properties.type,
      verified: sql<boolean>`(${listings.verificationExpiresAt} > now())`,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .where(and(eq(listings.id, id), eq(listings.status, "published")))
    .limit(1);
  if (!l) return new Response("Not found", { status: 404 });

  let photo: string | null = null;
  try {
    const [cover] = await db
      .select({ key: listingMedia.storageKey })
      .from(listingMedia)
      .where(and(eq(listingMedia.listingId, id), eq(listingMedia.moderationStatus, "clean")))
      .orderBy(asc(listingMedia.sortOrder), asc(listingMedia.createdAt))
      .limit(1);
    const file = cover ? await getStorage().get(cover.key) : null;
    if (file) {
      const jpg = await sharp(file.data).resize(560, 630, { fit: "cover" }).jpeg({ quality: 78 }).toBuffer();
      photo = `data:image/jpeg;base64,${jpg.toString("base64")}`;
    }
  } catch (err) {
    void reportError(err, { where: "og image photo" });
  }

  const price = `${new Intl.NumberFormat("fr-FR").format(l.rent).replace(/ /g, " ")} FCFA`;
  const type = (TYPES[l.type] ?? TYPES.apartment)[en ? 1 : 0];
  const green = "#0f4d3b";
  const taxi = "#ffc72c";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: green, color: "white" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "56px 56px 48px", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 40, fontWeight: 800 }}>
            <div style={{ width: 60, height: 60, borderRadius: 16, background: taxi, display: "flex", alignItems: "center", justifyContent: "center", color: green }}>
              <svg width="34" height="34" viewBox="0 0 24 24"><path d="M3 11 12 3l9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" fill={green} /></svg>
            </div>
            <div style={{ display: "flex" }}>cite<span style={{ color: taxi }}>237</span></div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", gap: 12 }}>
              <div style={{ background: "rgba(255,255,255,0.14)", padding: "8px 18px", borderRadius: 999, fontSize: 28 }}>{type}</div>
              {l.verified && <div style={{ background: "white", color: green, padding: "8px 18px", borderRadius: 999, fontSize: 28, fontWeight: 700 }}>{en ? "Verified" : "Vérifiée"}</div>}
            </div>
            <div style={{ fontSize: 46, fontWeight: 700, lineHeight: 1.15, display: "flex" }}>{l.title.length > 70 ? `${l.title.slice(0, 68)}…` : l.title}</div>
            <div style={{ fontSize: 30, color: "#cfe3d9", display: "flex" }}>{l.hood}, Yaoundé</div>
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <div style={{ fontSize: 64, fontWeight: 800, color: taxi }}>{price}</div>
            <div style={{ fontSize: 30, color: "#cfe3d9" }}>{en ? "/ month" : "/ mois"}</div>
          </div>
        </div>
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} width={560} height={630} alt="" style={{ objectFit: "cover" }} />
        ) : (
          <div style={{ width: 24, height: "100%", display: "flex", background: `repeating-linear-gradient(180deg, ${taxi} 0 40px, #0b1f18 40px 80px)` }} />
        )}
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=3600" } },
  );
}

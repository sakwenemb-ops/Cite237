import { devices, expect, test } from "@playwright/test";
import { completeLogin, demoListingId, freshIp, testDb } from "./helpers";

// A real small Android (360 px wide), common in Cameroon.
const s8 = devices["Galaxy S8"];
test.use({ viewport: s8.viewport, userAgent: s8.userAgent, deviceScaleFactor: s8.deviceScaleFactor, isMobile: s8.isMobile, hasTouch: s8.hasTouch, locale: "fr-FR" });

test("no page scrolls sideways on a small phone", async ({ page, context }) => {
  // Worst case: a wide system font (DejaVu Sans, the Linux default) instead of the phone's Roboto.
  await page.addInitScript(() =>
    document.addEventListener("DOMContentLoaded", () => {
      const st = document.createElement("style");
      st.textContent = ":root{--font-sans:'DejaVu Sans',Verdana,sans-serif}";
      document.head.append(st);
    }),
  );
  const id = await demoListingId("Bastos");
  const wide: string[] = [];
  const check = async (path: string) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(200);
    const w = await page.evaluate(() => document.documentElement.scrollWidth);
    if (w > 360) wide.push(`${path} (${w}px)`);
  };
  for (const p of ["/", "/recherche", `/logement/${id}`, "/tarifs", "/connexion", "/conditions"]) await check(p);

  // A landlord with a long listing title (the dashboard card used to overflow).
  await freshIp(context);
  await page.goto("/connexion");
  const phone = await completeLogin(page, { name: "Hélène Owona", role: "landlord" });
  const db = testDb();
  const { rows: [owner] } = await db.query("select id from users where phone = $1", [`+237${phone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'essos'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms) values ($1, $2, 'apartment', 2) returning id", [owner.id, hood.id]);
  await db.query(
    `insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, contact_whatsapp, status)
     values ($1, $2, 'Appartement 2 chambres très lumineux et spacieux à Essos', 'Description suffisante.', 95000, $3, $3, 'draft')`,
    [prop.id, owner.id, `+237${phone}`],
  );
  for (const p of ["/mes-annonces", "/mes-annonces/nouvelle", "/compte", "/mes-visites", "/en"]) await check(p);
  expect(wide).toEqual([]);
});

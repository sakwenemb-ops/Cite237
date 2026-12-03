import { expect, test, type Page } from "@playwright/test";
import { completeLogin, freshIp, randomIp, testDb } from "./helpers";

/** A date N days from now, in Yaoundé (UTC+1), as YYYY-MM-DD. */
const yaoundeDate = (days: number) => new Date(Date.now() + 3600_000 + days * 86_400_000).toISOString().slice(0, 10);

async function lastMessage(page: Page, phone: string, channel: "whatsapp" | "sms" = "whatsapp") {
  let body: { text: string | null; template: string | null } = { text: null, template: null };
  await expect
    .poll(async () => {
      body = await (await page.request.get(`/api/dev/last-sms?to=${phone}&channel=${channel}`)).json();
      return body.text ?? "";
    })
    .not.toBe("");
  return body;
}

test("owner offers a time → house hunter books → owner confirms on WhatsApp link → address shared", async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  await freshIp(context);
  const stamp = Date.now() % 1_000_000;
  const title = `Appartement visite Omnisport ${stamp}`;

  // Owner with a live listing.
  await page.goto("/connexion");
  const ownerPhone = await completeLogin(page, { name: "Béatrice Owona", role: "landlord" });
  const db = testDb();
  const { rows: [owner] } = await db.query("select id from users where phone = $1", [`+237${ownerPhone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'omnisport'");
  const { rows: [prop] } = await db.query(
    "insert into properties (owner_id, neighbourhood_id, type, bedrooms, landmark_address) values ($1, $2, 'apartment', 2, 'Derrière la pharmacie du stade, immeuble bleu') returning id",
    [owner.id, hood.id],
  );
  const { rows: [listing] } = await db.query(
    "insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status, published_at) values ($1, $2, $3, 'Deux chambres, salon, cuisine.', 110000, $4, 'published', now()) returning id",
    [prop.id, owner.id, title, `+237${ownerPhone}`],
  );

  // Owner offers Saturday-ish 10:00, 2 places.
  await page.goto(`/mes-annonces/${listing.id}`);
  const visits = page.getByRole("region", { name: "Visites" });
  await visits.getByLabel("Jour").fill(yaoundeDate(3));
  await visits.getByLabel("Heure").selectOption("10:00");
  await visits.getByLabel("Personnes maximum").selectOption("2");
  await visits.getByRole("button", { name: "Proposer cette heure" }).click();
  await expect(visits.getByText("0 / 2 inscrits")).toBeVisible();

  // House hunter: has seen the number (unlock), books the visit.
  const tenantCtx = await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
  const tenant = await tenantCtx.newPage();
  await tenant.goto("/connexion");
  const tenantPhone = await completeLogin(tenant, { name: "Serge Mballa" });
  const { rows: [t] } = await db.query("select id from users where phone = $1", [`+237${tenantPhone}`]);
  await db.query("insert into contact_unlocks (user_id, listing_id, source) values ($1, $2, 'admin')", [t.id, listing.id]);

  await tenant.goto(`/logement/${listing.id}`);
  const box = tenant.getByRole("region", { name: "Visiter ce logement" });
  await box.getByText("10:00", { exact: true }).click();
  await box.getByLabel("Un mot pour le propriétaire").fill("Je viens avec mon frère");
  await expect(box.getByLabel("WhatsApp")).toBeChecked();
  await box.getByRole("button", { name: "Demander la visite" }).click();
  await expect(tenant.getByText(/Demande envoyée pour .* 10:00/)).toBeVisible();

  // Owner is told on WhatsApp, with a link to the listing's manage page.
  const toOwner = await lastMessage(page, ownerPhone);
  expect(toOwner.template).toBe("viewing_requested_owner");
  expect(toOwner.text).toContain(`Serge Mballa souhaite visiter « ${title} »`);
  expect(toOwner.text).toContain(`/mes-annonces/${listing.id}`);

  // Owner confirms.
  await page.reload();
  await expect(visits.getByText("« Je viens avec mon frère »")).toBeVisible();
  await visits.getByRole("button", { name: "Confirmer" }).click();
  await expect(visits.getByText("Confirmée", { exact: true })).toBeVisible();

  // House hunter gets the exact place and the number, on WhatsApp and in "Mes visites".
  const toTenant = await lastMessage(tenant, tenantPhone);
  expect(toTenant.template).toBe("viewing_confirmed_tenant");
  expect(toTenant.text).toContain("Derrière la pharmacie du stade, immeuble bleu");
  await tenant.goto("/mes-visites");
  await expect(tenant.getByText("Omnisport, Derrière la pharmacie du stade, immeuble bleu")).toBeVisible();
  await expect(tenant.getByText("Ne payez jamais de frais de visite", { exact: false })).toBeVisible();

  // House hunter cancels → owner told.
  await tenant.getByRole("button", { name: "Annuler ma visite" }).click();
  await expect(tenant.getByText("Annulée", { exact: true })).toBeVisible();
  expect((await lastMessage(page, ownerPhone)).text).toContain("Serge Mballa a annulé sa visite");
});

test("without the owner's number, booking asks to see it first; logged out asks to log in", async ({ page, context }) => {
  await freshIp(context);
  const { rows: [l] } = await testDb().query("select l.id from listings l join users u on u.id = l.publisher_id and u.status = 'active' where l.status = 'published' order by l.created_at limit 1");
  await page.goto(`/logement/${l.id}`);
  await expect(page.getByRole("region", { name: "Visiter ce logement" }).getByText("Connectez-vous pour réserver une visite gratuite.")).toBeVisible();
  await page.goto("/connexion");
  await completeLogin(page, { name: "Chercheur Sans Contact" });
  await page.goto(`/logement/${l.id}`);
  await expect(page.getByText("Voyez d'abord le numéro du propriétaire", { exact: false })).toBeVisible();
});

test("account page: choose SMS instead of WhatsApp", async ({ page, context }) => {
  await freshIp(context);
  await page.goto("/connexion");
  await completeLogin(page, { name: "Préfère SMS" });
  await page.goto("/compte");
  await page.getByLabel("SMS", { exact: true }).check();
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Préférence enregistrée.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("SMS", { exact: true })).toBeChecked();
});

import { expect, test, type Browser, type Page } from "@playwright/test";
import { completeLogin, createStaff, freshIp, loginExisting, randomIp, testDb } from "./helpers";

test.describe.configure({ mode: "serial" });

const setEnabled = (on: boolean) =>
  testDb().query("insert into platform_settings (key, value) values ('protectedPaymentsEnabled', $1::jsonb) on conflict (key) do update set value = excluded.value", [JSON.stringify(on)]);

test.beforeAll(() => setEnabled(true));
test.afterAll(() => setEnabled(false));

async function lastWhatsApp(page: Page, phone: string, contains: string) {
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dev/last-sms?to=${phone}&channel=whatsapp`)).json()).text as string | null) ?? "")
    .toContain(contains);
}

/** Landlord with a payout number and a live listing; tenant who visited it. */
async function scene(browser: Browser, page: Page, stamp: number) {
  await page.goto("/connexion");
  const landlordPhone = await completeLogin(page, { name: "Hélène Ngo", role: "landlord" });
  await page.goto("/compte");
  await page.getByLabel("Numéro MTN ou Orange Money").fill("699112233");
  await page.getByLabel("Nom du titulaire du compte").fill("Hélène Ngo");
  await page.getByRole("button", { name: "Enregistrer" }).first().click();
  await expect(page.getByText("Numéro de versement enregistré.")).toBeVisible();

  const db = testDb();
  const { rows: [landlord] } = await db.query("select id from users where phone = $1", [`+237${landlordPhone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'biyem-assi'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms) values ($1, $2, 'apartment', 2) returning id", [landlord.id, hood.id]);
  const title = `Appartement protégé Biyem-Assi ${stamp}`;
  const { rows: [listing] } = await db.query(
    "insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status, published_at) values ($1, $2, $3, 'Deux chambres, eau et courant.', 150000, $4, 'published', now()) returning id",
    [prop.id, landlord.id, title, `+237${landlordPhone}`],
  );

  const tCtx = await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
  const tenant = await tCtx.newPage();
  await tenant.goto("/connexion");
  const tenantPhone = await completeLogin(tenant, { name: "Alain Fouda" });
  const { rows: [t] } = await db.query("select id from users where phone = $1", [`+237${tenantPhone}`]);
  const { rows: [slot] } = await db.query("insert into availability_slots (listing_id, starts_at, ends_at) values ($1, now() - interval '1 day', now() - interval '23 hours') returning id", [listing.id]);
  await db.query("insert into viewings (listing_id, slot_id, tenant_id, status, confirmed_at) values ($1, $2, $3, 'completed', now() - interval '2 days')", [listing.id, slot.id, t.id]);
  return { landlordPhone, tenantPhone, tenant, listingId: listing.id as string, title };
}

async function payDeposit(tenant: Page, listingId: string) {
  await tenant.goto(`/logement/${listingId}`);
  await tenant.getByRole("region", { name: "Payer la caution en sécurité" }).getByRole("link", { name: "Payer de façon protégée" }).click();
  await tenant.getByLabel("Montant convenu avec le propriétaire (FCFA)").fill("150000");
  await expect(tenant.getByText("4 500 FCFA", { exact: true })).toBeVisible(); // 3 %
  await tenant.getByRole("button", { name: "Payer 154 500 FCFA" }).click();
  await expect(tenant.getByText("Validez le paiement sur votre téléphone.")).toBeVisible();
  await tenant.getByRole("button", { name: "Simuler : validé" }).click();
  await expect(tenant.getByText("Argent gardé", { exact: true })).toBeVisible();
}

test("pay deposit → held → tenant moves in → landlord paid on Mobile Money", async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  await freshIp(context);
  const s = await scene(browser, page, Date.now() % 1_000_000);

  await payDeposit(s.tenant, s.listingId);
  await expect(s.tenant.getByText(/Argent reçu et gardé par Cite237/)).toBeVisible();
  await lastWhatsApp(page, s.landlordPhone, "Alain Fouda a payé 150 000");

  // Landlord sees it in their account, without the tenant's fee.
  await page.goto("/compte");
  await page.getByRole("region", { name: "Paiements protégés" }).getByRole("link").first().click();
  await expect(page.getByText(/Le locataire a payé/)).toBeVisible();
  await expect(page.getByText("Versement sur +237 6 99 11 22 33.")).toBeVisible();

  // Tenant confirms move-in.
  await s.tenant.getByRole("button", { name: "Je suis entré dans le logement" }).click();
  await s.tenant.getByText("J'ai les clés et le logement correspond", { exact: false }).click();
  await s.tenant.getByRole("button", { name: "Verser au propriétaire" }).click();
  await expect(s.tenant.getByText("Terminé", { exact: true })).toBeVisible();
  await expect(s.tenant.getByText("Versé au propriétaire.", { exact: true })).toBeVisible();
  await lastWhatsApp(page, s.landlordPhone, "150 000 FCFA envoyés sur votre Mobile Money +237 6 99 11 22 33");
});

test("problem reported → money frozen → admin refunds the tenant in full", async ({ page, context, browser }) => {
  test.setTimeout(120_000);
  await freshIp(context);
  const s = await scene(browser, page, Date.now() % 1_000_000);
  await payDeposit(s.tenant, s.listingId);

  await s.tenant.getByRole("button", { name: "Signaler un problème" }).click();
  await s.tenant.getByLabel("Quel est le problème ?").selectOption("no_keys");
  await s.tenant.getByLabel("Expliquez ce qui s'est passé").fill("Le propriétaire ne répond plus et ne donne pas les clés.");
  await s.tenant.getByRole("button", { name: "Bloquer l'argent et signaler" }).click();
  await expect(s.tenant.getByText("Problème signalé : l'argent est bloqué.")).toBeVisible();
  await lastWhatsApp(page, s.landlordPhone, "a signalé un problème");

  const aCtx = await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
  const admin = await aCtx.newPage();
  await loginExisting(admin, await createStaff("admin", "Admin Litiges"));
  await admin.goto("/admin/proteges");
  const card = admin.getByRole("listitem").filter({ hasText: s.title });
  await expect(card.getByText("Je n'ai pas reçu les clés")).toBeVisible();
  await card.getByLabel("Rembourser tout au locataire (frais compris)").check();
  await card.getByLabel("Motif (envoyé aux deux parties)").fill("Clés jamais remises, propriétaire injoignable.");
  await card.getByRole("button", { name: "Appliquer la décision" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: s.title })).toHaveCount(0); // left the "to handle" list

  await s.tenant.reload();
  await expect(s.tenant.getByText("Remboursé au locataire.", { exact: true })).toBeVisible();
  await lastWhatsApp(s.tenant, s.tenantPhone, "154 500 FCFA envoyés sur votre Mobile Money");
});

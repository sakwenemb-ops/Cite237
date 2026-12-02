import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { completeLogin, createStaff, freshIp, loginExisting, randomIp, testDb } from "./helpers";

const YAOUNDE = { latitude: 3.8667, longitude: 11.5167, accuracy: 15 };
const jpeg = (color: string) => sharp({ create: { width: 1400, height: 1050, channels: 3, background: color } }).jpeg().toBuffer();

test("request → assign → on-site visit with GPS and photos → approval → public Vérifiée badge", async ({ browser, page, context }) => {
  test.setTimeout(120_000);
  await freshIp(context);
  const stamp = Date.now() % 100000;
  const adminPhone = await createStaff("admin", `Admin ${stamp}`);
  const verifierName = `Vérif ${stamp}`;
  const verifierPhone = await createStaff("verifier", verifierName);

  // ── Owner: sign up, has a live listing, asks for verification.
  await page.goto("/connexion");
  const ownerPhone = await completeLogin(page, { name: "Clarisse Mbida", role: "landlord" });
  const db = testDb();
  const { rows: [owner] } = await db.query("select id from users where phone = $1", [`+237${ownerPhone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'etoudi'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms, landmark_address) values ($1, $2, 'house', 3, 'Près du palais, portail vert') returning id", [owner.id, hood.id]);
  const title = `Maison familiale à Etoudi ${stamp}`;
  const { rows: [listing] } = await db.query(
    `insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status, published_at)
     values ($1, $2, $3, 'Maison de 3 chambres avec cour et forage.', 200000, $4, 'published', now()) returning id`,
    [prop.id, owner.id, title, `+237${ownerPhone}`],
  );
  await page.goto(`/mes-annonces/${listing.id}`);
  await page.getByRole("button", { name: "Demander la vérification (gratuit)" }).click();
  await expect(page.getByText("Demande envoyée. Un vérificateur vous appellera")).toBeVisible();

  // ── Admin: assigns the request to the verifier.
  const adminCtx = await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
  const admin = await adminCtx.newPage();
  await loginExisting(admin, adminPhone);
  await admin.goto("/admin/verifications");
  const row = admin.getByRole("listitem").filter({ hasText: title });
  await row.getByLabel("Assigner à").selectOption({ label: verifierName });
  await row.getByRole("button", { name: "Assigner" }).click();
  await expect(admin.getByRole("region", { name: /Assignée/ }).getByText(title)).toBeVisible();

  // ── Verifier: on site in Yaoundé (browser GPS), photos, checklist, report.
  const vCtx = await browser.newContext({
    baseURL: "http://localhost:3000",
    locale: "fr-FR",
    geolocation: YAOUNDE,
    permissions: ["geolocation"],
    extraHTTPHeaders: { "x-forwarded-for": randomIp() },
  });
  const v = await vCtx.newPage();
  await loginExisting(v, verifierPhone);
  await v.getByRole("link", { name: "Visites de vérification" }).click();
  await v.getByRole("link", { name: new RegExp(title) }).click();
  await v.waitForURL(/\/verifications\/[0-9a-f-]{36}$/);
  await expect(v.getByText(/Adresse : Etoudi — Près du palais, portail vert/)).toBeVisible();
  await expect(v.getByRole("link", { name: "Appeler" })).toHaveAttribute("href", `tel:+237${ownerPhone}`);

  await v.getByRole("button", { name: "Enregistrer ma position" }).click();
  await expect(v.getByText(/Position enregistrée : 3\.86670, 11\.51670/)).toBeVisible();
  await v.locator('input[type="file"]').setInputFiles([
    { name: "facade.jpg", mimeType: "image/jpeg", buffer: await jpeg("#8a6") },
    { name: "salon.jpg", mimeType: "image/jpeg", buffer: await jpeg("#a86") },
  ]);
  await expect(v.getByRole("region", { name: /Photos de la visite/ }).locator("img")).toHaveCount(2);
  for (const fs of await v.locator("fieldset").filter({ hasText: "Oui" }).all()) await fs.getByText("Oui", { exact: true }).click();
  await v.getByLabel("Remarques").fill("Propriétaire présent, CNI vérifiée, logement conforme.");
  await v.getByRole("button", { name: "Envoyer le rapport" }).click();
  await expect(v.getByText("Rapport envoyé. Merci !")).toBeVisible();

  // ── Admin: reviews the report (checks, GPS, photos) and approves.
  await admin.goto("/admin/verifications");
  await admin.getByRole("listitem").filter({ hasText: title }).getByRole("link", { name: "Examiner" }).click();
  await expect(admin.getByText("3.866700, 11.516700")).toBeVisible();
  await expect(admin.locator("img")).toHaveCount(2);
  await admin.getByRole("button", { name: "Approuver (badge 90 jours)" }).click();
  await expect(admin.getByRole("main").getByText("Approuvée", { exact: true })).toBeVisible();
  await expect(admin.getByRole("button", { name: /Approuver/ })).toHaveCount(0);

  // ── Everyone: the listing now carries the badge.
  const visitor = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR" })).newPage();
  await visitor.goto(`/logement/${listing.id}`);
  await expect(visitor.getByText("Vérifiée", { exact: true }).first()).toBeVisible();
  await expect(visitor.getByText(/Visitée et vérifiée par Cite237 le/)).toBeVisible();
  await visitor.goto("/?quartier=etoudi");
  await expect(visitor.getByRole("article").filter({ hasText: title }).getByText("Vérifiée")).toBeVisible();

  // ── Owner sees the expiry date and got an SMS.
  await page.reload();
  await expect(page.getByText(/Vérifiée jusqu'au/)).toBeVisible();
  const sms = await (await page.request.get(`/api/dev/last-sms?to=${ownerPhone}`)).json();
  expect(sms.text).toContain("est vérifiée pour 90 jours");
});

test("staff pages are invisible to everyone else", async ({ page, context }) => {
  await freshIp(context);
  await page.goto("/connexion");
  await completeLogin(page, { name: "Curieux Test" });
  for (const url of ["/admin/verifications", "/verifications"]) {
    await page.goto(url);
    await expect(page.getByText("Page introuvable")).toBeVisible();
  }
});

test("a verifier can't open the admin queue", async ({ page, context }) => {
  await freshIp(context);
  const phone = await createStaff("verifier", "Vérif Curieux");
  await loginExisting(page, phone);
  await page.goto("/admin/verifications");
  await expect(page.getByText("Page introuvable")).toBeVisible();
});

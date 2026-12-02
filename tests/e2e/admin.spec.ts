import { expect, test } from "@playwright/test";
import { completeLogin, createStaff, freshIp, loginExisting, testDb } from "./helpers";

test("admin: approve a held listing, suspend a scammer, see payments", async ({ page, context, browser }) => {
  test.setTimeout(90_000);
  await freshIp(context);
  const stamp = Date.now() % 1_000_000;

  // A landlord with a listing held for review (too many contact-bypass attempts).
  const owner = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": `10.9.${stamp % 250}.${(stamp >> 8) % 250}` } })).newPage();
  await owner.goto("/connexion");
  const ownerName = `Arnaud Escroc ${stamp}`;
  const ownerPhone = await completeLogin(owner, { name: ownerName, role: "landlord" });
  const db = testDb();
  const { rows: [u] } = await db.query("update users set bypass_strikes = 3 where phone = $1 returning id", [`+237${ownerPhone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'mendong'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms) values ($1, $2, 'studio', 0) returning id", [u.id, hood.id]);
  const title = `Studio retenu Mendong ${stamp}`;
  const { rows: [listing] } = await db.query(
    "insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status) values ($1, $2, $3, 'Studio propre près du carrefour.', 45000, $4, 'pending_review') returning id",
    [prop.id, u.id, title, `+237${ownerPhone}`],
  );

  const adminPhone = await createStaff("admin", `Admin ${stamp}`);
  await loginExisting(page, adminPhone);
  await page.getByRole("link", { name: "Administration" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Administration" })).toBeVisible();
  await page.getByRole("link", { name: /annonces? retenues?/ }).click();

  // Approve the held listing → it goes live.
  const card = page.getByRole("listitem").filter({ hasText: title });
  await expect(card.getByText("3 avertissements")).toBeVisible();
  await card.getByRole("button", { name: "Mettre en ligne" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: title })).toHaveCount(0);
  const visitor = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR" })).newPage();
  await visitor.goto(`/logement/${listing.id}`);
  await expect(visitor.getByRole("heading", { name: title })).toBeVisible();

  // Suspend the owner → logged out, listing gone.
  await page.getByRole("link", { name: "Utilisateurs" }).click();
  await page.getByRole("searchbox").or(page.getByPlaceholder("Numéro ou nom")).fill(ownerPhone);
  await page.getByRole("button", { name: "Chercher" }).click();
  const row = page.getByRole("listitem").filter({ hasText: ownerName });
  await row.getByLabel("Motif de la suspension").fill("Demande de frais de visite (signalement)");
  await row.getByRole("button", { name: "Suspendre le compte" }).click();
  await expect(row.getByText("Suspendu", { exact: true })).toBeVisible();

  await visitor.reload();
  await expect(visitor.getByText("Page introuvable")).toBeVisible();
  await owner.goto("/compte");
  await expect(owner).toHaveURL(/\/connexion/);

  // Activity log shows what happened.
  await page.getByRole("link", { name: "Vue d'ensemble" }).click();
  await expect(page.getByText("a suspendu un compte").first()).toBeVisible();
  await expect(page.getByText("a validé une annonce").first()).toBeVisible();

  // Payments page loads with filters.
  await page.getByRole("link", { name: "Paiements", exact: true }).click();
  await page.getByRole("link", { name: "Réussi" }).click();
  await expect(page).toHaveURL(/statut=successful/);
});

test("admin pages are hidden from non-admins", async ({ page, context }) => {
  await freshIp(context);
  const phone = await createStaff("verifier", "Vérif Admin Curieux");
  await loginExisting(page, phone);
  for (const url of ["/admin", "/admin/annonces", "/admin/utilisateurs", "/admin/paiements"]) {
    await page.goto(url);
    await expect(page.getByText("Page introuvable")).toBeVisible();
  }
});

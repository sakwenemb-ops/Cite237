import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { completeLogin, freshIp, testDb } from "./helpers";

test.beforeEach(async ({ context }) => freshIp(context));

const jpeg = (w = 1800, h = 1350, color = "#2f6b4f") =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg({ quality: 85 }).toBuffer();

async function signUpLandlord(page: Page, name: string) {
  await page.goto("/connexion");
  return completeLogin(page, { name, role: "landlord" });
}

async function fillWizard(page: Page, opts: { title: string; description: string }) {
  await page.getByText("Studio", { exact: true }).click();
  await page.getByLabel("Quartier (Yaoundé)").selectOption({ label: "Ngousso" });
  await page.getByLabel("Point de repère (facultatif)").fill("Carrefour Ngousso, derrière la station");
  await page.getByLabel("Titre").fill(opts.title);
  await page.getByLabel("Description").fill(opts.description);
  await page.getByLabel("Loyer mensuel (FCFA)").fill("85 000");
}

test("landlord publishes a listing with a photo, end to end", async ({ page }) => {
  await signUpLandlord(page, "Rose Abena");
  await page.goto("/mes-annonces");
  await expect(page.getByText("0 / 2 annonces actives")).toBeVisible();
  await page.getByRole("link", { name: "Nouvelle annonce" }).click();

  // The contact guard warns while typing, then refuses on submit.
  const title = `Studio lumineux à Ngousso ${Date.now() % 100000}`;
  await fillWizard(page, { title, description: "Très beau studio, appelez-moi au 6 77 12 34 56 pour la visite." });
  await expect(page.getByText("Votre texte semble contenir un numéro")).toBeVisible();
  await page.getByRole("button", { name: "Continuer vers les photos" }).click();
  await expect(page.getByText("Retirez les numéros, liens WhatsApp ou e-mails du texte.")).toBeVisible();

  // Fix the text: the form kept everything else.
  await page.getByLabel("Description").fill("Studio neuf, cuisine équipée, douche interne, eau et électricité stables, quartier calme.");
  await expect(page.getByText("Votre texte semble contenir un numéro")).toBeHidden();
  await page.getByRole("button", { name: "Continuer vers les photos" }).click();
  await expect(page).toHaveURL(/\/mes-annonces\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  // Publishing without a photo is refused.
  await page.getByRole("button", { name: "Publier l'annonce" }).click();
  await expect(page.getByText("Ajoutez au moins une photo avant de publier.")).toBeVisible();

  // Upload a real phone-sized photo (shrunk in the browser, re-encoded on the server).
  await page.locator('input[type="file"]').setInputFiles({ name: "salon.jpg", mimeType: "image/jpeg", buffer: await jpeg() });
  await expect(page.getByText("Couverture")).toBeVisible();

  await page.getByRole("button", { name: "Publier l'annonce" }).click();
  await expect(page.getByText("En ligne ·")).toBeVisible();

  // Public listing page shows the photo, which actually loads.
  await page.getByRole("link", { name: "Voir l'annonce" }).first().click();
  const img = page.getByRole("img", { name: /Studio — photo 1 \/ 1/ });
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);

  // And it's on the home page with its cover photo.
  await page.goto("/?quartier=ngousso");
  const card = page.getByRole("article").filter({ hasText: title });
  await expect(card.locator("img")).toBeVisible();
});

test("photos that aren't images are refused with a clear message", async ({ page }) => {
  await signUpLandlord(page, "Paul Edzoa");
  await page.goto("/mes-annonces/nouvelle");
  await fillWizard(page, { title: "Studio test fichiers à Ngousso", description: "Description suffisamment longue pour passer la validation." });
  await page.getByRole("button", { name: "Continuer vers les photos" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "virus.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not really an image") });
  await expect(page.getByText(/n'est pas une image valide|Format non pris en charge/)).toBeVisible();
});

test("a house hunter can switch to a landlord account to publish", async ({ page }) => {
  await page.goto("/connexion");
  await completeLogin(page, { name: "Joël Manga" });
  await page.goto("/mes-annonces/nouvelle");
  await expect(page.getByText("Votre compte est un compte chercheur.")).toBeVisible();
  await page.getByRole("button", { name: "Je suis propriétaire" }).click();
  await expect(page.getByRole("heading", { name: "Nouvelle annonce" })).toBeVisible();
  await expect(page.getByLabel("Titre")).toBeVisible();
});

test("the free plan allows 2 live listings; the third points to the plans", async ({ page }) => {
  const phone = await signUpLandlord(page, "Sylvie Ngo");
  const db = testDb();
  const { rows: [u] } = await db.query("select id from users where phone = $1", [`+237${phone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'mendong'");
  for (const i of [1, 2]) {
    const { rows: [p] } = await db.query("insert into properties (owner_id, neighbourhood_id, type) values ($1, $2, 'room') returning id", [u.id, hood.id]);
    await db.query(
      `insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status, published_at)
       values ($1, $2, $3, 'Chambre test pour le quota.', 30000, $4, 'published', now())`,
      [p.id, u.id, `Chambre quota ${i} à Mendong`, `+237${phone}`],
    );
  }
  await page.goto("/mes-annonces");
  await expect(page.getByText("2 / 2 annonces actives")).toBeVisible();
  await expect(page.getByRole("link", { name: "Publier plus d'annonces" })).toBeVisible();

  await page.getByRole("link", { name: "Nouvelle annonce" }).click();
  await fillWizard(page, { title: "Troisième annonce à Ngousso", description: "Description suffisamment longue pour passer la validation." });
  await page.getByRole("button", { name: "Continuer vers les photos" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await jpeg(1200, 900) });
  await expect(page.getByText("Couverture")).toBeVisible();
  await page.getByRole("button", { name: "Publier l'annonce" }).click();
  await expect(page.getByText("Vous avez atteint votre limite d'annonces actives.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Publier plus d'annonces" })).toBeVisible();
});

test("pausing a listing takes it offline for the public", async ({ page, browser }) => {
  await signUpLandlord(page, "Eric Tchinda");
  await page.goto("/mes-annonces/nouvelle");
  await fillWizard(page, { title: "Studio à mettre en pause, Ngousso", description: "Description suffisamment longue pour passer la validation." });
  await page.getByRole("button", { name: "Continuer vers les photos" }).click();
  const url = page.url();
  const id = url.split("/").pop()!;
  await page.locator('input[type="file"]').setInputFiles({ name: "p.jpg", mimeType: "image/jpeg", buffer: await jpeg(1200, 900, "#884422") });
  await expect(page.getByText("Couverture")).toBeVisible();
  await page.getByRole("button", { name: "Publier l'annonce" }).click();
  await expect(page.getByText("En ligne ·")).toBeVisible();
  await page.getByRole("button", { name: "Mettre en pause" }).click();
  await expect(page.getByText("En pause ·")).toBeVisible();

  // The page streams, so "not found" is rendered in the body (with a noindex tag) rather than as a 404 status.
  const visitor = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR" })).newPage();
  await visitor.goto(`/logement/${id}`);
  await expect(visitor.getByText("Page introuvable")).toBeVisible();
  await expect(visitor.getByText("Studio à mettre en pause")).toHaveCount(0);
});

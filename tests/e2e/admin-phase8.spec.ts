import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { completeLogin, createStaff, freshIp, loginExisting, randomIp, testDb } from "./helpers";

const jpeg = (color: string) => sharp({ create: { width: 1400, height: 900, channels: 3, background: color } }).jpeg().toBuffer();

test("agent sends their ID → admin approves → agent sees it's verified", async ({ page, context, browser }) => {
  test.setTimeout(90_000);
  await freshIp(context);
  await page.goto("/connexion");
  const phone = await completeLogin(page, { name: "Agence Mfoundi", role: "agent" });
  await page.goto("/compte");
  await page.getByRole("link", { name: "Vérification d'identité" }).click();
  await page.getByText("CNI", { exact: true }).click();
  await page.getByLabel("Recto").setInputFiles({ name: "recto.jpg", mimeType: "image/jpeg", buffer: await jpeg("#336699") });
  await page.getByLabel("Verso").setInputFiles({ name: "verso.jpg", mimeType: "image/jpeg", buffer: await jpeg("#669933") });
  await page.getByLabel("Selfie avec la pièce").setInputFiles({ name: "selfie.jpg", mimeType: "image/jpeg", buffer: await jpeg("#993366") });
  await page.getByLabel("4 derniers caractères du numéro").fill("4821");
  await page.getByLabel("Nom de l'agence (facultatif)").fill("Agence Mfoundi");
  await page.getByRole("button", { name: "Envoyer pour vérification" }).click();
  await expect(page.getByText(/Documents reçus/)).toBeVisible();

  const admin = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "fr-FR", extraHTTPHeaders: { "x-forwarded-for": randomIp() } })).newPage();
  await loginExisting(admin, await createStaff("admin", "Admin KYC"));
  await admin.goto("/admin/identite");
  const card = admin.getByRole("listitem").filter({ hasText: `+237 ${phone[0]} ${phone.slice(1, 3)} ${phone.slice(3, 5)} ${phone.slice(5, 7)} ${phone.slice(7)}` });
  await expect(card.getByText("CNI · se termine par 4821 · Agence Mfoundi")).toBeVisible();
  await expect(card.getByRole("img")).toHaveCount(3);
  await card.getByRole("button", { name: "Approuver l'identité" }).click();
  await expect(admin.getByRole("listitem").filter({ hasText: `+237 ${phone[0]} ${phone.slice(1, 3)} ${phone.slice(3, 5)} ${phone.slice(5, 7)} ${phone.slice(7)}` })).toHaveCount(0);

  await page.reload();
  await expect(page.getByText(/Identité vérifiée/)).toBeVisible();
});

test("admin changes a price; the pricing page shows it", async ({ page, context }) => {
  await freshIp(context);
  const db = testDb();
  try {
    await loginExisting(page, await createStaff("admin", "Admin Prix"));
    await page.goto("/admin/reglages");
    const row = page.getByRole("form", { name: "Agent Pro (trimestriel)" });
    await row.getByLabel("Prix (FCFA)").fill("12 000");
    await row.getByRole("button", { name: "Enregistrer" }).click();
    await expect(row.getByText("Enregistré.")).toBeVisible();
    await page.goto("/tarifs");
    await expect(page.getByRole("article").filter({ hasText: "Agent Pro (trimestriel)" }).getByText(/12\s000\sFCFA/)).toBeVisible();
  } finally {
    await db.query("update products set price_xaf = 13500 where code = 'PRO_AGENT_QUARTERLY'");
  }
});

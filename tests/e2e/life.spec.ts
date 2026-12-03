import { expect, test } from "@playwright/test";
import { completeLogin, demoListingId, freshIp } from "./helpers";

test("a listing shows the move-in total and everyday life; search filters on them", async ({ page }) => {
  const id = await demoListingId("Bastos"); // agency listing: 350 000 × 12 + 2 months deposit + 1 month commission
  await page.goto(`/logement/${id}`);
  const box = page.getByRole("region", { name: "Total à l'entrée" });
  await expect(box.getByText(/^5\s250\s000\sFCFA$/)).toBeVisible();
  await expect(box.getByText(/^Avance : 12\smois$/)).toBeVisible();
  await expect(box.getByText(/^Commission d'agence : 1\smois$/)).toBeVisible();
  await expect(page.getByText("Forage", { exact: true })).toBeVisible();
  await expect(page.getByText("Groupe électrogène, Clôturé avec portail, Gardien")).toBeVisible();

  const essos = await demoListingId("Essos"); // older listing that never said
  await page.goto(`/logement/${essos}`);
  await expect(page.getByText("Conditions d'entrée non précisées")).toBeVisible();

  await page.goto("/recherche?avance_max=3");
  await expect(page.getByRole("link", { name: /Avance ≤ 3 mois/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chambre moderne à Mendong" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Bastos/ })).toHaveCount(0);
});

test("sharing on WhatsApp: ready message and a link preview with picture", async ({ page, request }) => {
  const id = await demoListingId("Bastos");
  await page.goto(`/logement/${id}`);
  const wa = page.getByRole("link", { name: "Partager sur WhatsApp" });
  const href = decodeURIComponent((await wa.getAttribute("href"))!);
  expect(href).toMatch(/^https:\/\/wa\.me\/\?text=Regarde ce logement sur Cite237 : Appartement haut standing 3 chambres à Bastos, 350\s000\sFCFA par mois à Bastos\./);
  expect(href).toContain(`/logement/${id}`);
  const og = await page.locator('meta[property="og:image"]').getAttribute("content");
  expect(og).toContain(`/api/og/listing/${id}`);
  const img = await request.get(`/api/og/listing/${id}`);
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/png");
  expect((await img.body()).length).toBeGreaterThan(5000);
  expect((await request.get("/api/og/listing/00000000-0000-0000-0000-000000000000")).status()).toBe(404);
});

test("favourites: save from a listing (logging in on the way), find it, remove it", async ({ page, context }) => {
  await freshIp(context);
  const id = await demoListingId("Simbock");
  await page.goto(`/logement/${id}`);
  await page.getByRole("button", { name: "Ajouter aux favoris" }).click();
  await expect(page).toHaveURL(/\/connexion\?next=/);
  await completeLogin(page, { name: "Brice Essomba" });
  await expect(page).toHaveURL(new RegExp(`/logement/${id}$`));
  await page.getByRole("button", { name: "Ajouter aux favoris" }).click();
  await expect(page.getByRole("button", { name: "Dans vos favoris" })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/compte");
  await page.getByRole("link", { name: "Mes favoris" }).click();
  await expect(page.getByText("1 favori", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Studio neuf à Simbock/ })).toBeVisible();
  await page.getByRole("button", { name: /Retirer/ }).click();
  await expect(page.getByText(/Aucun favori pour l'instant/)).toBeVisible();
});

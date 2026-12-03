import { expect, test, type Page } from "@playwright/test";

import { freshIp, randomPhone, readCode } from "./helpers";

test.beforeEach(async ({ context }) => freshIp(context));

async function requestCode(page: Page, phone: string) {
  await page.goto("/connexion");
  await page.getByLabel("Numéro de téléphone").fill(phone);
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await expect(page.getByLabel("Code à 6 chiffres")).toBeVisible();
}

test("sign up: phone → WhatsApp code → name and role → account; then log out", async ({ page }) => {
  const phone = randomPhone();
  await requestCode(page, phone);
  await expect(page.getByText(/Code envoyé sur WhatsApp au \+237 6 9/)).toBeVisible();

  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();

  await expect(page).toHaveURL(/\/bienvenue$/);
  await page.getByLabel("Votre nom").fill("Marie Ngono");
  await page.getByText("Je suis propriétaire").click();
  await page.getByRole("button", { name: "Terminer" }).click();

  // Landlords land on the pricing page; the header now shows their initial.
  await expect(page).toHaveURL(/\/tarifs$/);
  const account = page.getByRole("link", { name: "Mon compte" });
  await expect(account).toHaveText("M");

  await account.click();
  await expect(page.getByRole("heading", { name: "Bonjour Marie Ngono" })).toBeVisible();
  await expect(page.getByText("Propriétaire").first()).toBeVisible();
  await expect(page.getByText("Sans forfait : 1 000 FCFA par annonce publiée")).toBeVisible();
  // The full number is never displayed on the account page.
  await expect(page.getByText(/•• ••/)).toBeVisible();

  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/localhost:3000\/$/);
  await expect(page.getByRole("link", { name: "Se connecter" })).toBeVisible();
});

test("a house hunter lands on the listings after sign-up", async ({ page }) => {
  // (Returning-user login is covered by the integration tests; repeating it here would wait out the 60 s cooldown.)
  const phone = randomPhone();
  await requestCode(page, phone);
  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.getByLabel("Votre nom").fill("Paul Atangana");
  await page.getByRole("button", { name: "Terminer" }).click();
  await expect(page).toHaveURL(/localhost:3000\/$/);
  await expect(page.getByRole("link", { name: "Mon compte" })).toHaveText("P");
});

test("wrong code shows how many tries are left", async ({ page }) => {
  const phone = randomPhone();
  await requestCode(page, phone);
  const code = await readCode(page, phone);
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
  await page.getByLabel("Code à 6 chiffres").fill(wrong);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page.getByText("Code incorrect. Encore 4 essais.")).toBeVisible();
});

test("invalid numbers are refused with a clear message", async ({ page }) => {
  await page.goto("/connexion");
  await page.getByLabel("Numéro de téléphone").fill("12345");
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await expect(page.getByText(/numéro mobile camerounais valide/)).toBeVisible();
});

test("resend is disabled during the 60 s cooldown", async ({ page }) => {
  await requestCode(page, randomPhone());
  await expect(page.getByRole("button", { name: /Renvoyer dans \d+ s/ })).toBeDisabled();
});

test("the account page requires login and returns there afterwards", async ({ page }) => {
  await page.goto("/compte");
  await expect(page).toHaveURL(/\/connexion\?next=%2Fcompte$/);

  const phone = randomPhone();
  await page.getByLabel("Numéro de téléphone").fill(phone);
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/\/bienvenue\?next=%2Fcompte$/);
  await page.getByLabel("Votre nom").fill("Awa Bello");
  await page.getByRole("button", { name: "Terminer" }).click();
  await expect(page).toHaveURL(/\/compte$/);
  await expect(page.getByRole("heading", { name: "Bonjour Awa Bello" })).toBeVisible();
});

test("English login screen at /en/login", async ({ page }) => {
  await page.goto("/en/login");
  await expect(page.getByRole("heading", { name: "Log in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Get the code" })).toBeVisible();
});

test("dev SMS helper refuses non-Cameroonian numbers", async ({ request }) => {
  const res = await request.get("/api/dev/last-sms?to=+33612345678");
  expect(res.status()).toBe(404);
});

test("onboarding keeps the chosen role when the name is rejected", async ({ page }) => {
  const phone = randomPhone();
  await requestCode(page, phone);
  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Votre nom").fill("X"); // too short (bypasses minLength via JS-less server check below)
  await page.getByLabel("Votre nom").evaluate((el: HTMLInputElement) => el.removeAttribute("minlength"));
  await page.getByText("Je suis agent immobilier").click();
  await page.getByRole("button", { name: "Terminer" }).click();
  await expect(page.getByText("Entrez votre nom (2 à 80 caractères).")).toBeVisible();
  await expect(page.getByRole("radio", { name: /Je suis agent immobilier/ })).toBeChecked();
});

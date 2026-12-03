import { expect, test } from "@playwright/test";
import { completeLogin, freshIp } from "./helpers";

test("security headers are sent on every page", async ({ request }) => {
  const res = await request.get("/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("default-src 'self'");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-powered-by"]).toBeUndefined();
});

test("legal pages are linked from the footer and from the login screen, in both languages", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Conditions" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Conditions d'utilisation" })).toBeVisible();
  await expect(page.getByText(/Cite237 ne reçoit jamais de loyer/)).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link", { name: "Confidentialité" }).click();
  await expect(page.getByText(/loi n° 2024\/017/)).toBeVisible();
  await page.goto("/connexion");
  await expect(page.getByText(/En continuant, vous acceptez les/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Politique de confidentialité" })).toHaveAttribute("href", "/confidentialite");

  await page.goto("/en/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
});

test("a person deletes their account and is logged out", async ({ page, context }) => {
  await freshIp(context);
  await page.goto("/connexion");
  const phone = await completeLogin(page, { name: "Compte Éphémère" });
  await page.goto("/compte");
  await page.getByRole("link", { name: "Supprimer mon compte" }).click();
  await expect(page.getByText("Ce qui sera effacé")).toBeVisible();
  await page.getByLabel("Pour confirmer, écrivez SUPPRIMER").fill("non");
  await page.getByRole("button", { name: "Supprimer définitivement mon compte" }).click();
  await expect(page.getByText("Écrivez SUPPRIMER pour confirmer.")).toBeVisible();
  await page.getByLabel("Pour confirmer, écrivez SUPPRIMER").fill("supprimer");
  await page.getByRole("button", { name: "Supprimer définitivement mon compte" }).click();
  await expect(page.getByText("Votre compte a été supprimé.")).toBeVisible();
  await page.goto("/compte");
  await expect(page).toHaveURL(/\/connexion/);

  // The number is free again: signing up starts a brand new account (onboarding asks for a name).
  await page.goto("/connexion");
  await completeLogin(page, { name: "Nouveau Départ", phone });
  await page.goto("/compte");
  await expect(page.getByText("Nouveau Départ")).toBeVisible();
});

test("the login code arrives on WhatsApp, with an SMS option", async ({ page, context }) => {
  await freshIp(context);
  await page.goto("/connexion");
  const phone = `69${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
  await page.getByLabel("Numéro de téléphone").fill(phone);
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await expect(page.getByText(/Code envoyé sur WhatsApp au \+237/)).toBeVisible();
  // Offered once the 60-second wait is over (the button counts down with "Renvoyer").
  await expect(page.getByRole("button", { name: "Pas reçu sur WhatsApp ? Recevoir le code par SMS" })).toBeDisabled();
  const msg = await (await page.request.get(`/api/dev/last-sms?to=${phone}`)).json();
  expect(msg).toMatchObject({ channel: "whatsapp", template: "cite237_code" });
  await page.getByLabel("Code à 6 chiffres").fill(msg.code);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/bienvenue/);
});

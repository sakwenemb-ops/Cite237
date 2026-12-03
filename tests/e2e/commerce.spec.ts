import { expect, test } from "@playwright/test";
import { completeLogin, demoListingId, freshIp, testDb } from "./helpers";

test.beforeEach(async ({ context }) => freshIp(context));

test("visitors see every detail except the owner's number, which never reaches the browser", async ({ page }) => {
  const id = await demoListingId("Villa 4 chambres");
  await page.goto(`/logement/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: /Villa 4 chambres/ })).toBeVisible();
  await expect(page.getByText(/300\s000\sFCFA/).first()).toBeVisible();
  await expect(page.getByText("Santa Barbara, Yaoundé")).toBeVisible();
  await expect(page.getByRole("link", { name: "Connectez-vous pour voir le numéro" })).toBeVisible();
  const html = await page.content();
  expect(html).not.toMatch(/699000\d{3}|6 99 00 01/);
  // The share button uses wa.me with a message only; the owner's WhatsApp link (wa.me/237…) must never appear.
  expect(html).not.toMatch(/wa\.me\/\+?237/);
});

test("listing cards open the listing page", async ({ page }) => {
  await page.goto("/?quartier=simbock"); // independent of how many listings other tests created
  await page.getByRole("link", { name: /Studio neuf à Simbock/ }).click();
  await expect(page).toHaveURL(/\/logement\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Simbock");
});

test("house hunter: login from the listing → buy 5 contacts with Mobile Money → unlock → call or WhatsApp", async ({ page }) => {
  const id = await demoListingId("Chambre moderne à Mendong");
  await page.goto(`/logement/${id}`);
  await page.getByRole("link", { name: "Connectez-vous pour voir le numéro" }).click();
  await completeLogin(page, { name: "Brice Mbarga" });

  // Back on the listing, now facing the paywall.
  await expect(page).toHaveURL(new RegExp(`/logement/${id}$`));
  const paywall = page.getByRole("region", { name: "Contacter le propriétaire" });
  await paywall.getByRole("link", { name: /Pack 5 contacts/ }).click();

  // Checkout: price and the user's own number pre-filled.
  await expect(page.getByRole("heading", { name: "Pack 5 contacts" })).toBeVisible();
  await expect(page.getByText("Orange Money")).toBeVisible(); // 69x numbers are Orange
  await page.getByRole("button", { name: /Payer 1\s000\sFCFA/ }).click();

  // Waiting for approval on the phone; approve in test mode.
  await expect(page.getByRole("heading", { name: "Validez sur votre téléphone" })).toBeVisible();
  await page.getByRole("button", { name: "Simuler la validation (mode test)" }).click();
  await expect(page.getByRole("heading", { name: "Paiement réussi" })).toBeVisible();

  // Automatically back to the listing, with credits available.
  await page.waitForURL(new RegExp(`/logement/${id}$`));
  await expect(page.getByText("Il vous reste 5 contacts.")).toBeVisible();
  await page.getByRole("button", { name: "Voir le numéro (1 contact utilisé)" }).click();

  await expect(page.getByTestId("contact-phone")).toHaveText("+237 6 99 00 01 01");
  await expect(page.getByRole("link", { name: "Appeler" })).toHaveAttribute("href", "tel:+237699000101");
  await expect(page.getByRole("link", { name: "Écrire sur WhatsApp" })).toHaveAttribute("href", `/api/listings/${id}/whatsapp`);

  // Account shows the remaining balance.
  await page.goto("/compte");
  await expect(page.getByText("4 contacts disponibles")).toBeVisible();
});

test("a declined payment grants nothing and offers a retry", async ({ page }) => {
  await page.goto("/connexion");
  await completeLogin(page, { name: "Chantal Ewondo" });
  await page.goto("/paiement?produit=PASS_7D");
  await page.getByRole("button", { name: /Payer 1\s000\sFCFA/ }).click();
  await page.getByRole("button", { name: "Simuler un refus" }).click();
  await expect(page.getByRole("heading", { name: "Paiement non abouti" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Réessayer" })).toHaveAttribute("href", "/paiement?produit=PASS_7D");
  await page.goto("/compte");
  await expect(page.getByText("Aucun Pass actif")).toBeVisible();
});

test("a Hunter Pass unlocks contacts without using credits", async ({ page }) => {
  const id = await demoListingId("Studio neuf à Simbock");
  await page.goto("/connexion");
  await completeLogin(page, { name: "Ivan Fouda" });
  await page.goto(`/paiement?produit=PASS_30D&next=/logement/${id}`);
  await page.getByRole("button", { name: /Payer 2\s500\sFCFA/ }).click();
  await page.getByRole("button", { name: "Simuler la validation (mode test)" }).click();
  await page.waitForURL(new RegExp(`/logement/${id}$`));
  await page.getByRole("button", { name: "Voir le numéro (inclus dans votre Pass)" }).click();
  await expect(page.getByTestId("contact-phone")).toBeVisible();
});

test("owners see their own number and can feature their listing", async ({ page }) => {
  await page.goto("/connexion");
  const phone = await completeLogin(page, { name: "Hélène Owona", role: "landlord" });
  const db = testDb();
  const { rows: [owner] } = await db.query("select id from users where phone = $1", [`+237${phone}`]);
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'essos'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms) values ($1, $2, 'apartment', 2) returning id", [owner.id, hood.id]);
  const { rows: [listing] } = await db.query(
    `insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, contact_whatsapp, status, published_at)
     values ($1, $2, 'Appartement test propriétaire à Essos', 'Test.', 90000, $3, $3, 'published', now()) returning id`,
    [prop.id, owner.id, `+237${phone}`],
  );

  await page.goto(`/logement/${listing.id}`);
  await expect(page.getByRole("heading", { name: "C'est votre annonce" })).toBeVisible();
  await page.getByRole("link", { name: /Mise en avant 7 jours/ }).click();
  await expect(page.getByText("Pour l'annonce : Appartement test propriétaire à Essos")).toBeVisible();
  await page.getByRole("button", { name: /Payer 1\s000\sFCFA/ }).click();
  await page.getByRole("button", { name: "Simuler la validation (mode test)" }).click();
  await page.waitForURL(new RegExp(`/logement/${listing.id}$`));
  await expect(page.getByText("À la une").first()).toBeVisible();
});

test("buying from the pricing page asks visitors to log in first, then returns to checkout", async ({ page }) => {
  await page.goto("/tarifs");
  await page.getByRole("link", { name: "Acheter" }).first().click();
  await expect(page).toHaveURL(/\/connexion\?next=%2Fpaiement%3Fproduit%3DCONTACTS_7D$/);
  await completeLogin(page, { name: "Nadia Essomba" });
  await expect(page).toHaveURL(/\/paiement\?produit=CONTACTS_7D$/);
  await expect(page.getByRole("button", { name: /Payer 1\s500\sFCFA/ })).toBeVisible();
});

test("tenants can't buy agent plans", async ({ page }) => {
  await page.goto("/connexion");
  await completeLogin(page, { name: "Yves Nkodo" });
  await page.goto("/paiement?produit=PRO_AGENT_MONTHLY");
  await page.getByRole("button", { name: /Payer 5\s000\sFCFA/ }).click();
  await expect(page.getByText("Cette offre n'est pas disponible pour votre type de compte.")).toBeVisible();
});

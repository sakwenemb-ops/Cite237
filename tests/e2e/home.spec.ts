import { expect, test } from "@playwright/test";

// Runs against demo data (pnpm db:seed:demo) on a phone viewport (Pixel 7).

test.describe("home", () => {
  test("French by default at /", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Yaoundé");
    await expect(page.getByRole("heading", { name: "Dernières annonces" })).toBeVisible();
  });

  test("English at /en", async ({ page }) => {
    await page.goto("/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Your next home");
  });

  test("language switcher keeps the page and changes the language", async ({ page }) => {
    await page.goto("/tarifs");
    await page.getByRole("button", { name: "EN" }).click();
    await expect(page).toHaveURL(/\/en\/pricing$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Launch prices");
    await page.getByRole("button", { name: "FR" }).click();
    await expect(page).toHaveURL(/\/tarifs$/);
  });

  test("featured listings appear first with a badge; verified agent badge shows", async ({ page }) => {
    await page.goto("/");
    const featured = page.getByRole("region", { name: "À la une" });
    await expect(featured.getByText("À la une").first()).toBeVisible();
    await expect(page.getByText("Agent vérifié").first()).toBeVisible();
  });

  test("tapping a neighbourhood chip shows that neighbourhood's listings", async ({ page }) => {
    await page.goto("/");
    const chips = page.getByRole("navigation", { name: "Choisissez un quartier" });
    await chips.getByRole("link", { name: /^Bastos/ }).click();
    await expect(page).toHaveURL(/quartier=bastos/);
    const results = page.getByRole("region", { name: "Annonces à Bastos" });
    await expect(results.getByRole("listitem")).toHaveCount(1);
    await expect(results).toContainText("Bastos");
    await expect(chips.getByRole("link", { name: /^Bastos/ })).toHaveAttribute("aria-current", "page");
  });

  test("neighbourhood chips show how many listings each has", async ({ page }) => {
    await page.goto("/");
    const chips = page.getByRole("navigation", { name: "Choisissez un quartier" });
    await expect(chips.getByRole("link", { name: /Odza\s*1 annonce/ })).toBeVisible();
  });

  test("no landlord phone number is present anywhere in the page HTML", async ({ page }) => {
    await page.goto("/");
    const html = await page.content();
    expect(html).not.toMatch(/6\s?99\s?00\s?01\s?0\d/);
    expect(html).not.toContain("wa.me");
  });

  test("fits a 375px phone screen without horizontal scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("pricing", () => {
  test("shows launch prices from the database in FCFA", async ({ page }) => {
    await page.goto("/tarifs");
    await expect(page.getByRole("heading", { name: "Pass Chercheur 7 jours" })).toBeVisible();
    await expect(page.getByText(/2\s?500\s?FCFA/).first()).toBeVisible();
    await expect(page.getByText("Offre de lancement").first()).toBeVisible();
  });
});

test.describe("platform", () => {
  test("unknown pages show the localised 404", async ({ page }) => {
    const res = await page.goto("/page-qui-nexiste-pas");
    expect(res?.status()).toBe(404);
    await expect(page.getByText("Page introuvable")).toBeVisible();
  });

  test("health check reports the database", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.ok()).toBe(true);
    expect(await res.json()).toMatchObject({ ok: true, db: "up" });
  });

  test("PWA manifest is served", async ({ request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.ok()).toBe(true);
    expect(await res.json()).toMatchObject({ short_name: "Cite237", display: "standalone" });
  });
});

test.describe("language detection", () => {
  test.use({ locale: "en-US" });
  test("a phone set to English is sent to the English site", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test("on phones the header stays compact (publish button hidden, language switch visible)", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("banner").getByRole("link", { name: "Publier une annonce" })).toBeHidden();
  await expect(page.getByRole("button", { name: "FR" })).toBeVisible();
});

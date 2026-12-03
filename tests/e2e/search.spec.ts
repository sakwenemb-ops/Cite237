import { expect, test } from "@playwright/test";
import { testDb } from "./helpers";

async function makeListing(title: string, rent: number, verified: boolean) {
  const db = testDb();
  const { rows: [owner] } = await db.query("select l.publisher_id as id from listings l join users u on u.id = l.publisher_id and u.status = 'active' where l.status = 'published' order by l.created_at limit 1");
  const { rows: [hood] } = await db.query("select id from neighbourhoods where slug = 'nkolbisson'");
  const { rows: [prop] } = await db.query("insert into properties (owner_id, neighbourhood_id, type, bedrooms) values ($1, $2, 'duplex', 4) returning id", [owner.id, hood.id]);
  await db.query(
    `insert into listings (property_id, publisher_id, title, description, rent_monthly, contact_phone, status, published_at, verified_at, verification_expires_at)
     values ($1, $2, $3, 'Grand duplex avec jardin et groupe électrogène.', $4, '+237677000000', 'published', now(), $5, $6)`,
    [prop.id, owner.id, title, rent, verified ? new Date() : null, verified ? new Date(Date.now() + 30 * 86_400_000) : null],
  );
}

test("filter by type, budget and verified, sort by price, then remove a filter", async ({ page }) => {
  // Earlier runs leave expensive duplexes behind; past 24 they push this run's ones to page 2.
  await testDb().query("delete from listings where title like 'Duplex %Nkolbisson %'");
  const stamp = Date.now() % 1_000_000;
  const verifiedTitle = `Duplex vérifié Nkolbisson ${stamp}`;
  const plainTitle = `Duplex non vérifié Nkolbisson ${stamp}`;
  await makeListing(verifiedTitle, 5_000_000 + stamp, true);
  await makeListing(plainTitle, 5_000_001 + stamp, false);

  await page.goto("/");
  await page.getByRole("link", { name: "Plus de filtres" }).click();
  await expect(page).toHaveURL(/\/recherche$/);
  await page.getByText("Filtres", { exact: true }).click(); // phone: filters fold away
  const form = page.getByRole("form", { name: "Filtres" });
  await form.getByText("Duplex", { exact: true }).click();
  await form.getByLabel("Minimum").selectOption("1000000");
  await form.getByText("4+", { exact: true }).click();
  await form.getByText("Vérifiées uniquement").click();
  await form.getByRole("button", { name: "Voir les logements" }).click();

  await expect(page).toHaveURL(/type=duplex/);
  await expect(page).toHaveURL(/verifiee=1/);
  await page.getByRole("link", { name: "Prix décroissant" }).click();
  await expect(page).toHaveURL(/tri=price_desc/);
  await expect(page.getByRole("article").filter({ hasText: verifiedTitle })).toBeVisible();
  await expect(page.getByRole("article").filter({ hasText: plainTitle })).toHaveCount(0);

  // The shareable link carries the filters; removing "Vérifiée" brings the other one back.
  await page.getByRole("list", { name: "Filtres actifs" }).getByRole("link", { name: /Vérifiée/ }).click();
  await expect(page).not.toHaveURL(/verifiee/);
  await expect(page.getByRole("article").filter({ hasText: plainTitle })).toBeVisible();
});

test("nothing found gives a way out, and junk in the link doesn't break the page", async ({ page }) => {
  await page.goto("/recherche?quartier=bastos&type=shop&prix_min=99999999");
  await expect(page.getByText("Aucun logement ne correspond pour l'instant.")).toBeVisible();
  await page.getByRole("link", { name: "Effacer les filtres" }).last().click();
  await expect(page).toHaveURL(/\/recherche$/);
  await expect(page.getByRole("article").first()).toBeVisible();

  await page.goto("/recherche?type=castle&prix_max=abc&page=-3&tri=random");
  await expect(page.getByRole("article").first()).toBeVisible();
});

test("English page lives at /en/search", async ({ page }) => {
  await page.goto("/en/search?chambres=2");
  await expect(page.getByRole("heading", { level: 1, name: "Find a home in Yaoundé" })).toBeVisible();
  await expect(page.getByRole("link", { name: /2\+ bedrooms/ })).toBeVisible();
});

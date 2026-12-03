import "dotenv/config";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { Pool } from "pg";

export const randomPhone = () => `69${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
export const randomIp = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

/** Each test gets its own client IP so per-IP SMS limits from earlier runs never interfere. */
export async function freshIp(context: BrowserContext) {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": randomIp() });
}

/** Waits for the code screen, then polls the mock SMS outbox (no fixed sleeps). */
export async function readCode(page: Page, phone: string): Promise<string> {
  await expect(page.getByLabel("Code à 6 chiffres")).toBeVisible();
  let code: string | null = null;
  await expect
    .poll(async () => {
      code = (await (await page.request.get(`/api/dev/last-sms?to=${phone}&channel=sms`)).json()).code;
      return code;
    }, { timeout: 5000 })
    .toMatch(/^\d{6}$/);
  return code!;
}

/** Completes login (+ onboarding when shown). Assumes the page is on /connexion. */
export async function completeLogin(page: Page, opts: { name: string; role?: "tenant" | "landlord" | "agent"; phone?: string }) {
  const phone = opts.phone ?? randomPhone();
  await page.getByLabel("Numéro de téléphone").fill(phone);
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/bienvenue/);
  await page.getByLabel("Votre nom").fill(opts.name);
  if (opts.role === "landlord") await page.getByText("Je suis propriétaire").click();
  if (opts.role === "agent") await page.getByText("Je suis agent immobilier").click();
  await page.getByRole("button", { name: "Terminer" }).click();
  // The app does a full page load to the destination; wait for it before the test navigates anywhere.
  await page.waitForURL((url) => !url.pathname.includes("/bienvenue"));
  await page.waitForLoadState("load");
  return phone;
}

let pool: Pool | null = null;
export function testDb(): Pool {
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

/** Id of a published demo listing (from pnpm db:seed:demo). */
export async function demoListingId(titleLike: string): Promise<string> {
  const { rows } = await testDb().query("select id from listings where title ilike $1 and status = 'published' limit 1", [`%${titleLike}%`]);
  if (!rows[0]) throw new Error(`demo listing "${titleLike}" not found — run pnpm db:seed:demo`);
  return rows[0].id;
}

/** Logs in an existing, already-onboarded account (e.g. staff created with `pnpm staff add`). */
export async function loginExisting(page: Page, phone: string) {
  await page.goto("/connexion");
  await page.getByLabel("Numéro de téléphone").fill(phone);
  await page.getByRole("button", { name: "Recevoir le code" }).click();
  await page.getByLabel("Code à 6 chiffres").fill(await readCode(page, phone));
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/compte$/);
}

/** Creates an onboarded staff account directly (same effect as `pnpm staff add`). */
export async function createStaff(role: "admin" | "verifier", name: string): Promise<string> {
  const phone = randomPhone();
  await testDb().query(
    "insert into users (phone, full_name, role, onboarded_at) values ($1, $2, $3, now())",
    [`+237${phone}`, name, role],
  );
  return phone;
}

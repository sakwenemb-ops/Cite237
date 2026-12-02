import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, pool } from "@/server/db";
import { auditLog, users } from "@/server/db/schema";
import { normalizeCameroonMobile } from "@/lib/phone";

/**
 * Staff accounts can't be self-assigned in the app. Create or demote them here:
 *   pnpm staff add 677123456 admin "Prénom Nom"
 *   pnpm staff add 699112233 verifier "Prénom Nom"
 *   pnpm staff remove 699112233          (back to a normal house-hunter account)
 *   pnpm staff list
 * The person then logs in normally with their phone number and an SMS code.
 */
const [cmd, rawPhone, role, ...nameParts] = process.argv.slice(2);

async function main() {
  if (cmd === "list") {
    const staff = await db.select({ phone: users.phone, role: users.role, name: users.fullName }).from(users);
    console.table(staff.filter((u) => u.role === "admin" || u.role === "verifier"));
    return;
  }
  const phone = normalizeCameroonMobile(rawPhone ?? "");
  if (!phone) throw new Error("Usage: pnpm staff add <6XXXXXXXX> <admin|verifier> \"Name\" | remove <6XXXXXXXX> | list");

  if (cmd === "add") {
    if (role !== "admin" && role !== "verifier") throw new Error("Role must be admin or verifier");
    const name = nameParts.join(" ").trim() || null;
    const now = new Date();
    const [u] = await db
      .insert(users)
      .values({ phone, role, fullName: name, onboardedAt: name ? now : null })
      .onConflictDoUpdate({ target: users.phone, set: { role, ...(name && { fullName: name }), onboardedAt: now } })
      .returning();
    await db.insert(auditLog).values({ entityType: "user", entityId: u.id, action: "staff_role_granted_cli", metadata: { role } });
    console.log(`✔ ${phone} is now ${role}`);
  } else if (cmd === "remove") {
    const [u] = await db.update(users).set({ role: "tenant" }).where(eq(users.phone, phone)).returning();
    if (!u) throw new Error("No such user");
    await db.insert(auditLog).values({ entityType: "user", entityId: u.id, action: "staff_role_removed_cli", metadata: {} });
    console.log(`✔ ${phone} is no longer staff`);
  } else {
    throw new Error("Unknown command");
  }
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

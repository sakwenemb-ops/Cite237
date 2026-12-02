import "dotenv/config";
import { db, pool } from "@/server/db";
import { seedReferenceData } from "@/server/db/seed";

await seedReferenceData(db);
console.log("Seeded catalogue (products) and Yaoundé/Douala neighbourhoods.");
await pool.end();

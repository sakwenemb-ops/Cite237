import "dotenv/config";
import { db, pool } from "@/server/db";
import { removeDemoData, seedDemoData } from "@/server/db/demo-seed";
import { seedReferenceData } from "@/server/db/seed";

// Usage: pnpm db:seed:demo          → add 10 Yaoundé demo listings (2 featured, 1 verified agent)
//        pnpm db:seed:demo --remove → delete all demo data
if (process.argv.includes("--remove")) {
  console.log(await removeDemoData(db));
} else {
  await seedReferenceData(db);
  console.log(await seedDemoData(db));
}
await pool.end();

// Prints the launch checklist from the current environment. Never prints secret values.
import "dotenv/config";
import { launchReadiness } from "@/server/domain/readiness";

const checks = launchReadiness(process.env);
for (const c of checks) console.log(`${c.ok ? "✓" : c.level === "blocker" ? "✗" : "!"} ${c.item}${c.ok ? "" : `  →  ${c.fix}`}`);
const blockers = checks.filter((c) => !c.ok && c.level === "blocker").length;
console.log(blockers ? `\n${blockers} blocker(s) before launch.` : "\nReady for launch (check the warnings).");
process.exitCode = blockers ? 1 : 0;

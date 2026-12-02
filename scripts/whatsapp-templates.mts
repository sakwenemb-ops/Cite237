import { writeFileSync } from "node:fs";
import { whatsappTemplatesDoc } from "../src/server/domain/whatsapp-doc";

writeFileSync("docs/WHATSAPP_TEMPLATES.md", whatsappTemplatesDoc());
console.log("docs/WHATSAPP_TEMPLATES.md written");

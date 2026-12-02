import { describe, expect, it } from "vitest";
import { checkForContactDetails } from "@/server/domain/contact-guard";

const blocked = (s: string) => expect(checkForContactDetails(s).ok, s).toBe(false);
const allowed = (s: string) => expect(checkForContactDetails(s).ok, s).toBe(true);

describe("contact guard — blocks phone numbers in every common disguise", () => {
  it.each([
    "Appelez le 677123456",
    "Tel: 6 77 12 34 56",
    "6.77.12.34.56 pour visiter",
    "6-77-12-34-56",
    "+237 677 12 34 56",
    "00237677123456",
    "237677123456",
    "6_7_7_1_2_3_4_5_6",
    "６７７１２３４５６ (full-width)",
    "6️⃣7️⃣7️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣",
    "6O7 12 34 56 7", // letter O used as zero
    "six sept sept un deux trois quatre cinq six",
    "six-sept-sept 12 34 56",
    "six seven seven one two three four five six",
    "fixe 222 23 45 67",
  ])("%s", blocked);
});

describe("contact guard — blocks links and e-mails", () => {
  it.each([
    "écrivez sur wa.me/237677123456",
    "https://chat.whatsapp.com/AbCdEf",
    "Telegram t.me/maisonyde",
    "mail: proprio (at) gmail (dot) com",
    "proprio@gmail.com",
    "voir facebook.com/immo.yaounde",
  ])("%s", blocked);
});

describe("contact guard — allows normal listing text", () => {
  it.each([
    "Appartement 2 chambres 2 douches à Odza, 120 000 FCFA par mois",
    "Studio moderne, 65 000 Fcfa le mois, 6 mois d'avance",
    "Loyer 25.000 FCFA x 6 (5+1), forage, barrière",
    "Duplex 4 chambres, 150 000 000 FCFA, 600 m²",
    "Moto 200F depuis le carrefour, 2 min à pied",
    "Disponible le 01/12/2026, compteur prépayé",
  ])("%s", allowed);
});

describe("contact guard — flags borderline text for review without blocking", () => {
  it("contact keyword alone", () => {
    const r = checkForContactDetails("Contactez-moi sur WhatsApp pour plus de photos");
    expect(r.ok).toBe(true);
    expect(r.needsReview).toBe(true);
  });

  it("never stores real digits in excerpts", () => {
    const r = checkForContactDetails("Appelez le 677123456");
    expect(r.findings.every((f) => !/\d/.test(f.excerpt))).toBe(true);
  });
});

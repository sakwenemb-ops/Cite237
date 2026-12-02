/**
 * Contact guard — detects attempts to move contact details off-platform
 * (phone numbers, spelled-out numbers, WhatsApp/Telegram links, e-mails, social handles)
 * in listing titles, descriptions and OCR text from photos.
 *
 * Pure function: no I/O, fully unit-tested.
 */

export type GuardRule =
  | "phone_number"
  | "spelled_number"
  | "messaging_link"
  | "email"
  | "social_handle"
  | "long_digit_sequence"
  | "contact_keyword";

export type GuardSeverity = "block" | "review";

export type GuardFinding = {
  rule: GuardRule;
  severity: GuardSeverity;
  /** Redacted excerpt safe to store/log (digits replaced by •). */
  excerpt: string;
};

export type GuardResult = {
  ok: boolean; // false when at least one "block" finding exists
  needsReview: boolean;
  findings: GuardFinding[];
};

const NUMBER_WORDS: Record<string, string> = {
  // French
  zero: "0", zéro: "0", un: "1", une: "1", deux: "2", trois: "3", quatre: "4", cinq: "5",
  six: "6", sept: "7", huit: "8", neuf: "9",
  // English
  oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", seven: "7", eight: "8", nine: "9",
};

/** Characters people put between digits to dodge filters: "6.77-12 34_56", "6 7 7 / 1 2…" */
const SEPARATORS = /[\s.\-_/\\|,;:*()[\]{}'"`~+•·]+/g;

/** Unicode tricks → ASCII: full-width/mathematical/circled digits, keycap emoji, look-alike letters. */
export function normalizeForDetection(input: string): string {
  let s = input.normalize("NFKC");
  s = s.replace(/[️⃣]/g, ""); // keycap emoji 6️⃣ → 6
  s = s.replace(/[​-‍⁠]/g, ""); // zero-width chars
  // Letters commonly used as digits, only when sandwiched by digits/separators: "6O7" "6l2"
  s = s.replace(/(?<=\d[\s.\-]?)[oO](?=[\s.\-]?\d)/g, "0").replace(/(?<=\d[\s.\-]?)[lI](?=[\s.\-]?\d)/g, "1");
  return s.toLowerCase();
}

function redact(text: string): string {
  const t = text.replace(/\d/g, "•");
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

/** Cameroon mobile (6XXXXXXXX) or fixed (22/23XXXXXXX), with optional 237 / 00237 prefix. */
const CM_NUMBER = /(?:00237|237)?(?:6\d{8}|2[23]\d{7})/;

function findDigitRuns(text: string): { run: string; raw: string }[] {
  // Collapse separators between digits, then read digit runs.
  const results: { run: string; raw: string }[] = [];
  const re = /\d(?:[\s.\-_/\\|,;:*()[\]{}'"`~+•·]*\d)*/g;
  for (const m of text.matchAll(re)) {
    const run = m[0].replace(SEPARATORS, "");
    results.push({ run, raw: m[0] });
  }
  return results;
}

function spelledDigits(text: string): string[] {
  // Turn "six sept sept un deux…" / "six-sept-sept" into digit strings; mix with real digits allowed.
  const tokens = text.split(/[^a-zàâçéèêëîïôûùüÿœ0-9]+/i).filter(Boolean);
  const sequences: string[] = [];
  let current = "";
  let wordCount = 0;
  for (const tok of tokens) {
    const w = tok.toLowerCase();
    if (w in NUMBER_WORDS) {
      current += NUMBER_WORDS[w];
      wordCount++;
    } else if (/^\d{1,3}$/.test(w) && current.length > 0) {
      current += w;
    } else {
      if (wordCount >= 3 && current.length >= 8) sequences.push(current);
      current = "";
      wordCount = 0;
    }
  }
  if (wordCount >= 3 && current.length >= 8) sequences.push(current);
  return sequences;
}

const MESSAGING_LINK =
  /\b(?:wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com\/|t\.me\/|telegram\.me|m\.me\/|facebook\.com\/|fb\.com\/|instagram\.com\/|tiktok\.com\/@)/i;
const EMAIL = /[a-z0-9._%+-]+\s*(?:@|\(at\)|\[at\]|\sat\s)\s*[a-z0-9.-]+\s*(?:\.|\(dot\)|\[dot\]|\sdot\s)\s*[a-z]{2,}/i;
const SOCIAL_HANDLE = /(?:^|\s)@[a-z0-9_.]{3,}/i;
const CONTACT_KEYWORDS =
  /\b(?:whats?app|watsap+|wtsp|whtsp|telegram|appel(?:ez|er)?|contact(?:ez)?(?:-moi|\s+moi)?|joignable|tel|tél|téléphone|telephone|phone|call\s+me|text\s+me|inbox|dm)\b/i;

export function checkForContactDetails(input: string): GuardResult {
  const text = normalizeForDetection(input);
  const findings: GuardFinding[] = [];

  for (const { run, raw } of findDigitRuns(text)) {
    if (CM_NUMBER.test(run) && (run.length === 9 || run.length === 12 || run.length === 14)) {
      findings.push({ rule: "phone_number", severity: "block", excerpt: redact(raw) });
    } else if (run.length >= 9 && CM_NUMBER.test(run)) {
      findings.push({ rule: "phone_number", severity: "block", excerpt: redact(raw) });
    } else if (run.length >= 9) {
      findings.push({ rule: "long_digit_sequence", severity: "review", excerpt: redact(raw) });
    }
  }

  for (const seq of spelledDigits(text)) {
    findings.push({
      rule: CM_NUMBER.test(seq) ? "spelled_number" : "long_digit_sequence",
      severity: CM_NUMBER.test(seq) ? "block" : "review",
      excerpt: redact(seq),
    });
  }

  const link = text.match(MESSAGING_LINK);
  if (link) findings.push({ rule: "messaging_link", severity: "block", excerpt: redact(link[0]) });

  const email = text.match(EMAIL);
  if (email) findings.push({ rule: "email", severity: "block", excerpt: redact(email[0]) });

  const handle = text.match(SOCIAL_HANDLE);
  if (handle) findings.push({ rule: "social_handle", severity: "review", excerpt: redact(handle[0].trim()) });

  const keyword = text.match(CONTACT_KEYWORDS);
  if (keyword) findings.push({ rule: "contact_keyword", severity: "review", excerpt: keyword[0] });

  return {
    ok: !findings.some((f) => f.severity === "block"),
    needsReview: findings.some((f) => f.severity === "review"),
    findings,
  };
}

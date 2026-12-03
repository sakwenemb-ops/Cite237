export type MobileNetwork = "mtn" | "orange" | "unknown";

/**
 * Normalises a Cameroonian mobile number to E.164 (+2376XXXXXXXX).
 * Accepts "6 77 12 34 56", "677123456", "237677123456", "+237 677-12-34-56", "00237677123456".
 * Returns null when the input is not a valid Cameroonian mobile number.
 */
export function normalizeCameroonMobile(input: string): string | null {
  let digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("237")) digits = digits.slice(3);
  if (!/^6\d{8}$/.test(digits)) return null;
  return `+237${digits}`;
}

/** Best-effort operator detection from the number prefix (informational only; ranges change). */
export function detectNetwork(e164: string): MobileNetwork {
  const local = e164.replace(/^\+237/, "");
  const p2 = Number(local.slice(0, 2));
  const p3 = Number(local.slice(0, 3));
  if (p2 === 67 || (p3 >= 650 && p3 <= 654) || (p3 >= 680 && p3 <= 684)) return "mtn";
  if (p2 === 69 || (p3 >= 655 && p3 <= 659) || p3 === 640) return "orange";
  return "unknown";
}

/** "+237677123456" → "237677123456" (format most aggregators expect). */
export function toAggregatorMsisdn(e164: string): string {
  return e164.replace(/^\+/, "");
}

/** Display a number that the viewer is NOT entitled to see. Reveals nothing but the country code. */
export function maskedPhone(): string {
  return "+237 6•• •• •• ••";
}

/** wa.me deep link with a prefilled, platform-branded message. */
export function whatsappLink(e164: string, message: string): string {
  return `https://wa.me/${toAggregatorMsisdn(e164)}?text=${encodeURIComponent(message)}`;
}

/** "+237677123456" → "+237 6 77 12 34 56" (other formats returned unchanged). */
export function formatPhone(e164: string): string {
  return e164.replace(/^\+237(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+237 $1 $2 $3 $4 $5");
}

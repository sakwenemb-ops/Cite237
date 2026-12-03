/**
 * Error reporting. Every server error goes to the server log as one JSON line. If ERROR_ALERT_WEBHOOK_URL is set
 * (a Slack, Discord or Google Chat incoming-webhook URL), a short alert is posted there too, at most once per
 * 10 minutes for the same error. Phone numbers are masked; no cookies, headers or form data are ever sent.
 */
const WINDOW_MS = 10 * 60_000;
const store = globalThis as unknown as { __citeErrSeen?: Map<string, number> };
const seen = (store.__citeErrSeen ??= new Map());

/** Masks Cameroonian phone numbers (with or without +237, spaces or dots). */
export function redact(text: string): string {
  return text.replace(/(\+?237[\s.]?)?6(?:[\s.]?\d){8}/g, "6••••••••");
}

export type ErrorContext = { where: string; path?: string; method?: string; [k: string]: unknown };

export async function reportError(err: unknown, ctx: ErrorContext, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<void> {
  const e = err instanceof Error ? err : new Error(String(err));
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  const message = redact(e.message).slice(0, 500);
  const path = ctx.path ? ctx.path.split("?")[0] : undefined; // query strings can hold personal data
  const line = { level: "error", at: new Date(now).toISOString(), where: ctx.where, path, method: ctx.method, message, digest, name: e.name };
  console.error(JSON.stringify(line));
  if (process.env.NODE_ENV !== "production") console.error(e.stack);

  const url = process.env.ERROR_ALERT_WEBHOOK_URL;
  if (!url) return;
  const key = `${ctx.where}|${e.name}|${message}`;
  const last = seen.get(key);
  if (last && now - last < WINDOW_MS) return;
  seen.set(key, now);
  if (seen.size > 500) seen.clear();
  const text = `🚨 Cite237 ${process.env.APP_ENV ?? process.env.NODE_ENV}: ${ctx.where}${path ? ` ${ctx.method ?? ""} ${path}` : ""}\n${e.name}: ${message}${digest ? ` (digest ${digest})` : ""}`;
  try {
    // "text" for Slack / Google Chat, "content" for Discord.
    await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(3000) });
  } catch {
    /* never let alerting break the request */
  }
}

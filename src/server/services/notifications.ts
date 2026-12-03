import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db, type Db, type DbOrTx } from "@/server/db";
import { notifications } from "@/server/db/schema";
import { renderText, whatsappTemplate, type Locale, type TemplateKey, type TemplateParams } from "@/server/domain/messages";
import { getMessagingProvider, MessagingError } from "@/server/providers/messaging";
import { reportError } from "@/server/observability";

export const MAX_ATTEMPTS = 4;
/** Wait before retry n (minutes): 1, 5, 30. */
const BACKOFF_MIN = [1, 5, 30];

export type NotifyInput<K extends TemplateKey> = {
  userId: string;
  phone: string;
  channel: "whatsapp" | "sms";
  locale: string;
  templateKey: K;
  params: TemplateParams<K>;
  /** Same key twice = sent once (reminders, retries of the same action). */
  dedupeKey: string;
};

/** Write to the outbox. Call inside the transaction that caused the message. Returns the id, or null if it was a duplicate. */
export async function enqueue<K extends TemplateKey>(database: DbOrTx, n: NotifyInput<K>): Promise<string | null> {
  const [row] = await database
    .insert(notifications)
    .values({
      userId: n.userId,
      toPhone: n.phone,
      channel: n.channel,
      templateKey: n.templateKey,
      params: n.params,
      locale: n.locale === "en" ? "en" : "fr",
      dedupeKey: n.dedupeKey,
    })
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning({ id: notifications.id });
  return row?.id ?? null;
}

/**
 * Send one message. The row is "claimed" first (attempts + 1 and next try pushed back) so that two
 * workers never send the same message twice. WhatsApp failure → SMS right away, so the person still hears.
 */
export async function deliver(id: string, database: Db = db, now = new Date()): Promise<"sent" | "failed" | "skipped"> {
  const [n] = await database
    .update(notifications)
    .set({
      attempts: sql`${notifications.attempts} + 1`,
      nextAttemptAt: sql`${now}::timestamptz + make_interval(mins => (array[${sql.raw(BACKOFF_MIN.join(","))}])[least(${notifications.attempts} + 1, ${BACKOFF_MIN.length})])`,
    })
    .where(
      and(
        eq(notifications.id, id),
        inArray(notifications.status, ["queued", "failed"]),
        lte(notifications.nextAttemptAt, now),
        sql`${notifications.attempts} < ${MAX_ATTEMPTS}`,
      ),
    )
    .returning();
  if (!n) return "skipped";

  const key = n.templateKey as TemplateKey;
  const locale = n.locale as Locale;
  const params = n.params as TemplateParams<TemplateKey>;
  const text = renderText(key, locale, params);
  const errors: string[] = [];

  const order: ("whatsapp" | "sms")[] = n.channel === "whatsapp" ? ["whatsapp", "sms"] : ["sms"];
  for (const channel of order) {
    try {
      const r = await getMessagingProvider(channel).send({
        to: n.toPhone,
        channel,
        text,
        template: channel === "whatsapp" ? whatsappTemplate(key, locale, params) : undefined,
      });
      await database
        .update(notifications)
        .set({ status: "sent", sentVia: channel, providerMessageId: r.providerMessageId, sentAt: new Date(), lastError: errors.join(" | ") || null })
        .where(eq(notifications.id, id));
      return "sent";
    } catch (err) {
      errors.push(err instanceof MessagingError ? err.message : `${channel}: ${(err as Error).message}`);
      if (!(err instanceof MessagingError)) void reportError(err, { where: "messaging failed" });
    }
  }
  await database.update(notifications).set({ status: "failed", lastError: errors.join(" | ").slice(0, 500) }).where(eq(notifications.id, id));
  return "failed";
}

/** Best effort right after an action; anything that fails is picked up by the cron. */
export async function deliverNow(ids: (string | null)[], database: Db = db): Promise<void> {
  for (const id of ids) if (id) await deliver(id, database).catch((e) => void reportError(e, { where: "deliverNow" }));
}

/** Cron: send everything due (new and retries). */
export async function flushOutbox(database: Db = db, now = new Date(), limit = 100) {
  const due = await database
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(inArray(notifications.status, ["queued", "failed"]), lte(notifications.nextAttemptAt, now), sql`${notifications.attempts} < ${MAX_ATTEMPTS}`))
    .orderBy(notifications.nextAttemptAt)
    .limit(limit);
  const result = { sent: 0, failed: 0 };
  for (const { id } of due) {
    const r = await deliver(id, database, now);
    if (r === "sent") result.sent++;
    if (r === "failed") result.failed++;
  }
  return result;
}

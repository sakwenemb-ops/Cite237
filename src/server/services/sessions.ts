import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { sessions, users } from "@/server/db/schema";
import { sha256Hex } from "@/server/providers/payments/crypto";

export const SESSION_DAYS = 30;

export type SessionUser = {
  id: string;
  role: "tenant" | "landlord" | "agent" | "verifier" | "admin";
  phone: string;
  fullName: string | null;
  onboarded: boolean;
};

/** Creates a session and returns the raw token. Only its SHA-256 hash is stored. */
export async function createSession(userId: string, database: Db = db): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await database.insert(sessions).values({ userId, tokenHash: sha256Hex(token), expiresAt });
  return { token, expiresAt };
}

export async function userFromToken(token: string | undefined, database: Db = db): Promise<SessionUser | null> {
  if (!token || token.length > 200) return null;
  const [row] = await database
    .select({
      id: users.id,
      role: users.role,
      phone: users.phone,
      fullName: users.fullName,
      status: users.status,
      onboardedAt: users.onboardedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256Hex(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.status !== "active") return null;
  return { id: row.id, role: row.role, phone: row.phone, fullName: row.fullName, onboarded: row.onboardedAt !== null };
}

export async function deleteSession(token: string | undefined, database: Db = db): Promise<void> {
  if (!token) return;
  await database.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(token)));
}

/** "Log out everywhere". */
export async function deleteAllSessions(userId: string, database: Db = db): Promise<void> {
  await database.delete(sessions).where(eq(sessions.userId, userId));
}

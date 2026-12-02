import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db, type Db } from "@/server/db";
import { sessions, users } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { sha256Hex } from "@/server/providers/payments/crypto";

export const SESSION_COOKIE = "cite_session";
const SESSION_DAYS = 30;

export type SessionUser = { id: string; role: string; phone: string; status: string };

/** Creates a session row and returns the raw token (only its hash is stored). Used by the OTP login (Phase 2). */
export async function createSession(userId: string, database: Db = db): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await database.insert(sessions).values({ userId, tokenHash: sha256Hex(token), expiresAt });
  return { token, expiresAt };
}

export async function userFromToken(token: string | undefined, database: Db = db): Promise<SessionUser | null> {
  if (!token) return null;
  const [row] = await database
    .select({ id: users.id, role: users.role, phone: users.phone, status: users.status })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256Hex(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  if (!row || row.status !== "active") return null;
  return row;
}

/** The ONLY place request authentication is decided. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  return userFromToken(jar.get(SESSION_COOKIE)?.value);
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated", "Connectez-vous pour continuer");
  return user;
}

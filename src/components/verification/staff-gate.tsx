import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { getSessionUser, type SessionUser } from "@/server/dal/session";

/** Staff pages: login required; anyone without the role gets a plain 404 (no hint the page exists). */
export async function requireStaff(locale: "fr" | "en", self: string, roles: SessionUser["role"][]): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: self } }, locale });
  if (!roles.includes(user.role)) notFound();
  return user;
}

import { getTranslations } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { redirect } from "@/i18n/navigation";
import { becomePublisherAction } from "@/server/actions/publisher";
import { getSessionUser, type SessionUser } from "@/server/dal/session";

/** Login + onboarding required; returns the user, or null after rendering nothing (redirected). */
export async function requirePublisherPage(locale: "fr" | "en", self: string): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: self } }, locale });
  if (!user.onboarded) return redirect({ href: { pathname: "/bienvenue", query: { next: self } }, locale });
  return user;
}

export const isPublisher = (u: SessionUser) => u.role === "landlord" || u.role === "agent";

export async function NotPublisher({ locale }: { locale: "fr" | "en" }) {
  const t = await getTranslations("Publisher");
  return (
    <section className="max-w-xl space-y-4 rounded-[var(--radius-card)] bg-white p-6 ring-1 ring-line">
      <h1 className="font-sign text-[1.9rem] text-ink">{t("notPublisherTitle")}</h1>
      <p className="text-muted">{t("notPublisherText")}</p>
      <div className="flex flex-wrap gap-2">
        {(["landlord", "agent"] as const).map((role) => (
          <form key={role} action={becomePublisherAction}>
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="role" value={role} />
            <button type="submit" className={buttonClasses({ variant: role === "landlord" ? "gold" : "secondary" })}>
              {role === "landlord" ? t("becomeLandlord") : t("becomeAgent")}
            </button>
          </form>
        ))}
      </div>
    </section>
  );
}


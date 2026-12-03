import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getSessionUser } from "@/server/dal/session";

/** Reads the session cookie, so it streams inside a Suspense boundary in the header. */
export async function AccountButton() {
  await connection();
  const [t, user] = await Promise.all([getTranslations("Nav"), getSessionUser()]);
  if (!user) {
    return (
      <Link
        href="/connexion"
        aria-label={t("login")}
        className={buttonClasses({ variant: "secondary", className: "h-10 whitespace-nowrap px-3 text-sm max-[379px]:size-10 max-[379px]:rounded-full max-[379px]:px-0" })}
      >
        {/* Small phones (under 380 px): an icon, so the header never spills past the screen whatever the font. */}
        <svg viewBox="0 0 24 24" className="size-5 min-[380px]:hidden" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" strokeLinecap="round" />
        </svg>
        <span className="hidden min-[380px]:inline">{t("login")}</span>
      </Link>
    );
  }
  const initial = user.fullName?.trim().charAt(0).toUpperCase();
  return (
    <Link
      href={user.onboarded ? "/compte" : "/bienvenue"}
      aria-label={t("account")}
      className="font-sign grid size-10 place-items-center rounded-full bg-forest-700 text-base text-taxi-400 ring-2 ring-taxi-400/60 hover:bg-forest-900"
    >
      {initial ?? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" strokeLinecap="round" />
        </svg>
      )}
    </Link>
  );
}

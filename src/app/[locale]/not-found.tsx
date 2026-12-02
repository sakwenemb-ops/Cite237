import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("NotFound");
  return (
    <Container className="flex flex-col items-start gap-3 py-20">
      <p className="text-5xl font-extrabold text-brand-600">404</p>
      <h1 className="text-2xl font-bold text-ink">{t("title")}</h1>
      <p className="text-muted">{t("text")}</p>
      <Link href="/" className={buttonClasses()}>
        {t("back")}
      </Link>
    </Container>
  );
}

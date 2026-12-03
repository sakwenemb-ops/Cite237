import { connection } from "next/server";
import { Container } from "@/components/ui/primitives";
import { legalDoc } from "@/content/legal";

/** Reads LEGAL_ENTITY / LEGAL_EMAIL at request time, so it renders per request. */
export async function LegalPage({ locale, which }: { locale: "fr" | "en"; which: "terms" | "privacy" }) {
  await connection();
  const d = legalDoc(locale, which);
  return (
    <Container className="max-w-3xl py-10 sm:py-14">
      <article className="space-y-6">
        <header className="space-y-2">
          <h1 className="font-sign text-[2.1rem] leading-tight text-ink sm:text-[2.8rem]">{d.title}</h1>
          <p className="text-sm text-muted">{d.updated}</p>
        </header>
        <p className="text-lg text-ink">{d.intro}</p>
        {d.sections.map((s) => (
          <section key={s.h} className="space-y-2">
            <h2 className="text-lg font-bold text-ink">{s.h}</h2>
            {s.p.map((p) => <p key={p.slice(0, 40)} className="leading-relaxed text-ink">{p}</p>)}
          </section>
        ))}
      </article>
    </Container>
  );
}

import type { ReactNode } from "react";
import { Container } from "@/components/ui/primitives";

/** Narrow, focused layout for login/onboarding: one task per screen. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="bg-mist">
      <Container className="flex justify-center py-10 sm:py-16">
        <div className="w-full max-w-md">
          <div aria-hidden className="taxi-stripe mb-6 h-2 w-16 rounded-full" />
          <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.6rem]">{title}</h1>
          {subtitle && <p className="mt-3 text-lg text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </Container>
    </div>
  );
}

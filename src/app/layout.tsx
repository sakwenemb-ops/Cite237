import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cite237",
  description: "Verified house listings for Cameroonians in all cities",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Verified Rentals",
  description: "Verified rental listings in Cameroon",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

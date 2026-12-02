import type { MetadataRoute } from "next";

/** PWA manifest: "Add to home screen" on Android, opens full-screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cite237 — Logements vérifiés",
    short_name: "Cite237",
    description: "Maisons et appartements vérifiés à louer au Cameroun",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0b6b4f",
    lang: "fr",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}

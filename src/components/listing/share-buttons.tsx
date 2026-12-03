"use client";

import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * "Partager sur WhatsApp" (opens WhatsApp with the message ready) and the phone's own share sheet,
 * or "Copier le lien" where there is none. The link preview comes from the page's Open Graph tags.
 */
export function ShareButtons({ url, text }: { url: string; text: string }) {
  const t = useTranslations("Share");
  // The phone's share sheet exists only in the browser (false while rendering on the server).
  const canShare = useSyncExternalStore(noop, () => typeof navigator.share === "function", () => false);
  const [copied, setCopied] = useState(false);

  const wa = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`;
  const btn = "inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold ring-2";

  async function other() {
    try {
      if (canShare) await navigator.share({ title: text, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      /* the person closed the share sheet */
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={wa} target="_blank" rel="noopener noreferrer" className={`${btn} bg-[#25d366] text-[#0b2e1c] ring-[#25d366] hover:brightness-95`}>
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.6 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.5-.3Z" />
        </svg>
        {t("whatsapp")}
      </a>
      <button type="button" onClick={other} className={`${btn} bg-white text-ink ring-line hover:ring-forest-500`}>
        {copied ? t("copied") : canShare ? t("share") : t("copy")}
      </button>
    </div>
  );
}

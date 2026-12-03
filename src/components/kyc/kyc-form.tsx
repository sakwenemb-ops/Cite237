"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { shrink } from "@/lib/shrink-image";

type Slot = "front" | "back" | "selfie";

/** Agent ID check: photos are shrunk on the phone, then sent together. */
export function KycForm() {
  const t = useTranslations("Kyc");
  const router = useRouter();
  const [idType, setIdType] = useState<"cni" | "passport" | "receipt">("cni");
  const [files, setFiles] = useState<Partial<Record<Slot, File>>>({});
  const [previews, setPreviews] = useState<Partial<Record<Slot, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const slots: Slot[] = idType === "passport" ? ["front", "selfie"] : ["front", "back", "selfie"];

  function pick(slot: Slot, f: File | undefined) {
    if (!f) return;
    setFiles((x) => ({ ...x, [slot]: f }));
    setPreviews((x) => ({ ...x, [slot]: URL.createObjectURL(f) }));
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    if (slots.some((s) => !files[s])) return setError("photo_missing");
    setSending(true);
    try {
      const body = new FormData();
      body.set("idType", idType);
      body.set("last4", String(form.get("last4") ?? ""));
      body.set("agencyName", String(form.get("agencyName") ?? ""));
      for (const s of slots) body.set(s, await shrink(files[s]!), `${s}.jpg`);
      const res = await fetch("/api/kyc", { method: "POST", body });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j?.error?.message ?? "generic");
        return;
      }
      router.refresh();
    } catch {
      setError("generic");
    } finally {
      setSending(false);
    }
  }

  const field = "mt-1 h-12 w-full rounded-[var(--radius-control)] bg-white px-4 font-normal ring-2 ring-line outline-none focus:ring-forest-500";
  return (
    <form onSubmit={submit} className="space-y-5">
      <fieldset>
        <legend className="mb-2 font-bold text-ink">{t("idType")}</legend>
        <div className="flex flex-wrap gap-2">
          {(["cni", "receipt", "passport"] as const).map((k) => (
            <label key={k}>
              <input type="radio" name="idType" value={k} checked={idType === k} onChange={() => setIdType(k)} className="peer sr-only" />
              <span className="inline-flex h-10 cursor-pointer items-center rounded-full bg-white px-4 text-sm font-bold text-ink ring-2 ring-line peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400">
                {t(`types.${k}`)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-3">
        {slots.map((s) => (
          <label key={s} className="block cursor-pointer space-y-2 rounded-[var(--radius-control)] bg-mist p-3 text-sm font-bold text-ink focus-within:ring-3 focus-within:ring-taxi-400">
            <span>{t(`photos.${s}`)}</span>
            {previews[s] ? (
              // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen photo
              <img src={previews[s]} alt="" className="aspect-[4/3] w-full rounded-[var(--radius-control)] object-cover" />
            ) : (
              <span className="grid aspect-[4/3] place-items-center rounded-[var(--radius-control)] border-2 border-dashed border-line text-muted">{t("takePhoto")}</span>
            )}
            <input type="file" accept="image/*" capture={s === "selfie" ? "user" : "environment"} className="sr-only" onChange={(e) => pick(s, e.target.files?.[0])} aria-label={t(`photos.${s}`)} />
          </label>
        ))}
      </div>
      <p className="text-sm text-muted">{t("photosHint")}</p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block font-bold text-ink">
          {t("last4")}
          <input name="last4" required maxLength={4} autoComplete="off" className={`${field} uppercase tracking-[0.3em]`} />
          <span className="mt-1 block text-sm font-normal text-muted">{t("last4Hint")}</span>
        </label>
        <label className="block font-bold text-ink">
          {t("agency")}
          <input name="agencyName" maxLength={80} className={field} />
        </label>
      </div>

      {error && <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">{t(`errors.${error}` as "errors.generic")}</p>}
      <button type="submit" disabled={sending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>{sending ? t("sending") : t("submit")}</button>
      <p className="text-xs text-muted">{t("privacy")}</p>
    </form>
  );
}

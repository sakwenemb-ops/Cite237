"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/button";

const MAX_SIDE = 2000;

/**
 * Shrinks photos on the phone before upload (a 6 MB camera photo becomes ~400 KB),
 * which matters on expensive mobile data. The server still re-checks and re-encodes everything.
 */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file; // unsupported in this browser: send the original
  }
}

export function PhotoUploader({ listingId, remaining, endpoint, capture }: { listingId: string; remaining: number; endpoint?: string; capture?: boolean }) {
  const t = useTranslations("Publisher");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files].slice(0, Math.max(0, remaining));
    setErrors([]);
    setProgress({ done: 0, total: list.length });
    const failed: string[] = [];
    for (const [i, file] of list.entries()) {
      const body = new FormData();
      body.append("photo", await shrink(file), "photo.jpg");
      try {
        const res = await fetch(endpoint ?? `/api/listings/${listingId}/media`, { method: "POST", body });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          failed.push(err?.error?.message ?? "generic");
        }
      } catch {
        failed.push("generic");
      }
      setProgress({ done: i + 1, total: list.length });
    }
    setProgress(null);
    setErrors(failed);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  const known = new Set(["too_large", "too_small", "unsupported_format", "corrupt", "too_many_photos"]);
  return (
    <div className="space-y-3">
      <input
        ref={input}
        id={`photos-${listingId}`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        {...(capture ? { capture: "environment" as const } : {})}
        className="sr-only"
        disabled={!!progress || remaining <= 0}
        onChange={(e) => upload(e.target.files)}
      />
      <label
        htmlFor={`photos-${listingId}`}
        aria-disabled={!!progress || remaining <= 0}
        className={buttonClasses({ variant: "primary", size: "lg", className: `cursor-pointer ${progress || remaining <= 0 ? "pointer-events-none opacity-50" : ""}` })}
      >
        {progress ? t("uploading", progress) : t("addPhotos")}
      </label>
      {errors.map((e, i) => (
        <p key={i} role="alert" className="text-sm font-medium text-danger">
          {t(`errors.${known.has(e) ? e : "generic"}` as "errors.generic")}
        </p>
      ))}
    </div>
  );
}

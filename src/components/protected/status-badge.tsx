import { getTranslations } from "next-intl/server";

const TONE: Record<string, string> = {
  pending_payment: "bg-taxi-400 text-ink",
  failed: "bg-mist text-muted",
  held: "bg-forest-700 text-white",
  disputed: "bg-danger text-white",
  settling: "bg-taxi-100 text-ink",
  settled: "bg-mist text-ink",
};

export async function StatusBadge({ status }: { status: string }) {
  const t = await getTranslations("Protected");
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[status]}`}>{t(`status.${status}` as "status.held")}</span>;
}

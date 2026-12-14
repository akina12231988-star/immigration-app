"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/Card";
import type { StampFeeCollectionRow, StampFeeCollectionState } from "@/lib/stamp-fee-collection";

type Tab = "受け取り待ち" | "受け取り済み";
// 許可日で絞る（古い許可まで出ると、記録を始める前の申請で埋まるため。既定は90日以内）
const PERIODS = [
  { value: 30, label: "許可日が30日以内" },
  { value: 90, label: "許可日が90日以内" },
  { value: 180, label: "許可日が180日以内" },
  { value: 0, label: "許可日：すべて" },
] as const;

const STATE_STYLE: Record<StampFeeCollectionState, string> = {
  まだ案内していない: "bg-seal/10 text-seal",
  "案内済み・受け取り待ち": "bg-status-notice-bg text-status-notice-fg",
  受け取り済み: "bg-status-approved-bg text-status-approved-fg",
};
const SELECT = "min-h-[36px] rounded-lg border border-border bg-background px-2 text-xs";
const yen = (n: number | null) => (n != null ? `${n.toLocaleString("ja-JP")}円` : "—");

export function StampFeeCollectionClient({ rows, error }: { rows: StampFeeCollectionRow[]; error: string | null }) {
  const [tab, setTab] = useState<Tab>("受け取り待ち");
  const [period, setPeriod] = useState<number>(90);
  const [org, setOrg] = useState("");

  const inPeriod = useMemo(
    () => rows.filter((r) => !period || r.days == null || r.days <= period),
    [rows, period],
  );
  const waiting = inPeriod.filter((r) => r.state !== "受け取り済み");
  const received = inPeriod.filter((r) => r.state === "受け取り済み");
  const list = (tab === "受け取り待ち" ? waiting : received).filter((r) => !org || r.orgName === org);
  const orgs = useMemo(
    () => [...new Set((tab === "受け取り待ち" ? waiting : received).map((r) => r.orgName))].sort((a, b) => a.localeCompare(b, "ja")),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inPeriod, tab],
  );
  const total = list.reduce((s, r) => s + (r.amount ?? 0), 0);

  return (
    <main className="mx-auto max-w-5xl space-y-3 p-4">
      <p className="text-xs text-muted">
        許可が下りた本人負担の申請のうち、まだ本人から収入印紙代を受け取っていないものです。名前を押すと申請詳細が開くので、許可情報の「本人から収入印紙代を受け取る」で案内を送り、受け取ったら記録してください。会社立替・会社負担に切り替えた申請は出ません。
      </p>
      {error && (
        <p role="alert" className="flex items-center gap-1 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          <TriangleAlert size={14} />
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {(["受け取り待ち", "受け取り済み"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setOrg("");
            }}
            className={`rounded-full px-3 py-1 text-xs font-bold ${tab === t ? "bg-brand text-brand-foreground" : "bg-surface text-muted hover:bg-background"}`}
          >
            {t}
            <span className="ml-1 tabular-nums">{t === "受け取り待ち" ? waiting.length : received.length}</span>
          </button>
        ))}
        <select value={period} onChange={(e) => setPeriod(Number(e.target.value))} className={SELECT} aria-label="許可日で絞る">
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select value={org} onChange={(e) => setOrg(e.target.value)} className={SELECT} aria-label="所属機関で絞る">
          <option value="">所属機関：すべて</option>
          {orgs.map((o) => (
            <option key={o} value={o}>
              {o || "（所属機関なし）"}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs font-bold text-muted">
          {list.length}件・合計 {total.toLocaleString("ja-JP")}円
        </span>
      </div>
      <Card className="overflow-x-auto p-0">
        {list.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">
            {tab === "受け取り待ち" ? "受け取り待ちの申請はありません" : "受け取り済みの申請はありません"}
          </p>
        ) : (
          <table className="w-full min-w-[760px] border-collapse text-xs">
            <thead className="border-b border-border bg-background">
              <tr>
                {["申請人", "所属機関", "申請内容", "許可日", "金額", "状態", tab === "受け取り待ち" ? "案内した日" : "受け取った日"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-bold text-muted">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0">
                  <td className="whitespace-nowrap px-2 py-2 font-bold">
                    <Link href={`/applications/${r.id}`} className="text-brand underline">
                      {r.name}
                    </Link>
                  </td>
                  <td className="px-2 py-2">{r.orgName || "—"}</td>
                  <td className="px-2 py-2">{r.content || "—"}</td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                    {r.approvalDate || "—"}
                    {tab === "受け取り待ち" && r.days != null && (
                      <span className={`ml-1 ${r.days >= 30 ? "font-bold text-seal" : "text-muted"}`}>（{r.days}日前）</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">{yen(r.amount)}</td>
                  <td className="whitespace-nowrap px-2 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATE_STYLE[r.state]}`}>{r.state}</span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                    {(tab === "受け取り待ち" ? r.guidedOn : r.receivedOn) || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </main>
  );
}

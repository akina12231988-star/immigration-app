"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { normalizeOrganizationIntake } from "@/lib/organization-intake";
import {
  normalizeResignCounts,
  resignationsInFiscalYear,
  type ResignCounts,
  type ResignationLike,
} from "@/lib/resign-counts";

const NUM = "min-h-[34px] w-20 rounded-lg border border-border bg-background px-2 text-right text-sm tabular-nums";

// 参考様式第1-11-1号「３(1) 離職状況」を作る前の確認。
// 対象年度に退職した外国人（随時報告書の記録）を一覧にし、自己都合＝自発的・会社都合＝非自発的で数える。
// 日本人労働者はアプリに記録が無いので所属機関に聞いて入れる。「この人数で確定」で所属機関に残し、1-11-1号に入る
export function ResignCountsPanel({
  orgId,
  fy,
  canEdit,
}: {
  orgId: string;
  fy: number;
  canEdit: boolean;
}) {
  const [list, setList] = useState<ResignationLike[] | null>(null);
  const [intakeRaw, setIntakeRaw] = useState<unknown>(null);
  const [saved, setSaved] = useState<ResignCounts | null>(null);
  const [jpVol, setJpVol] = useState("");
  const [jpInvol, setJpInvol] = useState("");
  const [frVol, setFrVol] = useState<string | null>(null); // null = 一覧から数えた人数のまま
  const [frInvol, setFrInvol] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    void Promise.all([
      supabase
        .from("resignations")
        .select("id, worker_id, kind, leaving_on, reason, residence_status, workers(name)")
        .eq("organization_id", orgId),
      supabase.from("organizations").select("intake").eq("id", orgId).maybeSingle(),
    ]).then(([r, o]) => {
      if (cancelled) return;
      if (r.error) {
        setError(`退職の記録を読めませんでした: ${r.error.message}`);
        setList([]);
      } else {
        setList(
          ((r.data as unknown as (ResignationLike & { workers?: { name?: string } | null })[]) ?? []).map((x) => ({
            ...x,
            worker_name: x.workers?.name ?? "",
          })),
        );
      }
      const raw = (o.data as { intake?: unknown } | null)?.intake ?? null;
      setIntakeRaw(raw);
      const rc = normalizeResignCounts((raw as { resign_counts?: unknown } | null)?.resign_counts);
      setSaved(rc);
      // 同じ年度で確定済みなら、その人数を最初の値にする
      if (rc && rc.fy === fy) {
        setJpVol(rc.jp_vol);
        setJpInvol(rc.jp_invol);
        setFrVol(rc.fr_vol);
        setFrInvol(rc.fr_invol);
      } else {
        setJpVol("");
        setJpInvol("");
        setFrVol(null);
        setFrInvol(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [orgId, fy]);

  const summary = useMemo(() => resignationsInFiscalYear(list ?? [], fy), [list, fy]);
  const frVolValue = frVol ?? String(summary.vol);
  const frInvolValue = frInvol ?? String(summary.invol);
  const mismatch =
    (frVol != null && frVol !== String(summary.vol)) || (frInvol != null && frInvol !== String(summary.invol));
  const confirmed = saved && saved.fy === fy;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const next: ResignCounts = {
        fy,
        jp_vol: jpVol.trim() || "0",
        jp_invol: jpInvol.trim() || "0",
        fr_vol: frVolValue.trim() || "0",
        fr_invol: frInvolValue.trim() || "0",
        checked_on: new Date().toISOString().slice(0, 10),
      };
      // 所属機関の登録内容（intake）のほかの項目はそのまま残す
      const intake = { ...normalizeOrganizationIntake(intakeRaw), resign_counts: next };
      const { error: err } = await createClient().from("organizations").update({ intake }).eq("id", orgId);
      if (err) throw err;
      setSaved(next);
      setIntakeRaw(intake);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存できませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border-2 border-brand/40 bg-brand/5 p-3 text-xs">
      <p className="text-sm font-bold">1-11-1号 ３(1) 離職状況の確認（{fy}年度：{fy}年4月〜{fy + 1}年3月）</p>
      <p className="text-[11px] leading-relaxed text-muted">
        随時報告書（退職）の記録から、この所属機関を対象年度に退職した外国人を出しています。自己都合＝自発的離職者、会社都合＝非自発的離職者です。
        区分が違う人は「随時報告書」で直してください。日本人労働者の離職者は所属機関に聞いて入れます。
        内容を確かめて「この人数で確定」を押すと、1-11-1号を作るときにこの人数が入ります。
      </p>
      {error && <p className="font-bold text-seal">{error}</p>}
      {list == null ? (
        <p className="flex items-center gap-1 text-muted">
          <Loader2 size={12} className="animate-spin" /> 読み込んでいます…
        </p>
      ) : summary.rows.length === 0 ? (
        <p className="rounded-lg bg-background px-2 py-1.5">対象年度に退職した外国人はいません（外国人労働者は 自発的 0名・非自発的 0名）。</p>
      ) : (
        <table className="w-full border-collapse bg-background">
          <thead>
            <tr className="border-b border-border text-left text-[11px] text-muted">
              <th className="px-2 py-1">氏名</th>
              <th className="px-2 py-1">退職日</th>
              <th className="px-2 py-1">在留資格</th>
              <th className="px-2 py-1">区分</th>
              <th className="px-2 py-1">退職理由</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((r) => (
              <tr key={r.id} className="border-b border-border/60">
                <td className="px-2 py-1 font-bold">
                  <Link href={`/workers/${r.worker_id}`} className="text-brand underline">
                    {r.worker_name || "（氏名なし）"}
                  </Link>
                </td>
                <td className="px-2 py-1 tabular-nums">{r.leaving_on}</td>
                <td className="px-2 py-1">{r.residence_status || "—"}</td>
                <td className="px-2 py-1">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.voluntary ? "bg-brand/10 text-brand" : "bg-seal/10 text-seal"}`}
                  >
                    {r.voluntary ? "自発的（自己都合）" : "非自発的（会社都合）"}
                  </span>
                </td>
                <td className="px-2 py-1 text-muted">{r.reason || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg bg-background p-2">
          <p className="mb-1 font-bold">日本人労働者（所属機関に聞いて入れる）</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              自発的
              <input value={jpVol} onChange={(e) => setJpVol(e.target.value)} inputMode="numeric" placeholder="0" disabled={!canEdit} className={NUM} />名
            </label>
            <label className="flex items-center gap-1">
              非自発的
              <input value={jpInvol} onChange={(e) => setJpInvol(e.target.value)} inputMode="numeric" placeholder="0" disabled={!canEdit} className={NUM} />名
            </label>
          </div>
        </div>
        <div className="rounded-lg bg-background p-2">
          <p className="mb-1 font-bold">
            外国人労働者（上の一覧から：自発的 {summary.vol}名・非自発的 {summary.invol}名）
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              自発的
              <input value={frVolValue} onChange={(e) => setFrVol(e.target.value)} inputMode="numeric" disabled={!canEdit} className={NUM} />名
            </label>
            <label className="flex items-center gap-1">
              非自発的
              <input value={frInvolValue} onChange={(e) => setFrInvol(e.target.value)} inputMode="numeric" disabled={!canEdit} className={NUM} />名
            </label>
          </div>
          {mismatch && (
            <p className="mt-1 font-bold text-seal">
              ⚠ 一覧の人数と違います。アプリに記録の無い外国人（退職の記録を入れていない人）がいるか確かめてください。
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {canEdit && (
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-brand px-3 font-bold text-brand-foreground disabled:opacity-60"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            この人数で確定（1-11-1号に入れる）
          </button>
        )}
        {confirmed ? (
          <span className="font-bold text-status-approved-fg">
            ✓ {saved.checked_on} に確定済み（日本人 自発的{saved.jp_vol}・非自発的{saved.jp_invol}／外国人 自発的{saved.fr_vol}・非自発的
            {saved.fr_invol}）
          </span>
        ) : (
          <span className="font-bold text-seal">
            まだ確定していません{saved ? `（確定済みは ${saved.fy}年度の分）` : ""}。確定するまで 1-11-1号の ３(1) は空欄になります
          </span>
        )}
      </div>
    </div>
  );
}

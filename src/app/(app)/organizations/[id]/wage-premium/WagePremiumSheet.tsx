"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { BackButton } from "@/components/BackButton";
import { rosterJpDate } from "@/lib/roster";
import type { OrgRosterWorker } from "@/lib/supabase/queries/organizations";
import type { WageNoticeWorker } from "@/lib/wage-notice";
import {
  DEFAULT_PREMIUM_RATES,
  hourlyBase,
  mostCommonStartedOn,
  premiumHourly,
  wagePremiumFileName,
  type PremiumRate,
} from "@/lib/wage-premium";

const FIELD =
  "min-h-[36px] rounded-lg border border-border bg-surface px-2 text-sm focus:border-brand focus:outline-none";

const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;

// 時給と割増賃金の一覧（A4横1枚）。
// 名簿の一人ずつ、今の賃金とその適用開始日、1時間あたりの賃金に割増率をかけた時給の額を並べる。
// 割増率・見出しの日付・載せる割増の列は印刷の前にここで変えられる
export function WagePremiumSheet({
  organizationId,
  organizationName,
  workers,
  annualWorkHours,
  today,
}: {
  organizationId: string;
  organizationName: string;
  workers: WageNoticeWorker<OrgRosterWorker>[];
  annualWorkHours: number;
  today: string;
}) {
  const [fromOn, setFromOn] = useState(() => mostCommonStartedOn(workers.map((w) => w.wageStartedOn)));
  const [madeOn, setMadeOn] = useState(today);
  const [rates, setRates] = useState<(PremiumRate & { show: boolean })[]>(() =>
    DEFAULT_PREMIUM_RATES.map((r) => ({ ...r, show: true })),
  );
  const shown = rates.filter((r) => r.show);
  const setRate = (key: string, patch: Partial<PremiumRate & { show: boolean }>) =>
    setRates((cur) => cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const hasMonthly = workers.some((w) => w.wageKind === "月給");

  const printSheet = () => {
    const original = document.title;
    const restore = () => {
      document.title = original;
      window.removeEventListener("afterprint", restore);
    };
    document.title = wagePremiumFileName(organizationName);
    window.addEventListener("afterprint", restore);
    window.print();
  };

  const cell = "border border-black px-1.5 py-[5px] align-middle";

  return (
    <>
      <style>{"@media print{@page{size:A4 landscape;margin:9mm 10mm} body{background:#fff}}"}</style>

      <div className="print:hidden">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-brand px-4 py-3 text-brand-foreground lg:px-8">
          <BackButton fallbackHref={`/organizations/${organizationId}`} />
          <h1 className="flex-1 text-lg font-bold">時給と割増賃金の一覧（A4横で印刷）</h1>
        </div>
        <div className="flex flex-col gap-3 px-4 py-3 lg:px-8">
          <p className="text-xs leading-relaxed text-muted">
            在籍中・審査中の方の今の賃金と、その賃金に割増率をかけた1時間あたりの額の一覧です（名簿は「最低賃金の案内」と同じ方）。
            割増率は法定の最低を入れています。会社の就業規則で高い率のときは下で変えてください。1円未満は四捨五入（50銭以上切り上げ）です。
            月給の方は「月給×12÷年間所定労働時間」で1時間あたりにします
            {hasMonthly && annualWorkHours <= 0 ? "（この所属機関は年間所定労働時間が未登録のため、月給の方は計算できません。「雇用条件」で登録してください）" : ""}。
            印刷の設定で用紙は「A4」、向きは「横」にしてください。
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              見出しの日付（◯年◯月◯日からの賃金）
              <input type="date" value={fromOn} onChange={(e) => setFromOn(e.target.value)} className={FIELD} />
            </label>
            <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
              作成日
              <input type="date" value={madeOn} onChange={(e) => setMadeOn(e.target.value)} className={FIELD} />
            </label>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-[11px] font-bold text-muted">割増率（チェックを外すと、その列を載せずに印刷します）</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {rates.map((r) => (
                <div key={r.key} className="flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1">
                  <input
                    type="checkbox"
                    checked={r.show}
                    onChange={(e) => setRate(r.key, { show: e.target.checked })}
                    className="size-4"
                    aria-label={`${r.label}の列を載せる`}
                  />
                  <span className="flex-1 text-xs font-bold">{r.label}</span>
                  <input
                    value={String(r.pct)}
                    onChange={(e) => setRate(r.key, { pct: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })}
                    inputMode="decimal"
                    className={`${FIELD} w-14 text-right tabular-nums`}
                    aria-label={`${r.label}の割増率`}
                  />
                  <span className="text-xs">%</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={printSheet}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand px-5 text-sm font-bold text-brand-foreground"
            >
              <Printer size={18} />
              印刷・PDF保存（A4横）
            </button>
          </div>
          {workers.length === 0 && (
            <p className="rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs font-bold text-seal">
              状態が「在籍中」の方も、申請が審査中の方もいないため、一覧は空です。
            </p>
          )}
        </div>
      </div>

      {/* 以下が印刷される部分（A4横） */}
      <div className="mx-auto max-w-[277mm] px-4 pb-10 text-black lg:px-0 print:max-w-none print:p-0">
        <section className="text-[10pt] leading-[1.4]">
          <div className="flex items-end justify-between gap-6 border-b-2 border-black pb-1.5">
            <div>
              <p className="text-[15pt] font-bold">
                時給と割増賃金の一覧{fromOn ? `（${rosterJpDate(fromOn)}からの賃金）` : ""}
              </p>
              <p className="mt-0.5 text-[11pt] font-bold">{organizationName}</p>
            </div>
            <p className="text-[9.5pt]">作成日 {rosterJpDate(madeOn)}</p>
          </div>

          <table className="mt-3 w-full border-collapse text-[9.5pt]">
            <thead>
              <tr className="bg-neutral-100 text-[9pt]">
                <th className={`${cell} w-[7mm]`} rowSpan={2}>No</th>
                <th className={`${cell} text-left`} rowSpan={2}>氏名</th>
                <th className={cell} rowSpan={2}>在留資格</th>
                <th className={cell} rowSpan={2}>賃金</th>
                <th className={cell} rowSpan={2}>適用開始日</th>
                <th className={cell} rowSpan={2}>1時間あたり</th>
                <th className={cell} colSpan={Math.max(shown.length, 1)}>割増後の時給（1時間あたり）</th>
              </tr>
              <tr className="bg-neutral-100 text-[8.5pt]">
                {shown.length === 0 && <th className={cell}>—</th>}
                {shown.map((r) => (
                  <th key={r.key} className={cell}>
                    {r.label}
                    <span className="block font-normal">（{r.pct}%増）</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {workers.map((w, i) => {
                const base = hourlyBase(w.wageKind, w.wageAmount, annualWorkHours);
                const differs = !!fromOn && !!w.wageStartedOn && w.wageStartedOn !== fromOn;
                return (
                  <tr key={w.id} className="break-inside-avoid">
                    <td className={`${cell} text-center tabular-nums`}>{i + 1}</td>
                    <td className={cell}>
                      <span className="font-bold">{w.name}</span>
                      {w.kana && <span className="block text-[8pt]">{w.kana}</span>}
                      {w.underReview && <span className="text-[8pt]">（審査中）</span>}
                    </td>
                    <td className={`${cell} text-center`}>{w.residenceStatus}</td>
                    <td className={`${cell} text-right tabular-nums`}>
                      {w.wageKind && w.wageAmount ? `${w.wageKind} ${yen(w.wageAmount)}` : "未登録"}
                    </td>
                    <td className={`${cell} text-center tabular-nums ${differs ? "font-bold" : ""}`}>
                      {w.wageStartedOn ? rosterJpDate(w.wageStartedOn) : "—"}
                    </td>
                    <td className={`${cell} text-right font-bold tabular-nums`}>
                      {base == null ? "—" : yen(Math.round(base))}
                    </td>
                    {shown.length === 0 && <td className={cell} />}
                    {shown.map((r) => (
                      <td key={r.key} className={`${cell} text-right tabular-nums`}>
                        {base == null ? "—" : yen(premiumHourly(base, r.pct))}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>

          <ul className="mt-2 space-y-0.5 text-[8.5pt]">
            <li>※ 割増後の時給は「1時間あたりの賃金 ×（1＋割増率）」で、1円未満は四捨五入しています。</li>
            {shown.map((r) => (
              <li key={r.key}>
                ※ {r.label}（{r.pct}%増）：{r.note}
              </li>
            ))}
            {hasMonthly && (
              <li>
                ※ 月給の方の1時間あたりは「月給×12÷年間所定労働時間
                {annualWorkHours > 0 ? `（${annualWorkHours.toLocaleString("ja-JP")}時間）` : ""}」です（諸手当は含めていません）。
              </li>
            )}
            {fromOn && workers.some((w) => w.wageStartedOn && w.wageStartedOn !== fromOn) && (
              <li>※ 適用開始日が太字の方は、見出しの日付とは別の日から今の賃金になっています。</li>
            )}
          </ul>
        </section>
      </div>
    </>
  );
}

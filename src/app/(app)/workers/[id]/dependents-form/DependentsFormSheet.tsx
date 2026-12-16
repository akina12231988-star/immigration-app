"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BackButton } from "@/components/BackButton";
import { Download } from "lucide-react";
import { Card } from "@/components/ui/Card";
import {
  dependentAge,
  dependentCategoryLabels,
  formatYenAmount,
  isRemittanceAchieved,
  isSpouseRelation,
  remittanceTarget,
  remittanceTotal,
  warekiDate,
  warekiYear,
} from "@/lib/dependents";
import { fuyoOverflow, myNumberIssue, type FuyoFormData } from "@/lib/fuyo-form";
import { resolveFuyoFormYear } from "@/lib/fuyo-form-years";
import { todayStr } from "@/lib/ssw/calc";
import { fuyoFileName } from "@/lib/fuyo-roster";
import { fuyoFormNames, fuyoYearEndJudgement, recommendedFuyoKind } from "@/lib/fuyo-judgement";
import { FuyoAttachChooser } from "./FuyoAttachChooser";
import { createClient } from "@/lib/supabase/client";
import {
  createDocRequestFileTicket,
  markDocRequestCellAttached,
  registerDocRequestFile,
  removeDocRequestCellFiles,
} from "@/app/(app)/organizations/requests/actions";
import type { WorkerDependent } from "@/types/db";

interface FormWorker {
  name: string;
  kana: string;
  birth: string | null;
  address: string;
  myNumber: string;
  hasSpouse: string;
}

// 給与所得者の扶養控除等（異動）申告書（対象年の様式・国税庁の入力用PDF）を、
// 外国人詳細の扶養家族データから自動入力してダウンロードする
export function DependentsFormSheet({
  worker,
  dependents: allDependents,
  initialKind = "入社時",
  initialYear,
  workerId,
  attachTarget,
  remittanceFiles = [],
}: {
  worker: FormWorker;
  dependents: WorkerDependent[];
  initialKind?: "入社時" | "年末調整時";
  initialYear?: string;
  workerId?: string;
  // 会社からの書類の依頼のマスから開いたとき（作った申告書をそのマスに添付する）
  attachTarget?: { requestId: string; itemId: string; requestTitle: string; itemName: string };
  // 同じ依頼の送金証明書のマスに添付した送金明細書（見ながら選べるように）
  remittanceFiles?: { id: string; file_name: string; mime_type: string }[];
}) {
  const router = useRouter();
  const today = todayStr();
  const [householdHead, setHouseholdHead] = useState(worker.name);
  const [headRelation, setHeadRelation] = useState("本人");
  // 発行パターン: 入社時は扶養親族を全員記載、年末調整時は年末の国際送金が
  // 目標に達した人だけを記載する
  const [formKind, setFormKind] = useState<"入社時" | "年末調整時">(initialKind);
  // 年末調整の対象年（西暦）。この年の送金で達成判定し、「生計を一にする事実」欄に合計額を記載する
  const [targetYear, setTargetYear] = useState(initialYear ?? today.slice(0, 4));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unachieved = allDependents.filter((d) => !isRemittanceAchieved(d, today, targetYear));
  const dependents =
    formKind === "年末調整時"
      ? allDependents.filter((d) => isRemittanceAchieved(d, today, targetYear))
      : allDependents;

  const spouse = dependents.find((d) => isSpouseRelation(d.relation));
  const over16 = dependents.filter(
    (d) =>
      !isSpouseRelation(d.relation) &&
      d.birth !== "" &&
      (dependentAge(d.birth, today) ?? 0) >= 16,
  );
  const under16 = dependents.filter(
    (d) => d.birth !== "" && (dependentAge(d.birth, today) ?? 99) < 16,
  );
  const noBirth = dependents.filter((d) => !isSpouseRelation(d.relation) && d.birth === "");

  const buildData = (k: "入社時" | "年末調整時"): FuyoFormData => ({
    kind: k,
    year: targetYear,
    worker,
    householdHead,
    headRelation,
    dependents: k === "年末調整時" ? allDependents.filter((d) => isRemittanceAchieved(d, today, targetYear)) : allDependents,
  });
  const formData: FuyoFormData = buildData(formKind);
  // 依頼のマスから開いたときの、送金額からの判定（入社時・年末調整時を見比べる）
  const judgement = fuyoYearEndJudgement(allDependents, today, targetYear);
  const recommended = recommendedFuyoKind(judgement);
  const overflow = fuyoOverflow(formData, today);

  const makePdf = async (data: FuyoFormData = formData): Promise<Blob> => {
    const res = await fetch("/api/dependents-form", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(j?.error ?? "申告書の生成に失敗しました");
    }
    return res.blob();
  };

  // 選んだ発行パターン（入社時・年末調整時）の申告書を作って、依頼のマスに添付する。
  // 会社へ送る書類は「このマスに添付したもの」に決めて、依頼のチェック表に戻る
  const attachToRequest = async (kind: "入社時" | "年末調整時") => {
    if (!attachTarget || !workerId) return;
    const names = fuyoFormNames(judgement, kind);
    if (
      !window.confirm(
        `${kind}の扶養控除等申告書（記載 ${names.length}人${names.length === 0 ? "・扶養親族なし" : ""}）を作って、「${attachTarget.requestTitle}」の「${attachTarget.itemName}」に添付します。マスに前から添付していた書類は消して、この1つだけにします。よろしいですか？`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const blob = await makePdf(buildData(kind));
      const fileName = fuyoFileName(kind, targetYear, worker.name);
      const mimeType = "application/pdf";
      const ticket = await createDocRequestFileTicket(attachTarget.requestId, workerId, fileName, mimeType);
      if (!ticket.ok) throw new Error(ticket.message);
      const { error: upErr } = await createClient()
        .storage.from("app-files")
        .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: mimeType });
      if (upErr) throw new Error(`アップロードに失敗しました: ${upErr.message}`);
      const reg = await registerDocRequestFile(attachTarget.requestId, workerId, attachTarget.itemId, ticket.path, fileName, mimeType);
      if (!reg.ok) throw new Error(reg.message);
      // マスに前から添付していたもの（入社時・前に作り直したもの）は消して、いま作った1つだけにする
      const cleaned = await removeDocRequestCellFiles(attachTarget.requestId, workerId, attachTarget.itemId, reg.id);
      if (!cleaned.ok) throw new Error(`添付はできましたが、前の添付を消せませんでした: ${cleaned.message}`);
      const mark = await markDocRequestCellAttached(attachTarget.requestId, workerId, attachTarget.itemId, today, {
        kind,
        year: targetYear,
        names,
      });
      if (!mark.ok) throw new Error(`添付はできましたが、チェックを保存できませんでした: ${mark.message}`);
      router.push(`/organizations/requests/${attachTarget.requestId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "添付に失敗しました");
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await makePdf();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `扶養控除等申告書_${formKind}_${worker.name}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "申告書の生成に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  const TOOL_INPUT =
    "min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

  return (
    <>
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-brand px-4 py-3 text-brand-foreground lg:px-8">
        <BackButton fallbackHref="/workers" />
        <h1 className="flex-1 text-lg font-bold">扶養控除等（異動）申告書</h1>
      </div>

      <div className="space-y-4 px-4 py-5 lg:px-8">
        <p className="text-[11px] leading-relaxed text-muted">
          国税庁の入力用PDF（{resolveFuyoFormYear(targetYear, todayStr()).label} 給与所得者の扶養控除等（異動）申告書）に、
          外国人詳細の扶養家族データを自動入力してダウンロードします。
          扶養家族の追加・修正は外国人詳細で行ってください。
          老人扶養親族・特定扶養親族・非居住者の区分は現時点の年齢から自動判定しています。
        </p>

        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
            {error}
          </p>
        )}

        {/* 本人の個人番号が空欄・12桁でないと、申告書の「あなたの個人番号」が空いたままになる */}
        {myNumberIssue(worker.myNumber) && (
          <p role="alert" className="rounded-lg border border-seal/40 bg-seal/10 px-3 py-2 text-sm font-bold text-seal">
            ⚠ {worker.name} の個人番号が{myNumberIssue(worker.myNumber)}です。申告書の「あなたの個人番号」が正しく記載されません。
            {workerId && (
              <a href={`/workers/${workerId}#wd-basic`} target="_blank" rel="noopener noreferrer" className="ml-1 text-brand underline">
                外国人詳細で入力する →
              </a>
            )}
          </p>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">世帯主の氏名</span>
            <input
              value={householdHead}
              onChange={(e) => setHouseholdHead(e.target.value)}
              className={TOOL_INPUT}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">あなたとの続柄</span>
            <input
              value={headRelation}
              onChange={(e) => setHeadRelation(e.target.value)}
              className={`${TOOL_INPUT} w-28`}
            />
          </label>
          <button
            type="button"
            onClick={download}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-brand-foreground disabled:opacity-50"
          >
            <Download size={18} />
            {busy ? "作成中…" : "申告書PDFをダウンロード"}
          </button>
        </div>

        {/* 発行パターンの切り替え */}
        <div>
          <p className="mb-1.5 text-xs font-bold text-muted">発行パターン</p>
          <div className="flex items-center gap-2">
            {(["入社時", "年末調整時"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFormKind(k)}
                className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                  formKind === k
                    ? "border-brand bg-brand text-brand-foreground"
                    : "border-border bg-surface text-muted"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          {formKind === "年末調整時" && (
            <label className="mt-2 flex flex-wrap items-center gap-2 text-xs font-bold text-muted">
              対象年（西暦）
              <input
                type="number"
                min={2000}
                max={2100}
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value)}
                className="min-h-[36px] w-24 rounded-lg border border-border bg-background px-2 text-sm tabular-nums focus:border-brand focus:outline-none"
              />
              <span className="font-medium">
                {warekiYear(targetYear) ? `（${warekiYear(targetYear)}）` : ""}
              </span>
            </label>
          )}
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            {formKind === "入社時"
              ? "入社時: 登録されている扶養親族を全員記載します。"
              : `年末調整時: ${targetYear}年${
                  warekiYear(targetYear) ? `（${warekiYear(targetYear)}）` : ""
                }の国際送金が目標額に達した扶養親族だけを記載し、B欄の「生計を一にする事実」欄にその年（1月1日〜12月31日）の送金合計額を記載します。`}
          </p>
        </div>

        {/* 会社からの書類の依頼のマスから開いたとき: 送金明細書と送金額を見ながら、入社時・年末調整時を選んで添付する */}
        {attachTarget && (
          <FuyoAttachChooser
            target={attachTarget}
            workerId={workerId ?? ""}
            year={targetYear}
            judgement={judgement}
            recommended={recommended}
            remittanceFiles={remittanceFiles}
            busy={busy}
            onAttach={(k) => void attachToRequest(k)}
          />
        )}

        {/* 送金の目標未達成者 */}
        {unachieved.length > 0 && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
              formKind === "年末調整時" ? "bg-seal/10 text-seal" : "bg-background text-muted"
            }`}
          >
            <p className="font-bold">
              {targetYear}年{warekiYear(targetYear) && `（${warekiYear(targetYear)}）`}
              の送金額が目標に達していない扶養親族が {unachieved.length}人います
              {formKind === "年末調整時" ? "（申告書には記載されません）" : ""}
            </p>
            <ul className="mt-1 space-y-0.5">
              {unachieved.map((d, i) => (
                <li key={i}>
                  {d.name || "氏名未入力"}（{d.relation || "続柄未入力"}）… 送金{" "}
                  {formatYenAmount(remittanceTotal(d.remittances, targetYear))} / 目標{" "}
                  {formatYenAmount(remittanceTarget(d, today))}
                </li>
              ))}
            </ul>
            <p className="mt-1 font-medium">
              送金額の入力は外国人詳細の「扶養家族」から行えます。
            </p>
          </div>
        )}

        {(overflow.over16Overflow > 0 || overflow.under16Overflow > 0 || noBirth.length > 0) && (
          <div className="rounded-xl bg-seal/10 px-3.5 py-2.5 text-xs leading-relaxed text-seal">
            {overflow.over16Overflow > 0 && (
              <p>
                16歳以上の扶養親族が様式の4行を超えています（{overflow.over16Overflow}
                人分は入りません）。2枚に分けて作成してください。
              </p>
            )}
            {overflow.under16Overflow > 0 && (
              <p>16歳未満の扶養親族が様式の2行を超えています（{overflow.under16Overflow}人分は入りません）。</p>
            )}
            {noBirth.length > 0 && (
              <p>
                生年月日が未入力の扶養家族（{noBirth.map((d) => d.name || "氏名未入力").join("・")}
                ）は申告書に入りません。外国人詳細で入力してください。
              </p>
            )}
          </div>
        )}

        {/* 記載内容のプレビュー（どの欄に誰が入るか） */}
        <Card className="p-4">
          <p className="mb-2 text-sm font-bold">記載内容</p>
          <dl className="space-y-2 text-sm">
            <PreviewRow
              label="給与の支払者の欄"
              value="記入しません（会社側で記載する欄のため空欄のまま出力します）"
            />
            <PreviewRow
              label="本人"
              value={`${worker.name}${worker.birth ? `（${warekiDate(worker.birth)}生まれ）` : ""} ・ 世帯主 ${householdHead || "未入力"}（${headRelation || "未入力"}） ・ 配偶者の有無 ${spouse || worker.hasSpouse === "有" ? "有" : "無"}`}
            />
            <PreviewRow
              label="A欄 源泉控除対象配偶者"
              value={spouse ? depLine(spouse, today) : "該当なし"}
            />
            <div>
              <dt className="text-[11px] font-bold text-muted">B欄 控除対象扶養親族（16歳以上・4行まで）</dt>
              {over16.length === 0 ? (
                <dd className="text-muted">該当なし</dd>
              ) : (
                over16.slice(0, 4).map((d, i) => (
                  <dd key={i} className="mt-1">
                    {i + 1}. {depLine(d, today)}
                    <span className="mt-0.5 flex flex-wrap gap-1">
                      {dependentCategoryLabels(d, today).map((l) => (
                        <span
                          key={l}
                          className="rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand"
                        >
                          {l}
                        </span>
                      ))}
                    </span>
                  </dd>
                ))
              )}
            </div>
            <PreviewRow
              label="住民税欄 16歳未満の扶養親族（2行まで）"
              value={
                under16.length === 0
                  ? "該当なし"
                  : under16
                      .slice(0, 2)
                      .map((d) => depLine(d, today))
                      .join(" ／ ")
              }
            />
          </dl>
          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            ダウンロードしたPDFは入力済みの確定版（編集不可）です。生計を一にする事実（送金額）の欄と署名は、
            提出前に本人が記入してください。所轄税務署長・市区町村長の欄も必要に応じて記入してください。
          </p>
        </Card>
      </div>
    </>
  );
}

function depLine(d: WorkerDependent, today: string): string {
  const age = d.birth ? dependentAge(d.birth, today) : null;
  const total = remittanceTotal(d.remittances);
  return [
    d.name || "氏名未入力",
    d.relation && `（${d.relation}）`,
    d.birth && `${warekiDate(d.birth)}生まれ`,
    age != null && `${age}歳`,
    total > 0 && `送金 ${formatYenAmount(total)}`,
  ]
    .filter(Boolean)
    .join(" ");
}

function PreviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-bold text-muted">{label}</dt>
      <dd className="whitespace-pre-wrap break-words">{value}</dd>
    </div>
  );
}

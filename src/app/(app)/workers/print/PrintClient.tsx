"use client";

import { useEffect, useRef, useState } from "react";
import {
  printDateLabel,
  printDateParam,
  type PrintDateMode,
} from "@/lib/worker-print-filter";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BackButton } from "@/components/BackButton";
import { Combobox } from "@/components/ui/Combobox";
import QRCode from "qrcode";
import { messengerWebUrl } from "@/lib/messenger-link";
import { AlertTriangle, FileDown, Loader2, Pencil, Printer, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { updateWorker } from "@/lib/supabase/queries/workers";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { uploadWorkerPhoto } from "@/lib/worker-photo";
import { uploadWorkerDoc } from "@/lib/worker-docs";
import {
  EMPTY_PERIOD_CARD,
  isPeriodCardEmpty,
  PERIOD_CARD_FIELDS,
  periodCardKey,
  periodCardValues,
  type GrantValues,
  type PeriodCardInput,
} from "@/lib/worker-period-cards";
import { upsertWorkerPeriodCard } from "@/lib/supabase/queries/worker-period-cards";
import { rosterJpDate } from "@/lib/roster";
import type { VisaHistoryRow } from "@/lib/visa-history";
import type { PrintHistoryNote } from "@/lib/print-history-note";
import type { Organization, WorkerInput } from "@/types/db";

// 過去に在籍していた期間（この期間の個人票も発行できる）
export interface PrintPeriod {
  key: string;
  org: string; // そのときの所属機関名
  start: string; // 雇用開始日
  end: string; // 退職日
  residenceCardUrl: string; // その期間に登録した在留カードの画像
  designationUrl: string; // その期間に登録した指定書の画像
  orgStartOn: string | null; // その機関の雇用開始日（所属機関別の雇用開始日）
  history: VisaHistoryRow[]; // この在籍期間の中で受けた許可（在留資格の履歴）
  grant: GrantValues | null; // 当時の在留カードの内容（記録・申請一覧から）
  grantSource: string; // どこから出した内容か（在留カードの記録 / 申請一覧の許可 / 空）
  card: PeriodCardInput | null; // 保存してある当時の在留カード情報
}

export interface PrintWorker {
  id: string;
  workerCode: string;
  name: string;
  kana: string;
  nationality: string;
  birth: string | null;
  gender: string;
  residenceCardNo: string;
  field: string;
  specialtyGrade: string;
  otherQualifications: string;
  residenceStatus: string;
  residencePermitDate: string | null;
  residenceExpiryDate: string | null;
  employmentStartOn: string | null;
  leavingOn: string | null;
  printNote: string; // 備考（退職日の横に出す自由記入の欄）
  assignedOffice: string;
  employeeCode: string; // 所属機関の社員コード
  residenceNote: string;
  messengerLink: string;
  orgName: string;
  photoUrl: string;
  residenceCardUrl: string;
  designationUrl: string;
}

export function PrintClient({
  organizations,
  selectedOrg,
  orgName,
  individual,
  workerId,
  dateMode,
  from,
  to,
  forCompany,
  forList,
  listForCompany,
  workers,
  periods,
  currentHistory,
  historyById = {},
  currentHistoryNote = null,
  canEdit,
}: {
  organizations: Organization[];
  selectedOrg: string;
  orgName: string;
  individual: boolean;
  workerId: string; // 個人単位の印刷の対象（空なら所属機関などの絞り込み）
  dateMode: PrintDateMode; // 期間の絞り込みに使う日付（在留許可日 / 退職日 / 雇用開始日）
  from: string;
  to: string;
  forCompany: boolean;
  forList: boolean;
  listForCompany: boolean;
  workers: PrintWorker[];
  periods: PrintPeriod[]; // 過去に在籍していた期間（個人単位のときだけ）
  currentHistory: VisaHistoryRow[]; // 今の所属機関にいる間に受けた許可
  historyById?: Record<string, VisaHistoryRow[]>; // まとめて出す個人票の、1人ずつの今の所属機関の在留資格の履歴
  currentHistoryNote?: PrintHistoryNote | null; // 履歴から許可が抜けているときの注意（画面だけ）
  canEdit: boolean; // この画面から情報を訂正できるか（admin / staff）
}) {
  const router = useRouter();
  const printDate = new Date().toLocaleDateString("ja-JP");
  const dateLabel = printDateLabel(dateMode);

  // どの在籍期間の個人票を出すか（"current" = 今の内容。過去は在籍期間のキー）
  const [periodKey, setPeriodKey] = useState("current");
  const selectedPeriod = periods.find((p) => p.key === periodKey) ?? null;
  const baseWorker = workers[0] ?? null;

  // 過去の在籍期間を選んでいるときは、その当時の内容に差し替えて印刷する
  const sheetWorkers: PrintWorker[] =
    selectedPeriod && baseWorker
      ? [
          {
            ...baseWorker,
            ...periodCardValues(
              selectedPeriod,
              selectedPeriod.card,
              selectedPeriod.grant,
              selectedPeriod.orgStartOn,
            ),
            residenceCardUrl: selectedPeriod.residenceCardUrl,
            designationUrl: selectedPeriod.designationUrl,
            // 過去の在籍分の備考は、その期間の入力欄（worker_period_cards.note）で入れたもの
            printNote: selectedPeriod.card?.note ?? "",
          },
        ]
      : workers;

  // 条件変更でURLを組み立て直す（個人単位は worker パラメータを維持。
  // これが消えると誰の印刷か分からなくなり、切替した瞬間に真っ白になる）
  const buildUrl = (
    patch: Partial<{ org: string; from: string; to: string; mode: string; date: string }>,
  ) => {
    const p = new URLSearchParams();
    if (workerId) p.set("worker", workerId);
    const nextOrg = patch.org ?? selectedOrg;
    if (nextOrg) p.set("org", nextOrg);
    const nextFrom = patch.from ?? from;
    const nextTo = patch.to ?? to;
    if (nextFrom) p.set("from", nextFrom);
    if (nextTo) p.set("to", nextTo);
    const nextDate = patch.date ?? printDateParam(dateMode);
    if (nextDate) p.set("date", nextDate);
    const nextMode =
      patch.mode ??
      (forList ? (listForCompany ? "list-company" : "list") : forCompany ? "company" : "internal");
    p.set("mode", nextMode);
    return `/workers/print?${p.toString()}`;
  };

  // 印刷・PDF保存のファイル名（ブラウザの「PDFに保存」はページのタイトルが
  // そのままファイル名になるため、印刷の間だけタイトルを差し替える）
  const sanitize = (s: string) => s.replace(/[\\/:*?"<>|]/g, "").trim();
  const fileName = forList
    ? sanitize(`${orgName || "外国人"}_一覧表`)
    : individual && sheetWorkers.length === 1
      ? sanitize(`${sheetWorkers[0].name}_${sheetWorkers[0].orgName || orgName}_個人票`)
      : sanitize(`${orgName || "外国人"}_個人票`);
  const printWithName = () => {
    const prev = document.title;
    const restore = () => {
      document.title = prev;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    document.title = fileName;
    window.print();
  };

  return (
    <>
      {/* 画面用ツールバー（印刷時は非表示） */}
      <div className="print:hidden">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-brand px-4 py-3 text-brand-foreground lg:px-8">
          <BackButton fallbackHref="/workers" />
          <h1 className="flex-1 text-lg font-bold">A4印刷{individual ? "（個人）" : ""}</h1>
        </div>

        <div className="space-y-3 px-4 py-4 lg:px-8">
          {/* 印刷用途の切替（社内用=QRあり / 会社提出用=QRなし / 一覧表=まとめて1表） */}
          {!individual && (
            <div className="flex rounded-xl border border-border p-0.5">
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "internal" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${!forCompany && !forList ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                社内用（QRあり）
              </button>
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "company" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${forCompany ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                会社提出用（QRなし）
              </button>
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "list" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${forList ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                一覧表
              </button>
            </div>
          )}
          {/* 個人単位のときは用途切替（社内/会社提出）だけ表示 */}
          {individual && (
            <div className="flex rounded-xl border border-border p-0.5">
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "internal" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${!forCompany ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                社内用（QRあり）
              </button>
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "company" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${forCompany ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                会社提出用（QRなし）
              </button>
            </div>
          )}

          {/* 在留資格の履歴から許可が抜けているときの注意。どこを直せば表に出るかを案内する（印刷には出ない） */}
          {individual && !selectedPeriod && currentHistoryNote && baseWorker && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
            >
              <p className="flex items-start gap-1.5 font-bold">
                <AlertTriangle size={15} className="mt-px shrink-0" />
                {currentHistoryNote.title}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-6 leading-relaxed">
                {currentHistoryNote.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <Link
                href={`/workers/${baseWorker.id}`}
                className="mt-1.5 inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 font-bold text-amber-900"
              >
                <UserRound size={13} />
                外国人詳細を開いて直す
              </Link>
            </div>
          )}

          {/* いつの在籍分の個人票かを選ぶ（過去に在籍していた会社の分も発行できる） */}
          {individual && periods.length > 0 && (
            <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
              <p className="text-xs font-bold text-muted">いつの在籍分を発行しますか</p>
              <div className="flex flex-wrap gap-1.5">
                <PeriodChip active={!selectedPeriod} onClick={() => setPeriodKey("current")}>
                  現在の内容
                </PeriodChip>
                {periods.map((p) => (
                  <PeriodChip
                    key={p.key}
                    active={periodKey === p.key}
                    onClick={() => setPeriodKey(p.key)}
                  >
                    {p.org}（{p.start}〜{p.end}）
                  </PeriodChip>
                ))}
              </div>
              {selectedPeriod && baseWorker && (
                <PeriodCardEditor
                  workerId={baseWorker.id}
                  period={selectedPeriod}
                  canEdit={canEdit}
                  onSaved={() => router.refresh()}
                />
              )}
            </div>
          )}

          {forList && (
            <div className="flex max-w-md rounded-xl border border-border p-0.5">
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "list" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${!listForCompany ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                社内用（IDあり）
              </button>
              <button
                type="button"
                onClick={() => router.push(buildUrl({ mode: "list-company" }))}
                className={`flex-1 rounded-lg py-2 text-sm font-bold ${listForCompany ? "bg-brand text-brand-foreground" : "text-muted"}`}
              >
                会社提出用（IDなし）
              </button>
            </div>
          )}

          {!individual && (
            <>
              {/* 会社名を入力すると下に候補が出る（機関が多くても選びやすいように）。
                  label の中に入れると候補のクリックが input に取られて選べないため div で包む */}
              <div className="flex flex-col gap-1">
                <span className="text-xs font-bold text-muted">所属機関で絞り込み</span>
                <Combobox
                  options={organizations.map((o) => ({ id: o.id, label: o.name }))}
                  value={selectedOrg}
                  onChange={(id) => router.push(buildUrl({ org: id }))}
                  placeholder="会社名を入力して検索"
                  className="max-w-md"
                />
              </div>
              {/* 期間で絞り込む日付の切替（在留許可日 / 退職日 / 雇用開始日） */}
              <div className="flex max-w-lg rounded-xl border border-border p-0.5">
                {(["permit", "leaving", "employment"] as PrintDateMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => router.push(buildUrl({ date: printDateParam(m) }))}
                    className={`flex-1 rounded-lg py-2 text-sm font-bold ${dateMode === m ? "bg-brand text-brand-foreground" : "text-muted"}`}
                  >
                    {printDateLabel(m)}で絞り込み
                  </button>
                ))}
              </div>
              {dateMode === "employment" && (
                <p className="text-[11px] text-muted">
                  所属機関を指定したときは、その機関での雇用開始日（所属機関別の記録を優先）で絞り込みます。
                </p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-muted">{dateLabel}（開始）</span>
                  <input type="date" value={from} onChange={(e) => router.push(buildUrl({ from: e.target.value }))} className="min-h-[40px] rounded-xl border border-border bg-surface px-3 text-sm" />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-bold text-muted">{dateLabel}（終了）</span>
                  <input type="date" value={to} onChange={(e) => router.push(buildUrl({ to: e.target.value }))} className="min-h-[40px] rounded-xl border border-border bg-surface px-3 text-sm" />
                </label>
                {(from || to) && (
                  <button type="button" onClick={() => router.push(buildUrl({ from: "", to: "" }))} className="text-xs font-bold text-brand">
                    期間クリア
                  </button>
                )}
              </div>
            </>
          )}

          {workers.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={printWithName}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-brand-foreground"
                >
                  <Printer size={18} />
                  印刷する（{workers.length}名）
                </button>
                <button
                  type="button"
                  onClick={printWithName}
                  className="inline-flex items-center gap-2 rounded-xl border border-brand px-5 py-3 text-sm font-bold text-brand"
                >
                  <FileDown size={18} />
                  PDF出力（{workers.length}名）
                </button>
              </div>
              <p className="text-xs text-muted">
                PDF出力は、印刷画面の送信先で「PDFに保存」を選ぶと「{fileName}」の名前で保存されます。
              </p>
            </div>
          )}
          {!individual && (selectedOrg || from || to) && workers.length === 0 && (
            <p className="text-sm text-muted">条件に合う外国人が見つかりません。</p>
          )}
          {forList && !selectedOrg && !from && !to && (
            <p className="text-sm text-muted">
              所属機関または{dateLabel}の期間を指定すると、一覧表を作成できます。
            </p>
          )}
        </div>
      </div>

      {/* 印刷本体 */}
      {forList ? (
        <div className="print-root">
          {workers.length > 0 && (
            <WorkerListSheet
              workers={workers}
              orgName={orgName}
              dateLabel={dateLabel}
              from={from}
              to={to}
              printDate={printDate}
              showId={!listForCompany}
            />
          )}
        </div>
      ) : (
        <div className="print-root">
          {sheetWorkers.map((w) => (
            <WorkerSheet
              key={`${w.id}-${periodKey}`}
              worker={w}
              orgName={w.orgName || orgName}
              printDate={printDate}
              forCompany={forCompany}
              /* その所属機関にいた間に受けた許可（在留資格の履歴） */
              history={individual ? (selectedPeriod?.history ?? currentHistory) : (historyById[w.id] ?? [])}
              /* 過去の在籍期間の個人票では、画像の見出しを「当時の〜」にする */
              pastPeriod={Boolean(selectedPeriod)}
              /* 過去の在籍期間はその期間の欄（下の入力欄）で直す。
                 ここで直すと今の情報が書き換わってしまうため編集は出さない */
              canEdit={canEdit && !selectedPeriod}
              onSaved={() => router.refresh()}
            />
          ))}
        </div>
      )}

      <style jsx global>{`
        @page {
          size: ${forList ? "A4 landscape" : "A4 portrait"};
          margin: 0;
        }
        @media print {
          .print-root {
            display: block;
          }
          .worker-sheet {
            width: 210mm;
            min-height: 297mm;
            page-break-after: always;
            box-sizing: border-box;
          }
          .list-sheet {
            width: 297mm;
            box-sizing: border-box;
          }
        }
      `}</style>
    </>
  );
}

const LIST_COLS = [
  "No.",
  "ID",
  "氏名",
  "フリガナ",
  "生年月日",
  "性別",
  "現在の在留資格",
  "在留許可日",
  "在留期限",
  "国籍",
  "雇用開始年月日",
  "退職年月日",
  "配属先営業所",
  "居住先",
];

// 在留許可日の期間で絞った外国人の一覧表（A4縦・1表にまとめる）
function WorkerListSheet({
  workers,
  orgName,
  dateLabel,
  from,
  to,
  printDate,
  showId,
}: {
  workers: PrintWorker[];
  orgName: string;
  dateLabel: string; // 期間で絞り込んだ日付の名前（在留許可日 / 退職日）
  from: string;
  to: string;
  printDate: string;
  showId: boolean;
}) {
  const fmt = (d: string | null) => (d ? d.replace(/-/g, "/") : "");
  const period = from || to ? `${fmt(from) || "…"} 〜 ${fmt(to) || "…"}` : "全期間";
  const TD = "border border-gray-400 px-1 py-0.5 align-top";
  // ID列は社内用のみ。会社提出用（showId=false）では出さない
  const cols = showId ? LIST_COLS : LIST_COLS.filter((c) => c !== "ID");

  return (
    <div className="list-sheet mx-auto max-w-[297mm] bg-white p-[8mm] text-black">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[10px] leading-tight">
          {/* thead はページをまたぐと各ページ先頭に繰り返し表示される（見出し＋列名を毎ページに） */}
          <thead>
            <tr>
              <th colSpan={cols.length} className="border border-gray-400 p-0">
                <div className="flex items-end justify-between border-b-2 border-black px-1.5 py-1">
                  <div className="text-left">
                    <span className="text-base font-black">外国人 一覧表</span>
                    <span className="ml-2 text-[10px] font-normal">
                      {orgName ? `所属機関: ${orgName}　` : ""}{dateLabel}: {period}　該当 {workers.length} 名
                    </span>
                  </div>
                  <span className="text-[10px] font-normal text-gray-500">印刷日: {printDate}</span>
                </div>
              </th>
            </tr>
            <tr className="bg-gray-100">
              {cols.map((h) => (
                <th key={h} className="border border-gray-400 px-1 py-0.5 text-left font-bold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {workers.map((w, i) => (
              <tr key={w.id}>
                <td className={`${TD} text-right tabular-nums`}>{i + 1}</td>
                {showId && <td className={`${TD} font-bold tabular-nums`}>{w.workerCode}</td>}
                <td className={`${TD} font-bold`}>{w.name}</td>
                <td className={TD}>{w.kana}</td>
                <td className={`${TD} tabular-nums`}>{fmt(w.birth)}</td>
                <td className={`${TD} text-center`}>{w.gender}</td>
                <td className={TD}>{w.residenceStatus}</td>
                <td className={`${TD} tabular-nums`}>{fmt(w.residencePermitDate)}</td>
                <td className={`${TD} tabular-nums`}>{fmt(w.residenceExpiryDate)}</td>
                <td className={TD}>{w.nationality}</td>
                <td className={`${TD} tabular-nums`}>{fmt(w.employmentStartOn)}</td>
                <td className={`${TD} tabular-nums`}>{fmt(w.leavingOn)}</td>
                <td className={TD}>{w.assignedOffice}</td>
                <td className={TD}>{w.residenceNote}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function WorkerSheet({
  worker,
  orgName,
  printDate,
  forCompany,
  history = [],
  pastPeriod = false,
  canEdit,
  onSaved,
}: {
  worker: PrintWorker;
  orgName: string;
  printDate: string;
  forCompany: boolean;
  history?: VisaHistoryRow[]; // その所属機関にいた間に受けた許可（在留資格の履歴）
  pastPeriod?: boolean; // 過去の在籍期間の個人票か（画像の見出しを「当時の〜」にする）
  canEdit: boolean;
  onSaved: () => void; // 保存後にページのデータを読み直す
}) {
  const [qr, setQr] = useState("");
  // この画面から情報を訂正・追加できる編集モード（画面専用。印刷には出ない）
  const [editing, setEditing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 1項目ずつその場で保存する（外国人詳細まで行かなくても直せるように）
  const saveField = async (column: string, value: string, isDate: boolean) => {
    setSaveError(null);
    try {
      await updateWorker(createClient(), worker.id, {
        [column]: isDate ? value || null : value.trim(),
      } as Partial<WorkerInput>);
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "保存に失敗しました");
    }
  };

  // 顔写真・在留カード・指定書のアップロード（編集モードでクリック / ドロップ）。
  // 保存先は外国人詳細と同じ（写真は workers.photo_path、書類は履歴に追記）
  const [uploading, setUploading] = useState<"" | "photo" | "在留カード" | "指定書">("");
  const uploadImage = async (target: "photo" | "在留カード" | "指定書", file: File | undefined) => {
    if (!file || uploading) return;
    setSaveError(null);
    setUploading(target);
    try {
      if (target === "photo") await uploadWorkerPhoto(worker.id, file);
      else await uploadWorkerDoc(worker.id, target, file);
      onSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setUploading("");
    }
  };
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cardInputRef = useRef<HTMLInputElement>(null);
  const designationInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // 会社提出用は Messenger QR を出さない（描画側でも非表示）
    if (forCompany || !worker.messengerLink) return;
    let cancelled = false;
    // QRを読み取ったときもアプリではなくブラウザで開くよう、messenger.com の形にする
    QRCode.toDataURL(messengerWebUrl(worker.messengerLink), { margin: 1, width: 240 })
      .then((u) => {
        if (!cancelled) setQr(u);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [worker.messengerLink, forCompany]);

  // 編集モードでは各項目がその場で直せる（onBlur で1項目ずつ保存）
  const edit = (column: string, isDate = false) =>
    editing ? { isDate, onSave: (v: string) => void saveField(column, v, isDate) } : undefined;

  return (
    <div className="worker-sheet mx-auto mb-6 max-w-[210mm] border border-border bg-white p-[12mm] text-black print:mb-0 print:border-0">
      <div className="mb-4 flex items-start justify-between border-b-2 border-black pb-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              key={worker.name}
              defaultValue={worker.name}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== worker.name) void saveField("name", v, false);
              }}
              className="w-full max-w-md rounded-lg border border-dashed border-gray-400 px-2 py-1 text-2xl font-black print:hidden"
            />
          ) : (
            <h2 className="text-2xl font-black">
              {worker.name}
              {!forCompany && worker.workerCode && `（${worker.workerCode}）`}
            </h2>
          )}
          {editing && (
            <h2 className="hidden text-2xl font-black print:block">
              {worker.name}
              {!forCompany && worker.workerCode && `（${worker.workerCode}）`}
            </h2>
          )}
          <p className="text-sm">{orgName}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <p className="text-xs text-gray-500">印刷日: {printDate}</p>
          {/* 外国人詳細ページへ（画面専用リンク。印刷には出ない） */}
          <Link
            href={`/workers/${worker.id}`}
            className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-bold text-gray-500 print:hidden"
          >
            <UserRound size={12} />
            外国人詳細
          </Link>
          {/* 情報の訂正・追加（画面専用ボタン。印刷には出ない） */}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditing((v) => !v);
                setSaveError(null);
              }}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold print:hidden ${
                editing ? "border-brand bg-brand/10 text-brand" : "border-gray-300 text-gray-500"
              }`}
            >
              <Pencil size={12} />
              {editing ? "編集を終了" : "情報を訂正"}
            </button>
          )}
        </div>
      </div>
      {saveError && (
        <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-600 print:hidden">{saveError}</p>
      )}
      {editing && (
        <p className="mb-2 text-xs text-gray-500 print:hidden">
          欄を書き換えて別の場所をタップすると、その項目がすぐに保存されます（外国人詳細にも反映されます）
        </p>
      )}

      <div className="flex gap-6">
        {/* 顔写真（編集モードではクリック / ドロップで差し替えできる） */}
        {editing ? (
          <div className="shrink-0">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                void uploadImage("photo", f);
              }}
            />
            <FileDropArea
              onFiles={(files) => void uploadImage("photo", files[0])}
              disabled={Boolean(uploading)}
              title="クリックまたは写真をドロップして差し替えます"
              className="relative flex h-[40mm] w-[32mm] cursor-pointer items-center justify-center overflow-hidden border border-dashed border-gray-400 bg-gray-50"
            >
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="absolute inset-0 z-10 print:hidden"
                aria-label="顔写真をアップロード"
              />
              {worker.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={worker.photoUrl} alt="顔写真" className="h-full w-full object-cover" />
              ) : (
                <span className="px-1 text-center text-[9px] text-gray-400 print:hidden">
                  クリックまたはドロップで写真を登録
                </span>
              )}
              {uploading === "photo" && (
                <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40">
                  <Loader2 size={20} className="animate-spin text-white" />
                </div>
              )}
            </FileDropArea>
          </div>
        ) : (
          <div className="flex h-[40mm] w-[32mm] shrink-0 items-center justify-center overflow-hidden border border-gray-400 bg-gray-50">
            {worker.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={worker.photoUrl} alt="顔写真" className="h-full w-full object-cover" />
            ) : (
              <UserRound size={48} className="text-gray-300" />
            )}
          </div>
        )}

        {/* 外国人情報 */}
        <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
          <Row label="フリガナ" value={worker.kana} edit={edit("kana")} />
          <Row label="国籍" value={worker.nationality} edit={edit("nationality")} />
          <Row label="生年月日" value={worker.birth} edit={edit("birth", true)} />
          <Row label="性別" value={worker.gender} edit={edit("gender")} />
          <Row label="分野・職種" value={worker.field} edit={edit("field")} />
          <Row label="専門級の合格名" value={worker.specialtyGrade} edit={edit("specialty_grade")} />
          <Row
            label="その他の資格・合格名"
            value={worker.otherQualifications}
            edit={edit("other_qualifications")}
          />
          {/* 在留資格・在留カード番号・許可日・在留期限は、下の「在留資格の履歴」に出す。
              履歴が無いとき（機関ごとにまとめて印刷する分など）だけ、ここに出す */}
          {history.length === 0 && (
            <>
              <Row label="在留資格" value={worker.residenceStatus} edit={edit("residence_status")} />
              <Row
                label="在留カード番号"
                value={worker.residenceCardNo}
                edit={edit("residence_card_no")}
              />
              <Row
                label="許可日"
                value={worker.residencePermitDate}
                edit={edit("residence_permit_date", true)}
              />
              <Row
                label="在留期限"
                value={worker.residenceExpiryDate}
                edit={edit("residence_expiry_date", true)}
              />
            </>
          )}
          <Row label="社員コード" value={worker.employeeCode} edit={edit("employee_code")} />
          <Row label="配属先営業所" value={worker.assignedOffice} edit={edit("assigned_office")} />
          <Row label="雇用開始日" value={worker.employmentStartOn} edit={edit("employment_start_on", true)} />
          <Row label="退職日" value={worker.leavingOn} edit={edit("leaving_on", true)} />
          {/* 備考（自由記入。「情報を訂正」からその場で書き込める） */}
          <Row label="備考" value={worker.printNote} edit={edit("print_note")} />
        </dl>

        {/* MessengerリンクQRコード（社内用のみ） */}
        {!forCompany && (
          <div className="flex w-[30mm] shrink-0 flex-col items-center">
            {qr ? (
              // 画面ではQRをクリック（タップ）してもMessengerを開けるようにする
              <a
                href={messengerWebUrl(worker.messengerLink)}
                target="_blank"
                rel="noopener noreferrer"
                title="クリックでMessengerを開きます"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="Messenger QR" className="w-[28mm]" />
              </a>
            ) : (
              <div className="flex h-[28mm] w-[28mm] items-center justify-center border border-dashed border-gray-300 text-[9px] text-gray-400">
                Messenger未登録
              </div>
            )}
            <span className="mt-1 text-[9px] text-gray-500">Messenger</span>
          </div>
        )}
      </div>

      {/* その所属機関にいた間の在留資格の履歴（許可が複数あるときは全部出す） */}
      {history.length > 0 && (
        <div className="mt-5">
          <p className="mb-1 text-[10px] font-bold text-gray-500">
            在留資格の履歴（{orgName || "この所属機関"}にいた間の許可・古い順）
          </p>
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-400 px-1 py-0.5 text-left font-bold">許可日</th>
                <th className="border border-gray-400 px-1 py-0.5 text-left font-bold">在留資格</th>
                <th className="border border-gray-400 px-1 py-0.5 text-left font-bold">在留期限</th>
                <th className="border border-gray-400 px-1 py-0.5 text-left font-bold">
                  在留カード番号
                </th>
              </tr>
            </thead>
            <tbody>
              {history.map((h, i) => (
                <tr key={`${h.permitDate}_${h.status}_${h.cardNo}_${i}`}>
                  <td className="border border-gray-400 px-1 py-0.5 tabular-nums">
                    {rosterJpDate(h.permitDate)}
                  </td>
                  <td className="border border-gray-400 px-1 py-0.5">{h.label}</td>
                  <td className="border border-gray-400 px-1 py-0.5 tabular-nums">
                    {rosterJpDate(h.expiryDate)}
                  </td>
                  <td className="border border-gray-400 px-1 py-0.5 tracking-wide">{h.cardNo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 現在の在留カード画像・指定書画像（下半分を目いっぱい使う）。
          外国人詳細の書類タブで手で選んだ「現在の画像」があればそれ、無ければいちばん新しい画像。
          編集モードではクリック / ドロップで差し替えできる（履歴に追記される） */}
      <div className="mt-6 grid grid-cols-2 gap-4">
        <DocBox
          label={pastPeriod ? "当時の在留カード" : "現在の在留カード"}
          url={worker.residenceCardUrl}
          busy={uploading === "在留カード"}
          inputRef={cardInputRef}
          edit={editing ? { onFile: (f) => void uploadImage("在留カード", f) } : undefined}
        />
        <DocBox
          label={pastPeriod ? "当時の指定書" : "現在の指定書"}
          url={worker.designationUrl}
          busy={uploading === "指定書"}
          inputRef={designationInputRef}
          edit={editing ? { onFile: (f) => void uploadImage("指定書", f) } : undefined}
        />
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  edit,
}: {
  label: string;
  value: string | null;
  // 編集モードのときだけ渡される。入力欄は画面専用で、印刷には保存済みの値が出る
  edit?: { isDate: boolean; onSave: (value: string) => void };
}) {
  return (
    <div className="flex flex-col border-b border-gray-200 pb-1">
      <dt className="text-[10px] font-bold text-gray-500">{label}</dt>
      {edit ? (
        <>
          <dd className="print:hidden">
            <input
              key={value ?? ""}
              type={edit.isDate ? "date" : "text"}
              defaultValue={value ?? ""}
              onBlur={(e) => {
                if (e.target.value !== (value ?? "")) edit.onSave(e.target.value);
              }}
              className="w-full rounded-lg border border-dashed border-gray-400 px-1.5 py-0.5 text-sm font-bold focus:border-brand focus:outline-none"
            />
          </dd>
          <dd className="hidden text-sm font-bold print:block">{value || "—"}</dd>
        </>
      ) : (
        <dd className="text-sm font-bold">{value || "—"}</dd>
      )}
    </div>
  );
}

function DocBox({
  label,
  url,
  busy = false,
  inputRef,
  edit,
}: {
  label: string;
  url: string;
  busy?: boolean; // アップロード中
  inputRef?: React.RefObject<HTMLInputElement | null>; // 隠しファイル入力（refはそのまま渡す）
  // 編集モードのときだけ渡される（クリック / ドロップで差し替え）
  edit?: {
    onFile: (file: File | undefined) => void;
  };
}) {
  const frame = "flex h-[125mm] items-center justify-center overflow-hidden bg-gray-50";
  return (
    <div>
      <p className="mb-1 text-[10px] font-bold text-gray-500">
        {label}
        {edit && (
          <span className="ml-2 font-normal text-gray-400 print:hidden">
            クリックまたはドロップで差し替え
          </span>
        )}
      </p>
      {edit ? (
        <>
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              edit.onFile(f);
            }}
          />
          <FileDropArea
            onFiles={(files) => edit.onFile(files[0])}
            disabled={busy}
            title="クリックまたは画像をドロップして差し替えます"
            className={`${frame} relative cursor-pointer border border-dashed border-gray-400`}
          >
            <button
              type="button"
              onClick={() => inputRef?.current?.click()}
              className="absolute inset-0 z-10 print:hidden"
              aria-label={`${label}をアップロード`}
            />
            {url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={label} className="h-full w-full object-contain" />
            ) : (
              <span className="text-[10px] text-gray-400">未登録（クリックで追加）</span>
            )}
            {busy && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40">
                <Loader2 size={24} className="animate-spin text-white" />
              </div>
            )}
          </FileDropArea>
        </>
      ) : (
        <div className={`${frame} border border-gray-400`}>
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={label} className="h-full w-full object-contain" />
          ) : (
            <span className="text-[10px] text-gray-400">未登録</span>
          )}
        </div>
      )}
    </div>
  );
}

// 在籍期間の切り替えチップ
function PeriodChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${
        active ? "bg-brand text-brand-foreground" : "border border-border text-muted"
      }`}
    >
      {children}
    </button>
  );
}

// その在籍期間の在留カード情報（当時の内容）の入力。
// 空欄のままにした項目は、今の情報・在籍期間の日付で印刷される
function PeriodCardEditor({
  workerId,
  period,
  canEdit,
  onSaved,
}: {
  workerId: string;
  period: PrintPeriod;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [card, setCard] = useState<PeriodCardInput>(period.card ?? EMPTY_PERIOD_CARD);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // 期間を切り替えたら、その期間の保存済みの内容に入れ替える
  const [prevKey, setPrevKey] = useState(period.key);
  if (prevKey !== period.key) {
    setPrevKey(period.key);
    setCard(period.card ?? EMPTY_PERIOD_CARD);
    setSaved(false);
    setError(null);
  }

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await upsertWorkerPeriodCard(createClient(), {
        workerId,
        periodKey: periodCardKey(period),
        orgName: period.org,
        periodStart: period.start,
        periodEnd: period.end,
        card,
      });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(
        err instanceof Error
          ? `保存に失敗しました: ${err.message}（Supabaseで 0136_worker_period_cards.sql を適用してください）`
          : "保存に失敗しました",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-background p-2.5">
      <p className="mb-1 text-[11px] font-bold text-muted">
        {period.org} に在籍していた時の在留カード情報
      </p>
      <p className="mb-2 text-[11px] leading-relaxed text-muted">
        空欄のままなら、退職日の時点で使っていた在留カードの内容と在籍期間の日付で印刷します。
        違うところがあれば入れてください。入れた内容が優先されます。今の在留カードの内容は使いません。
        {isPeriodCardEmpty(period.card) &&
          (period.grant
            ? `　※今は${period.grantSource}（${period.grant.residenceCardNo || "番号未記入"}）の内容で印刷します。`
            : "　※当時の内容が見つからないため、在留カードの欄は空欄で印刷します。ここに入れて保存してください。")}
      </p>
      {error && (
        <p className="mb-2 rounded-lg bg-seal/10 px-2 py-1.5 text-[11px] text-seal">{error}</p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {PERIOD_CARD_FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-0.5 text-[11px] font-bold text-muted">
            {f.label}
            <input
              type={f.date ? "date" : "text"}
              value={(card[f.key] as string | null) ?? ""}
              disabled={!canEdit}
              onChange={(e) => {
                const v = e.target.value;
                setSaved(false);
                setCard((prev) => ({ ...prev, [f.key]: f.date ? v || null : v }));
              }}
              className="min-h-[34px] rounded-lg border border-border bg-surface px-2 text-xs font-normal tabular-nums text-foreground disabled:opacity-60"
            />
          </label>
        ))}
        {/* 備考（個人票の退職日の横に出す自由記入の欄）。この期間の分は worker_period_cards.note に残る */}
        <label className="flex flex-col gap-0.5 text-[11px] font-bold text-muted sm:col-span-3">
          備考（個人票の退職日の横に出ます）
          <input
            type="text"
            value={card.note}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value;
              setSaved(false);
              setCard((prev) => ({ ...prev, note: v }));
            }}
            className="min-h-[34px] rounded-lg border border-border bg-surface px-2 text-xs font-normal text-foreground disabled:opacity-60"
          />
        </label>
      </div>
      {canEdit && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="mt-2 rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {busy ? "保存中…" : saved ? "保存しました" : "この期間の内容を保存"}
        </button>
      )}
    </div>
  );
}

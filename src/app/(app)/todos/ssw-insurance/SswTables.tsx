"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, Download, Loader2, Mail, MessageCircle, Paperclip, Plus, Receipt, Upload, X } from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage } from "@/lib/errors";
import { messengerWebUrl } from "@/lib/messenger-link";
import { displayTodoNo, type TodoStatusOption } from "@/lib/todo";
import { fillXlsxTemplate } from "@/lib/xlsx-form-fill";
import type { SswSalesRow } from "@/lib/supabase/queries/ssw-insurance";
import {
  SSW_CANCEL_FORM_MAX_ROWS,
  SSW_CANCEL_MAILED_STATUS,
  SSW_CANCEL_MAIL_TO,
  SSW_STATE_LABELS,
  sswCancelMailToText,
  SSW_UPLOAD_MAX_ROWS,
  slashDate,
  sswCancelFormCells,
  sswCancelFormRow,
  sswColumnOf,
  isSswStillInsured,
  hasSswRequestRecord,
  isSswPaidBeforeRequest,
  needsNewSswJoinTodo,
  sswStartOnFromPaidOn,
  sswPastJoinSigns,
  sswRowTodo,
  sswEffectiveStartOn,
  sswManualStartOn,
  sswWorkerMonths,
  SSW_JOIN_APPLYING_STATUS,
  SSW_JOIN_TODO_TITLE,
  sswManualMonths,
  sswInsuranceMonths,
  sswResidenceStatusLabel,
  sswMaxMonthsOf,
  isSswMonthsCapped,
  sswUploadCells,
  sswPremium,
  sswPremiumTotal,
  sswUploadRow,
  formatYenInput,
  formatYenLabel,
  parseYenDigits,
  type SswInsuranceRow,
  type SswInsuranceWorker,
  type SswPermitInfo,
} from "@/lib/ssw-insurance";
import { sswCancelRowKey, type SswCancelRow } from "@/lib/ssw-org-cancel";

// 中途解約返戻金明細の1人ぶん（返戻保険料。未入力は null）
export interface SswRefundEntry {
  workerId: string;
  amount: number | null;
}
import { ensureSswTodo, fetchSswExpiries, updateSswInsurance, type SswInsurancePatch } from "@/lib/supabase/queries/ssw-insurance";
import { effectiveResidencePeriod } from "@/lib/residence-card";
import { updateTodo } from "@/lib/supabase/queries/todos";

// 特定技能総合保険のTODOの完了の経過（0139）
const SSW_JOIN_DONE_STATUS = "完了";
import { registerSswCert } from "./actions";
import { uploadSswCertFile } from "./upload-cert";

// 特定技能総合保険の画面（案A）の部品。申込サイトの2つの画面と同じ並びにする。
//  ・SswTabBar: 加入手続き／解約手続き／加入中／加入しない
//  ・SswJoinTable: ① 加入の申込に入れる内容（被保険者情報の並び）＋申込用のファイルを出力
//  ・SswResultTable: ② 加入の結果を登録（被保険者検索の並び）
//  ・SswCancelTable: 退職した人の解約手続き

const MIGRATION = "0171_ssw_insurance_apply.sql";
const TEMPLATE_URL = "/forms/ssw-insurance-upload.xlsx";
// 解約の届出書（変更（解約）届出書）のひな形。被保険者の枠は10人分
const CANCEL_TEMPLATE_URL = "/forms/ssw-insurance-cancel.xlsx";

// 作ったファイルに名前を付けて保存する（すぐにURLを消すとファイル名が付かないことがあるので少し待つ）
function downloadXlsx(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const TH = "border border-[#9fd3e0] bg-[#d7eef4] px-2 py-2 text-[11px] font-bold text-foreground";
const TD = "border border-border px-2 py-1.5 align-middle";
const MONTHS_MIGRATION = "0249_ssw_insurance_months.sql";

// 保険期間（何ヶ月）の欄。ふだんは在留期限までを自動で計算し、押すと手で直せる。
// 手で直した月数は、そのときの保険始期のあいだだけ使う（始期が変わると自動の計算に戻る）
function SswMonthsCell({
  worker: w,
  startOn,
  months,
  canEdit,
  onSaved,
  onError,
}: {
  worker: SswInsuranceWorker;
  startOn: string;
  months: number | null;
  canEdit: boolean;
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [cellError, setCellError] = useState<string | null>(null); // 欄のすぐ下にも出す（画面の上のお知らせは見えないことがあるため）
  const manual = sswManualMonths(w, startOn) != null;
  const auto = startOn ? sswInsuranceMonths(startOn, w.residence_expiry_date, sswMaxMonthsOf(w)) : null;

  const save = async (next: number | null) => {
    setBusy(true);
    setCellError(null);
    onError(null);
    try {
      await updateSswInsurance(createClient(), w.id, {
        ssw_insurance_months: next,
        ssw_insurance_months_start: next ? startOn : null,
      });
      setEditing(false);
      onSaved();
    } catch (err) {
      const msg = dbErrorMessage(err, MONTHS_MIGRATION, "保険期間の保存に失敗しました");
      setCellError(msg);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <span className="flex flex-col items-center gap-1">
        <span className="flex items-center gap-1">
          <input
            type="number"
            min={1}
            max={60}
            value={value}
            autoFocus
            disabled={busy}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEditing(false);
            }}
            className="w-16 rounded-lg border border-border bg-background px-2 py-1 text-right text-sm font-bold"
            aria-label={`${w.name}さんの保険期間（月数）`}
          />
          <span className="text-xs">ヶ月</span>
        </span>
        <span className="flex gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const n = Number(value);
              if (!Number.isInteger(n) || n < 1 || n > 60) {
                setCellError("1〜60の数字で入れてください");
                return;
              }
              void save(n === auto ? null : n);
            }}
            className="rounded-lg bg-brand px-2 py-1 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
          >
            保存
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setEditing(false);
              setCellError(null);
            }}
            className="rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-muted"
          >
            やめる
          </button>
        </span>
        {cellError && (
          <span role="alert" className="max-w-[12rem] whitespace-normal text-[10px] font-bold leading-snug text-seal">
            {cellError}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="flex flex-col items-center">
      {canEdit && startOn ? (
        <button
          type="button"
          onClick={() => {
            setValue(months ? String(months) : "");
            setEditing(true);
          }}
          className="font-bold text-brand underline decoration-dotted underline-offset-2"
          title="押すと月数を直せます"
        >
          {months ? `${months}ヶ月` : "入れる"}
        </button>
      ) : months ? (
        `${months}ヶ月`
      ) : (
        <span className="font-normal text-muted">{startOn && !w.residence_expiry_date ? "在留期限なし" : "―"}</span>
      )}
      {manual ? (
        <span className="block text-[10px] font-normal">
          <span className="font-bold text-status-notice-fg">手入力</span>
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(null)}
              className="ml-1 text-muted underline"
              title={auto ? `自動の計算（${auto}ヶ月）に戻す` : "自動の計算に戻す"}
            >
              計算に戻す{auto ? `（${auto}ヶ月）` : ""}
            </button>
          )}
        </span>
      ) : (
        months &&
        isSswMonthsCapped(startOn, w.residence_expiry_date, sswMaxMonthsOf(w)) && (
          <span className="block text-[10px] font-normal text-muted">上限（在留期限まで届かない）</span>
        )
      )}
      {!manual && startOn && !w.residence_expiry_date && canEdit && (
        <span className="block text-[10px] font-normal text-muted">在留期限なし</span>
      )}
    </span>
  );
}
const CELL_INPUT =
  "min-h-[32px] w-full min-w-0 rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";
const SMALL_BTN =
  "rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-bold text-brand hover:border-brand disabled:opacity-50";

export type SswTabKey = "join" | "cancel" | "refund" | "willCheck" | "active" | "declined";

// 氏名の欄（加入手続き・解約手続きの表で共通）。
// 氏名のリンク・コピーの下に、本人への連絡用に Messenger のリンクを出す（外国人情報に登録があるときだけ）。
// その下に在留資格（特定技能1号かが分かるように）
function SswNameCell({
  worker: w,
  permit,
}: {
  worker: Pick<SswInsuranceWorker, "id" | "name" | "messenger_link" | "residence_status">;
  permit?: SswPermitInfo;
}) {
  return (
    <div>
      <span className="flex items-center gap-1">
        <Link href={`/workers/${w.id}`} className="font-bold text-brand hover:underline">
          {w.name}
        </Link>
        <CopyButton value={w.name} label={`${w.name}の氏名をコピー`} size={12} className="inline-flex" />
      </span>
      {w.messenger_link && (
        <a
          href={messengerWebUrl(w.messenger_link)}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-0.5 inline-flex items-center gap-0.5 text-[10px] font-bold text-brand hover:underline"
          title={`${w.name}さんの Messenger を開く`}
        >
          <MessageCircle size={11} />
          Messenger
        </a>
      )}
      {/* 在留資格（加入の対象は特定技能1号。1号でない人は赤で出す） */}
      {(() => {
        const rs = sswResidenceStatusLabel(w.residence_status);
        return (
          <span
            className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
              rs.is1go ? "bg-status-applied-bg text-status-applied-fg" : "bg-seal/10 text-seal"
            }`}
            title={rs.is1go ? "在留資格（外国人情報）" : "特定技能1号ではありません。在留資格を確かめてください"}
          >
            {rs.is1go ? rs.text : `${rs.text}（1号ではありません）`}
          </span>
        );
      })()}
      {/* 特定技能1号の許可（変更許可・更新許可）・許可日・どの所属機関での許可か */}
      {permit?.ok && (
        <span className="mt-0.5 block text-[10px] font-bold text-status-approved-fg">
          1号{permit.kind}
          {permit.permitDate
            ? `（${permit.permitDate.replace(/-/g, "/")}）`
            : permit.kind === "更新許可" || permit.kind === "変更許可"
              ? "（許可年月日 未入力）"
              : ""}
          {permit.orgName && <span className="ml-1 font-medium text-foreground">{permit.orgName}</span>}
        </span>
      )}
      {/* いま審査中の申請があれば、どの所属機関で審査中か */}
      {permit?.reviewing && (
        <span className="mt-0.5 inline-flex flex-wrap items-center gap-1 text-[10px] font-bold">
          <span className="rounded-full bg-status-notice-bg px-1.5 py-0.5 text-status-notice-fg">審査中</span>
          {permit.reviewOrgName && <span className="text-foreground">{permit.reviewOrgName}</span>}
          {permit.reviewing.appliedOn && <span className="font-medium text-muted">（申請 {permit.reviewing.appliedOn.replace(/-/g, "/")}）</span>}
        </span>
      )}
    </div>
  );
}

export function SswTabBar({
  tab,
  counts,
  onChange,
}: {
  tab: SswTabKey;
  counts: Record<SswTabKey, number>;
  onChange: (tab: SswTabKey) => void;
}) {
  const tabs: { key: SswTabKey; label: string }[] = [
    { key: "join", label: "加入手続き" },
    { key: "cancel", label: "解約手続き" },
    { key: "refund", label: "解約済み・返戻金" },
    { key: "willCheck", label: "外国人負担（意思確認）" },
    { key: "active", label: "加入中" },
    { key: "declined", label: "加入しない" },
  ];
  return (
    <div role="tablist" aria-label="特定技能総合保険" className="flex gap-0.5 overflow-x-auto border-b border-border">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={tab === t.key}
          onClick={() => onChange(t.key)}
          className={`flex min-h-[48px] shrink-0 items-center gap-1.5 border-b-[3px] px-4 text-sm font-bold ${
            tab === t.key ? "border-brand text-brand" : "border-transparent text-muted hover:text-foreground"
          }`}
        >
          {t.label}
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] ${
              t.key === "cancel" && counts.cancel > 0 ? "bg-seal text-seal-foreground" : "bg-background text-muted"
            }`}
          >
            {counts[t.key]}
          </span>
        </button>
      ))}
    </div>
  );
}

// 経過（TODO）の欄: TODOがあれば経過を選ぶ、無ければTODOを作るボタン
function TodoCell({
  row,
  title,
  canEdit,
  statusOptions,
  onMakeTodo,
  onTodoStatus,
}: {
  row: SswInsuranceRow;
  title: string;
  canEdit: boolean;
  statusOptions: TodoStatusOption[];
  onMakeTodo: (title: string) => void;
  onTodoStatus: (todoId: string, status: string) => void;
}) {
  const todo = sswRowTodo(row);
  // 前の加入のTODO（完了・キャンセル）しか無い人は、新しいTODOを作れるようにする
  if (!todo || needsNewSswJoinTodo(row)) {
    return canEdit ? (
      <span className="flex flex-col items-start gap-0.5">
        <button type="button" className={SMALL_BTN} onClick={() => onMakeTodo(title)}>
          <Plus size={11} className="mr-0.5 inline" />
          TODOを作成
        </button>
        {todo && (
          <span className="text-[10px] text-muted">
            前回 {displayTodoNo(todo.todo_no)} {todo.status}
          </span>
        )}
      </span>
    ) : (
      <span className="text-muted">―</span>
    );
  }
  return (
    <span className="flex flex-col gap-0.5">
      <Link href="/todos" className="text-[10px] font-bold text-brand hover:underline">
        {displayTodoNo(todo.todo_no)}
      </Link>
      <select
        value={todo.status}
        disabled={!canEdit}
        onChange={(e) => onTodoStatus(todo.id, e.target.value)}
        className={`${CELL_INPUT} min-w-[6.5rem]`}
        aria-label={`${row.worker.name}の経過`}
      >
        {statusOptions.some((o) => o.name === todo.status) ? null : <option value={todo.status}>{todo.status}</option>}
        {statusOptions.map((o) => (
          <option key={o.id} value={o.name}>
            {o.name}
          </option>
        ))}
      </select>
    </span>
  );
}

function StateBadge({ row, today }: { row: SswInsuranceRow; today: string }) {
  const tone =
    row.state === "expired" || row.state === "cancel"
      ? "bg-seal/10 text-seal"
      : row.state === "soon"
        ? "bg-status-notice-bg text-status-notice-fg"
        : "bg-background text-muted";
  const expiry = row.worker.ssw_insurance_expiry_date;
  return (
    <span className="flex flex-col items-start gap-0.5">
      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}>{SSW_STATE_LABELS[row.state]}</span>
      {expiry && <span className="text-[10px] text-muted">{expiry < today ? "期限 " : "〜"}{slashDate(expiry)}</span>}
    </span>
  );
}

// 保険売上No.（請求書作成の名簿の「保険No.」と同じ売上明細・kind='保険'）。
// いちばん新しい売上の番号を出し、無ければここから入力して売上明細を作る（請求書作成にもそのまま出る）
function SswSalesNoCell({
  worker,
  sale,
  canEdit,
  onSave,
}: {
  worker: Pick<SswInsuranceWorker, "id" | "name">;
  sale: SswSalesRow | undefined; // いちばん新しい保険の売上
  canEdit: boolean;
  onSave: (value: string, entryId: string) => Promise<void>;
}) {
  const saved = sale?.freee_no ?? "";
  const [value, setValue] = useState(saved);
  const [shownSaved, setShownSaved] = useState(saved);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 保存済みの番号が外から変わったら、入力中でないときだけ追従する
  if (saved !== shownSaved) {
    setShownSaved(saved);
    if (!dirty) setValue(saved);
  }
  const commit = async () => {
    const v = value.trim();
    if (v !== value) setValue(v);
    if (v === saved) {
      setDirty(false);
      setFailed(false);
      return;
    }
    if (!v && !sale) {
      setDirty(false);
      return; // 空欄のまま離れただけなら何も作らない
    }
    setBusy(true);
    setFailed(false);
    try {
      await onSave(v, sale?.id ?? "");
      setDirty(false);
    } catch {
      setFailed(true); // 画面の上にもエラーが出る。入力した番号は消さずに「未保存」と出す
    } finally {
      setBusy(false);
    }
  };
  if (!canEdit) {
    return <span className="tabular-nums">{saved || <span className="text-muted">―</span>}</span>;
  }
  return (
    <span className="flex flex-col gap-0.5">
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setDirty(true);
        }}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        disabled={busy}
        placeholder="保険No."
        aria-label={`${worker.name}の保険売上No.`}
        title={sale ? "請求書作成の名簿の保険No.と同じ番号です" : "番号を入れると保険の売上明細ができ、請求書作成の名簿にも出ます"}
        className={`${CELL_INPUT} tabular-nums`}
      />
      {busy && <span className="text-[10px] text-muted">保存中…</span>}
      {failed && <span className="text-[10px] font-bold text-seal">未保存</span>}
      {!busy && !failed && sale && (
        <span className="flex items-center gap-0.5 text-[10px] text-muted">
          <Receipt size={10} />
          {sale.insurance_joined_on ? `加入済み ${slashDate(sale.insurance_joined_on)}` : "売上あり"}
        </span>
      )}
    </span>
  );
}

// ① 加入の申込に入れる内容（申込サイトの「被保険者情報」と同じ並び）
export function SswJoinTable({
  rows,
  today,
  canEdit,
  statusOptions,
  openId,
  onToggle,
  renderDetail,
  onMakeTodo,
  onTodoStatus,
  onSaved,
  onError,
  salesByWorker,
  onSaveSalesNo,
}: {
  rows: SswInsuranceRow[];
  today: string;
  canEdit: boolean;
  statusOptions: TodoStatusOption[];
  openId: string | null;
  onToggle: (workerId: string) => void;
  renderDetail: (row: SswInsuranceRow) => ReactNode; // 詳細（今までのカード）を行の下に出す
  onMakeTodo: (workerId: string, title: string) => void;
  onTodoStatus: (todoId: string, status: string) => void;
  onSaved: () => void;
  onError: (message: string | null) => void;
  salesByWorker: Map<string, SswSalesRow[]>; // 外国人ID → 保険の売上（新しい順）
  onSaveSalesNo: (row: SswInsuranceRow, value: string, entryId: string) => Promise<void>;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.worker.id));
  // チェックした人の保険料の合計（加入タイプA・100％補償期間なし）
  const pickedPremium = sswPremiumTotal(
    rows
      .filter((r) => picked.has(r.worker.id))
      .map((r) => {
        const st = sswEffectiveStartOn(r.worker);
        return st ? sswWorkerMonths(r.worker, st) : null;
      }),
  );

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // 振込日を保存する（保険始期希望日と保険期間はここから計算する）
  const savePaidOn = async (row: SswInsuranceRow, value: string) => {
    onError(null);
    try {
      await updateSswInsurance(createClient(), row.worker.id, { ssw_insurance_paid_on: value || null });
      onSaved();
    } catch (err) {
      onError(dbErrorMessage(err, MIGRATION, "振込日の保存に失敗しました"));
    }
  };

  // チェックした人にまとめて入れる（保険始期希望日・振込日）
  const [bulkStart, setBulkStart] = useState("");
  const [bulkPaid, setBulkPaid] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const saveBulk = async (patch: SswInsurancePatch, label: string) => {
    const ids = rows.filter((r) => picked.has(r.worker.id)).map((r) => r.worker.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    onError(null);
    try {
      const supabase = createClient();
      for (const id of ids) await updateSswInsurance(supabase, id, patch);
      onSaved();
    } catch (err) {
      onError(dbErrorMessage(err, MIGRATION, `${label}の保存に失敗しました`));
    } finally {
      setBulkBusy(false);
    }
  };

  // 申込の前に、保存されている有効期限を読み直して、まだ保険に入っている人がいれば止める（二重加入を防ぐ）。
  // 止めたときは null を返す
  const checkNotInsured = async (targets: SswInsuranceRow[]) => {
    const expiries = await fetchSswExpiries(createClient(), targets.map((r) => r.worker.id));
    const insured = targets.filter((r) =>
      isSswStillInsured({ ssw_insurance_expiry_date: expiries.get(r.worker.id)?.expiry }, today),
    );
    if (insured.length === 0) return expiries;
    onError(
      `保険の期限が残っている人がいるため、止めました。チェックを外してください: ${insured
        .map((r) => `${r.worker.name}（${slashDate(expiries.get(r.worker.id)?.expiry ?? "")}まで）`)
        .join("、")}`,
    );
    return null;
  };

  // 申込サイトの受付番号（加入依頼検索の「受付番号」）を、チェックした人にまとめて登録する。
  // 登録したら加入手続きのTODOを「申込手続中」にする（TODOが無い人は作る）。申込手続中の人は②の表に移る
  const [bulkReqNo, setBulkReqNo] = useState("");
  const [bulkReqOn, setBulkReqOn] = useState(today);
  const saveBulkRequest = async () => {
    const no = bulkReqNo.trim();
    const targets = rows.filter((r) => picked.has(r.worker.id));
    if (!no || targets.length === 0) return;
    if (!window.confirm(`チェックした${targets.length}人に受付番号「${no}」を登録して、加入手続きのTODOを「${SSW_JOIN_APPLYING_STATUS}」にします。よろしいですか？`)) return;
    setBulkBusy(true);
    onError(null);
    try {
      if (!(await checkNotInsured(targets))) return;
      const supabase = createClient();
      for (const r of targets) {
        await updateSswInsurance(supabase, r.worker.id, {
          ssw_insurance_request_no: no,
          ssw_insurance_requested_on: bulkReqOn || null,
        });
        // 未完了の加入手続きのTODO（無ければ作る）を申込手続中にする
        const open = r.todos.join && !r.todos.join.done ? r.todos.join : null;
        const todoId = open ? open.id : (await ensureSswTodo(supabase, r.worker.id, SSW_JOIN_TODO_TITLE)).row?.id;
        if (todoId && open?.status !== SSW_JOIN_APPLYING_STATUS) {
          await updateTodo(supabase, todoId, { status: SSW_JOIN_APPLYING_STATUS });
        }
      }
      setBulkReqNo("");
      setPicked(new Set());
      onSaved();
    } catch (err) {
      onError(dbErrorMessage(err, MIGRATION, "受付番号の登録に失敗しました"));
      onSaved();
    } finally {
      setBulkBusy(false);
    }
  };

  // チェックした人を、申込サイトにアップロードする「特定技能名簿」（Excel）に書き込んでダウンロードする
  const exportFile = async () => {
    const pickedRows = rows.filter((r) => picked.has(r.worker.id));
    const targets = pickedRows.map(sswUploadRow);
    if (targets.length === 0) return;
    if (targets.length > SSW_UPLOAD_MAX_ROWS) {
      onError(`一度に出せるのは${SSW_UPLOAD_MAX_ROWS}人までです`);
      return;
    }
    const ng = targets.filter((t) => t.problems.length > 0);
    if (
      ng.length > 0 &&
      !window.confirm(
        `次の人は足りない項目があるため、その欄は空のまま出力します。よろしいですか？\n\n${ng
          .map((t) => `・${t.name || "（氏名なし）"}: ${t.problems.join("・")}`)
          .join("\n")}`,
      )
    ) {
      return;
    }
    setExporting(true);
    onError(null);
    try {
      const expiries = await checkNotInsured(pickedRows);
      if (!expiries) return;
      // 有効期限が登録されていない人は、加入しているかをアプリでは判断できないので、申込サイトで確認してもらう
      const unknown = pickedRows.filter((r) => !expiries.get(r.worker.id)?.expiry);
      const signed = unknown
        .map((r) => ({
          name: r.worker.name,
          signs: sswPastJoinSigns(
            r,
            (salesByWorker.get(r.worker.id) ?? []).some((s) => !!s.insurance_joined_on),
            expiries.get(r.worker.id)?.certExpiry,
          ),
        }))
        .filter((r) => r.signs.length > 0);
      if (
        unknown.length > 0 &&
        !window.confirm(
          `有効期限の記録がない人が${unknown.length}人います。申込サイトの「被保険者検索」で、まだ加入していないことを確認しましたか？${
            signed.length > 0
              ? `\n\n次の人は前に加入した記録があります。必ず確認してください。\n${signed.map((r) => `・${r.name}: ${r.signs.join("・")}`).join("\n")}`
              : ""
          }`,
        )
      ) {
        return;
      }
      const res = await fetch(TEMPLATE_URL);
      if (!res.ok) throw new Error("申込用のファイルのひな形を読み込めませんでした");
      const bytes = await fillXlsxTemplate(await res.arrayBuffer(), sswUploadCells(targets));
      downloadXlsx(bytes, `特定技能総合保険_申込_${today.replaceAll("-", "")}.xlsx`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "出力に失敗しました");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm font-black">① 加入の申込に入れる内容（申込サイトの「被保険者情報」と同じ並び）</p>
        <button
          type="button"
          disabled={picked.size === 0 || exporting}
          onClick={() => void exportFile()}
          className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          チェックした人（{picked.size}人）を申込用のファイルに出力
        </button>
      </div>
      {picked.size > 0 && (
        <p className="rounded-lg bg-brand/5 px-3 py-2 text-sm">
          チェックした人の保険料の合計（A・なし）:{" "}
          <b className="text-base tabular-nums text-brand">{pickedPremium.total.toLocaleString("ja-JP")}円</b>
          <span className="ml-1 text-xs text-muted">（{pickedPremium.counted}人分）</span>
          {pickedPremium.unknown > 0 && (
            <span className="ml-2 text-xs font-bold text-seal">
              金額が出せない人 {pickedPremium.unknown}人（振込日・在留期限が未入力か、料金表に無い月数）は入っていません
            </span>
          )}
        </p>
      )}
      {/* チェックした人にまとめて入れる */}
      {canEdit && picked.size > 0 && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 rounded-lg border border-brand/30 bg-brand/5 px-3 py-2">
          <p className="w-full text-xs font-bold text-brand">チェックした人（{picked.size}人）にまとめて入れる</p>
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] font-bold text-muted">保険始期希望日</span>
            <span className="flex gap-1.5">
              <input
                type="date"
                value={bulkStart}
                onChange={(e) => setBulkStart(e.target.value)}
                className={CELL_INPUT}
                aria-label="チェックした人の保険始期希望日"
              />
              <button
                type="button"
                disabled={!bulkStart || bulkBusy}
                onClick={() => void saveBulk({ ssw_insurance_start_on: bulkStart }, "保険始期希望日")}
                className="min-h-[36px] shrink-0 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                まとめて変更
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void saveBulk({ ssw_insurance_start_on: null }, "保険始期希望日")}
                className="min-h-[36px] shrink-0 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-muted disabled:opacity-50"
              >
                振込日からの計算に戻す
              </button>
            </span>
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] font-bold text-muted">振込日</span>
            <span className="flex gap-1.5">
              <input
                type="date"
                value={bulkPaid}
                onChange={(e) => setBulkPaid(e.target.value)}
                className={CELL_INPUT}
                aria-label="チェックした人の振込日"
              />
              <button
                type="button"
                disabled={!bulkPaid || bulkBusy}
                onClick={() => void saveBulk({ ssw_insurance_paid_on: bulkPaid }, "振込日")}
                className="min-h-[36px] shrink-0 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                まとめて変更
              </button>
            </span>
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-[11px] font-bold text-muted">受付番号（申込サイトの加入依頼検索）・加入依頼日</span>
            <span className="flex gap-1.5">
              <input
                value={bulkReqNo}
                onChange={(e) => setBulkReqNo(e.target.value)}
                placeholder="R26023344"
                className={`${CELL_INPUT} w-32`}
                aria-label="チェックした人の受付番号"
              />
              <input
                type="date"
                value={bulkReqOn}
                onChange={(e) => setBulkReqOn(e.target.value)}
                className={CELL_INPUT}
                aria-label="チェックした人の加入依頼日"
              />
              <button
                type="button"
                disabled={!bulkReqNo.trim() || bulkBusy}
                onClick={() => void saveBulkRequest()}
                className="min-h-[36px] shrink-0 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                登録して申込手続中にする
              </button>
            </span>
          </label>
          {bulkBusy && <Loader2 size={16} className="mb-2 animate-spin text-brand" />}
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-muted">
        振込日を入れると、保険始期希望日（振込日の翌日。土日なら翌週の月曜日）と保険期間（在留期限まで。12ヶ月を超えるときは12ヶ月。在留期間が2年以上の人は在留期限まで）が自動で入ります。
        保険始期希望日を「まとめて変更」で入れた人は、その日を使います（「手入力」と出ます）。加入タイプは全員A、100％補償期間は「なし」で出力します。
      </p>
      <div className="overflow-x-auto rounded-xl border border-[#9fd3e0] bg-surface">
        <table className="w-full min-w-[68rem] border-collapse text-xs">
          <thead>
            <tr>
              <th className={`${TH} w-8`}>
                <input
                  type="checkbox"
                  checked={allPicked}
                  onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.worker.id)))}
                  aria-label="全員を選ぶ"
                  className="h-4 w-4"
                />
              </th>
              <th className={`${TH} text-left`}>氏名（アルファベット）</th>
              <th className={TH}>国籍</th>
              <th className={TH}>性別</th>
              <th className={TH}>生年月日</th>
              <th className={TH}>在留期限・在留期間</th>
              <th className={TH}>振込日</th>
              <th className={TH}>保険始期希望日</th>
              <th className={TH}>保険期間</th>
              <th className={TH}>保険料（A・なし）</th>
              <th className={`${TH} text-left`}>特定技能所属機関名</th>
              <th className={TH}>いまの状態</th>
              <th className={TH}>保険売上No.</th>
              <th className={TH}>経過</th>
              <th className={TH}></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const w = row.worker;
              const startOn = sswEffectiveStartOn(w);
              const manualStart = !!sswManualStartOn(w);
              const months = startOn ? sswWorkerMonths(w, startOn) : null;
              const open = openId === w.id;
              return (
                <Fragment key={w.id}>
                  <tr className={picked.has(w.id) ? "bg-brand/5" : ""}>
                    <td className={`${TD} text-center`}>
                      <input
                        type="checkbox"
                        checked={picked.has(w.id)}
                        onChange={() => toggle(w.id)}
                        aria-label={`${w.name}を選ぶ`}
                        className="h-4 w-4"
                      />
                    </td>
                    <td className={TD}>
                      <SswNameCell worker={w} permit={row.permit} />
                    </td>
                    <td className={`${TD} text-center`}>{w.nationality || <span className="text-seal">未登録</span>}</td>
                    <td className={`${TD} text-center`}>{w.gender || <span className="text-seal">未登録</span>}</td>
                    <td className={`${TD} text-center`}>{w.birth ? slashDate(w.birth) : <span className="text-seal">未登録</span>}</td>
                    <td className={`${TD} text-center`}>
                      {w.residence_expiry_date ? (
                        <span className="font-bold tabular-nums">{slashDate(w.residence_expiry_date)}</span>
                      ) : (
                        <span className="text-seal">未登録</span>
                      )}
                      <span className="mt-0.5 block text-[11px] text-muted">
                        在留期間 {effectiveResidencePeriod(w) || "未登録"}
                      </span>
                    </td>
                    <td className={TD}>
                      <input
                        type="date"
                        defaultValue={w.ssw_insurance_paid_on ?? ""}
                        key={w.ssw_insurance_paid_on ?? ""}
                        disabled={!canEdit}
                        onBlur={(e) => {
                          if (e.target.value !== (w.ssw_insurance_paid_on ?? "")) void savePaidOn(row, e.target.value);
                        }}
                        aria-label={`${w.name}の振込日`}
                        className={CELL_INPUT}
                      />
                    </td>
                    <td className={`${TD} text-center`}>
                      {startOn ? slashDate(startOn) : <span className="text-muted">振込日から</span>}
                      {!startOn && w.ssw_insurance_paid_on && (
                        <span className="mt-0.5 block text-[10px] font-bold text-status-notice-fg">
                          振込日が前の加入のものです。今回の日付に直してください
                        </span>
                      )}
                      {startOn && (
                        <span className={`mt-0.5 block text-[10px] ${manualStart ? "font-bold text-status-notice-fg" : "text-muted"}`}>
                          {manualStart ? "手入力" : "振込日から"}
                        </span>
                      )}
                    </td>
                    <td className={`${TD} text-center font-bold text-brand`}>
                      <SswMonthsCell
                        worker={w}
                        startOn={startOn}
                        months={months}
                        canEdit={canEdit}
                        onSaved={onSaved}
                        onError={onError}
                      />
                    </td>
                    <td className={`${TD} text-right tabular-nums`}>
                      {months ? (
                        sswPremium(months) != null ? (
                          `${sswPremium(months)!.toLocaleString("ja-JP")}円`
                        ) : (
                          <span className="text-[10px] text-seal">料金表に未登録</span>
                        )
                      ) : (
                        <span className="text-muted">―</span>
                      )}
                    </td>
                    <td className={TD}>{row.orgName || <span className="text-seal">未設定</span>}</td>
                    <td className={TD}>
                      <StateBadge row={row} today={today} />
                    </td>
                    <td className={`${TD} min-w-[9rem]`}>
                      <SswSalesNoCell
                        worker={w}
                        sale={salesByWorker.get(w.id)?.[0]}
                        canEdit={canEdit}
                        onSave={(value, entryId) => onSaveSalesNo(row, value, entryId)}
                      />
                    </td>
                    <td className={TD}>
                      <TodoCell
                        row={row}
                        title="特定技能総合保険の加入手続き"
                        canEdit={canEdit}
                        statusOptions={statusOptions}
                        onMakeTodo={(title) => onMakeTodo(w.id, title)}
                        onTodoStatus={onTodoStatus}
                      />
                    </td>
                    <td className={`${TD} text-center`}>
                      <button type="button" className={SMALL_BTN} onClick={() => onToggle(w.id)} aria-expanded={open}>
                        {open ? <ChevronDown size={11} className="inline" /> : <ChevronRight size={11} className="inline" />}
                        詳細
                      </button>
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={14} className="border border-border bg-background p-2">
                        {renderDetail(row)}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ② 加入の結果を登録（申込サイトの「被保険者検索」と同じ並び）
export function SswResultTable({
  rows,
  today,
  canEdit,
  onWithdraw,
  onBack,
  onSaved,
  onError,
}: {
  rows: SswInsuranceRow[];
  today: string;
  canEdit: boolean;
  onWithdraw: (row: SswInsuranceRow) => Promise<void>; // 間違えて申し込んだ人を今回の申込から外す
  onBack: (row: SswInsuranceRow) => Promise<void>; // まだ申し込んでいない人を①に戻す
  onSaved: () => void;
  onError: (message: string | null) => void;
}) {
  // 添付の枠の外にファイルを落としたとき、ブラウザがそのファイルを開いて入力中の内容が消えるのを防ぐ
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-black">② 加入の結果を登録（申込サイトの「被保険者検索」と同じ並び）</p>
      <p className="text-[11px] leading-relaxed text-muted">
        申込手続中の人です。申込サイトの被保険者検索の結果を入れて「登録」を押すと、保険終期と被保険者証が記録され「加入中」に移ります。
        被保険者証の画像・PDFは、その人の「被保険者証」の枠にドラッグ＆ドロップしてください（「登録」を押したときに保存され、外国人詳細からも開けます）。
      </p>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-background p-4 text-center text-[11px] text-muted">申込手続中の人はいません。</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#9fd3e0] bg-surface">
          <table className="w-full min-w-[72rem] border-collapse text-xs">
            <thead>
              <tr>
                <th className={`${TH} text-left`}>被保険者名</th>
                <th className={`${TH} text-left`}>所属機関名</th>
                <th className={TH}>加入依頼 受付番号</th>
                <th className={TH}>加入依頼日</th>
                <th className={TH}>保険始期</th>
                <th className={TH}>保険終期</th>
                <th className={`${TH} min-w-[12rem]`}>被保険者証（番号・画像）</th>
                <th className={TH}>請求書のリンク</th>
                <th className={TH}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <SswResultRow key={row.worker.id} row={row} today={today} canEdit={canEdit} onWithdraw={onWithdraw} onBack={onBack} onSaved={onSaved} onError={onError} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SswResultRow({
  row,
  today,
  canEdit,
  onWithdraw,
  onBack,
  onSaved,
  onError,
}: {
  row: SswInsuranceRow;
  today: string;
  canEdit: boolean;
  onWithdraw: (row: SswInsuranceRow) => Promise<void>;
  onBack: (row: SswInsuranceRow) => Promise<void>;
  onSaved: () => void;
  onError: (message: string | null) => void;
}) {
  const w = row.worker;
  // 保険の期限が残っているのに申込手続中の人（二重加入のおそれ）
  const stillInsured = isSswStillInsured(w, today);
  const [requestNo, setRequestNo] = useState(w.ssw_insurance_request_no ?? "");
  const [requestedOn, setRequestedOn] = useState(w.ssw_insurance_requested_on ?? "");
  // 保険始期は、まだ入っていなければ振込日から出した保険始期希望日を入れておく
  const [startOn, setStartOn] = useState(
    sswEffectiveStartOn(w) || (isSswPaidBeforeRequest(w) ? "" : sswStartOnFromPaidOn(w.ssw_insurance_paid_on)),
  );
  // 加入依頼のあとに保険終期・被保険者証がもう記録されている人（以前に登録したのにTODOが残った人）は、
  // その内容を入れておく（もう一度「登録」を押せばTODOが完了して②から外れる）
  const registeredAfterRequest =
    !!w.ssw_insurance_expiry_date &&
    !!w.ssw_insurance_no &&
    (!w.ssw_insurance_requested_on || w.ssw_insurance_expiry_date > w.ssw_insurance_requested_on);
  const [endOn, setEndOn] = useState(registeredAfterRequest ? (w.ssw_insurance_expiry_date ?? "") : "");
  const [certNo, setCertNo] = useState(registeredAfterRequest ? (w.ssw_insurance_no ?? "") : "");
  const [invoiceUrl, setInvoiceUrl] = useState("");
  // 被保険者証の画像・PDF（「登録」を押すまでは手元に持っておくだけ）
  const [certFiles, setCertFiles] = useState<File[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const addCertFiles = (list: FileList) => {
    const files = Array.from(list);
    const accepted = files.filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    onError(accepted.length < files.length ? "被保険者証に添付できるのは画像またはPDFだけです" : null);
    setCertFiles((prev) => [...prev, ...accepted]);
  };

  const save = async () => {
    const url = invoiceUrl.trim();
    if (url && !/^https?:\/\//.test(url)) {
      onError("請求書のリンク先は https:// から始まるURLを入れてください");
      return;
    }
    if (endOn && !certNo.trim()) {
      onError("保険終期を入れるときは、被保険者証の番号も入れてください");
      return;
    }
    if (certFiles.length > 0 && !endOn) {
      onError("被保険者証の画像を登録するときは、保険終期と被保険者証の番号も入れてください");
      return;
    }
    if (
      stillInsured &&
      endOn === w.ssw_insurance_expiry_date &&
      !window.confirm(
        `${w.name}さんの保険終期は、すでに記録されている有効期限（${slashDate(endOn)}）と同じです。今回の申込の結果ですか？\n\n前からの加入なら「キャンセル」を押して、「今回の申込から外す」を使ってください。`,
      )
    ) {
      return;
    }
    setBusy(true);
    onError(null);
    try {
      // 画像を先に保存する（失敗したときに、画像のないまま「加入中」に移らないように）
      const uploaded = await Promise.all(certFiles.map((f) => uploadSswCertFile(w.id, f)));
      // 受付番号・加入依頼日・保険始期は先に控えておける（結果が出る前でも保存できる）
      await updateSswInsurance(createClient(), w.id, {
        ssw_insurance_request_no: requestNo.trim(),
        ssw_insurance_requested_on: requestedOn || null,
        ssw_insurance_start_on: startOn || null,
        // 保険終期と被保険者証が入ったら加入の記録にする（一覧・アラートは workers 側を見る）
        ...(endOn
          ? {
              ssw_insurance_no: certNo.trim(),
              ssw_insurance_expiry_date: endOn,
              ssw_insurance_declined: false,
              ssw_insurance_declined_on: null,
            }
          : {}),
      });
      if (endOn) {
        // 画像は1枚ずつ記録する（請求書のリンクは1件目だけ）。画像がなければ番号・期限だけを記録する
        for (const [i, file] of (uploaded.length > 0 ? uploaded : [undefined]).entries()) {
          const res = await registerSswCert({
            workerId: w.id,
            certNo: certNo.trim(),
            expiryDate: endOn,
            invoiceUrl: i === 0 ? url : "",
            ...file,
          });
          if (!res.ok) throw new Error(res.message);
        }
        // 加入の結果（保険終期・被保険者証）が入ったら、加入手続きのTODOを「完了」にする。
        // TODOが「申込手続中」のままだと、加入中になってもこの表（②）から消えないため
        const joinTodo = row.todos.join;
        if (joinTodo && !joinTodo.done) {
          await updateTodo(createClient(), joinTodo.id, { status: SSW_JOIN_DONE_STATUS });
        }
      }
      setCertFiles([]);
      onSaved();
    } catch (err) {
      onError(dbErrorMessage(err, MIGRATION, "登録に失敗しました"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr>
      <td className={TD}>
        <SswNameCell worker={w} permit={row.permit} />
        {stillInsured && (
          <div className="mt-1 rounded-lg border border-seal/40 bg-seal/5 p-1.5 text-[11px] text-seal">
            <p className="font-bold">有効期限 {slashDate(w.ssw_insurance_expiry_date)} の加入の記録があります</p>
            <p>前からの加入なら二重加入です。申込サイトで確認してください。</p>
            {canEdit && (
              <button type="button" disabled={busy} className={`${SMALL_BTN} mt-1`} onClick={() => void onWithdraw(row)}>
                今回の申込から外す
              </button>
            )}
          </div>
        )}
        {!stillInsured && !hasSswRequestRecord(w) && (
          <p className="mt-1 text-[11px] font-bold text-status-notice-fg">
            申込の記録（受付番号・加入依頼日）がありません。TODOが「{row.todos.join?.status}」のため、ここに出ています。
          </p>
        )}
        {!stillInsured && canEdit && (
          <button type="button" disabled={busy} className={`${SMALL_BTN} mt-1`} onClick={() => void onBack(row)}>
            まだ申し込んでいない（①に戻す）
          </button>
        )}
      </td>
      <td className={TD}>{row.orgName}</td>
      <td className={TD}>
        <input value={requestNo} onChange={(e) => setRequestNo(e.target.value)} disabled={!canEdit} placeholder="R00000000" aria-label={`${w.name}の加入依頼 受付番号`} className={CELL_INPUT} />
      </td>
      <td className={TD}>
        <input type="date" value={requestedOn} onChange={(e) => setRequestedOn(e.target.value)} disabled={!canEdit} aria-label={`${w.name}の加入依頼日`} className={CELL_INPUT} />
      </td>
      <td className={TD}>
        <input type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} disabled={!canEdit} aria-label={`${w.name}の保険始期`} className={CELL_INPUT} />
      </td>
      <td className={TD}>
        <input type="date" value={endOn} onChange={(e) => setEndOn(e.target.value)} disabled={!canEdit} aria-label={`${w.name}の保険終期`} className={CELL_INPUT} />
      </td>
      <td className={TD}>
        <input value={certNo} onChange={(e) => setCertNo(e.target.value)} disabled={!canEdit} placeholder="B000000000" aria-label={`${w.name}の被保険者証の番号`} className={CELL_INPUT} />
        <FileDropArea
          onFiles={addCertFiles}
          disabled={!canEdit || busy}
          title={`${w.name}の被保険者証（画像・PDF）をここにドロップ`}
          dropHighlight
          className={`mt-1 rounded-lg border border-dashed p-1 ${certFiles.length > 0 ? "border-status-approved-fg/40 bg-status-approved-bg/30" : "border-border bg-background"}`}
        >
          {certFiles.map((f, i) => (
            <span key={i} className="flex items-center gap-1 px-1 py-0.5 text-[11px]">
              <Paperclip size={11} className="shrink-0 text-muted" />
              <span className="w-0 min-w-0 flex-1 truncate" title={f.name}>
                {f.name}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setCertFiles((prev) => prev.filter((_, j) => j !== i))}
                aria-label={`${f.name}を外す`}
                className="shrink-0 text-muted hover:text-seal disabled:opacity-50"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          <input
            ref={fileInput}
            type="file"
            accept="image/*,application/pdf"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) addCertFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={() => fileInput.current?.click()}
            aria-label={`${w.name}の被保険者証の画像を選ぶ`}
            className="flex min-h-[32px] w-full items-center justify-center gap-1 text-[11px] font-bold text-brand disabled:opacity-50"
          >
            <Upload size={12} />
            {certFiles.length > 0 ? "画像を追加" : "画像をドロップ／選ぶ"}
          </button>
        </FileDropArea>
      </td>
      <td className={TD}>
        <input type="url" value={invoiceUrl} onChange={(e) => setInvoiceUrl(e.target.value)} disabled={!canEdit} placeholder="https://..." aria-label={`${w.name}の請求書のリンク`} className={CELL_INPUT} />
      </td>
      <td className={`${TD} text-center`}>
        <button
          type="button"
          disabled={!canEdit || busy}
          onClick={() => void save()}
          className="rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
        >
          {busy ? "登録中…" : "登録"}
        </button>
      </td>
    </tr>
  );
}

// 退職した人の解約手続き
export function SswCancelTable({
  rows,
  canEdit,
  statusOptions,
  openId,
  onToggle,
  renderDetail,
  onMakeTodo,
  onTodoStatus,
  onCancelled,
  onAdd,
  onSplit,
  onExported,
  onSaveMailing,
  onSaveRefunds,
  today,
  onError,
}: {
  rows: SswCancelRow[];
  canEdit: boolean;
  statusOptions: TodoStatusOption[];
  openId: string | null;
  onToggle: (workerId: string) => void;
  renderDetail: (row: SswCancelRow) => ReactNode;
  onMakeTodo: (row: SswCancelRow) => void;
  onTodoStatus: (todoId: string, status: string) => void;
  onCancelled: (row: SswCancelRow) => void;
  onAdd: () => void; // 所属機関を指定して解約手続きを追加する
  onSplit: (row: SswCancelRow) => void; // 前の所属機関の解約として分ける（転職した人）
  // 以下の workerIds・workerId は行の区別（sswCancelRowKey）。所属機関ごとの記録は記録の id
  // 届出書を出力した人の解約手続きのTODOを「解約書類郵送済み」にする（TODOが無ければ作る）
  onExported: (workerIds: string[]) => Promise<void>;
  // 投函日・追跡番号をまとめて保存する（workers.ssw_insurance_cancel_mailed_on / _tracking_no）
  onSaveMailing: (workerIds: string[], mailedOn: string | null, trackingNo: string) => Promise<void>;
  // 中途解約返戻金明細の返戻金（1人ずつ）と振込日をまとめて保存する。markDone なら解約済みにする
  onSaveRefunds: (entries: SswRefundEntry[], paidOn: string | null, markDone: boolean) => Promise<void>;
  today: string;
  onError: (message: string | null) => void;
}) {
  // 解約の届出書を作る人（チェック）
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  // 届出書を出力した（または「投函日・追跡番号を入力」を押した）人。投函日と追跡番号をまとめて入れる
  const [mailingIds, setMailingIds] = useState<string[]>([]);
  const [mailedOn, setMailedOn] = useState(today);
  const [trackingNo, setTrackingNo] = useState("");
  const [savingMailing, setSavingMailing] = useState(false);
  const mailingRows = rows.filter((r) => mailingIds.includes(sswCancelRowKey(r)));

  const openMailing = (ids: string[]) => {
    setMailingIds(ids);
    setMailedOn(today);
    setTrackingNo("");
  };
  const saveMailing = async () => {
    if (mailingRows.length === 0) return;
    setSavingMailing(true);
    try {
      await onSaveMailing(
        mailingRows.map((r) => sswCancelRowKey(r)),
        mailedOn || null,
        trackingNo.trim(),
      );
      setMailingIds([]);
      setPicked(new Set());
    } finally {
      setSavingMailing(false);
    }
  };

  // 中途解約返戻金明細が届いた人。返戻金を1人ずつ、振込日はまとめて入れる
  const [refundIds, setRefundIds] = useState<string[]>([]);
  const [refundTexts, setRefundTexts] = useState<Record<string, string>>({});
  const [refundPaidOn, setRefundPaidOn] = useState("");
  const [refundMarkDone, setRefundMarkDone] = useState(true);
  const [savingRefund, setSavingRefund] = useState(false);
  const refundRows = rows.filter((r) => refundIds.includes(sswCancelRowKey(r)));
  const refundTotal = refundRows.reduce((sum, r) => sum + (parseYenDigits(refundTexts[sswCancelRowKey(r)] ?? "") ?? 0), 0);
  const openRefund = (ids: string[]) => {
    const targets = rows.filter((r) => ids.includes(sswCancelRowKey(r)));
    setRefundIds(ids);
    setRefundTexts(
      Object.fromEntries(targets.map((r) => [sswCancelRowKey(r), formatYenInput(r.worker.ssw_insurance_refund_amount ?? null)])),
    );
    setRefundPaidOn(targets.find((r) => r.worker.ssw_insurance_refund_paid_on)?.worker.ssw_insurance_refund_paid_on ?? "");
    setRefundMarkDone(true);
  };
  const saveRefund = async () => {
    if (refundRows.length === 0) return;
    setSavingRefund(true);
    try {
      await onSaveRefunds(
        refundRows.map((r) => ({ workerId: sswCancelRowKey(r), amount: parseYenDigits(refundTexts[sswCancelRowKey(r)] ?? "") })),
        refundPaidOn || null,
        refundMarkDone,
      );
      setRefundIds([]);
      setPicked(new Set());
    } catch {
      /* エラーは画面の上に出る。入力は残す */
    } finally {
      setSavingRefund(false);
    }
  };

  const allPicked = rows.length > 0 && rows.every((r) => picked.has(sswCancelRowKey(r)));
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const pickedCount = rows.filter((r) => picked.has(sswCancelRowKey(r))).length;

  // チェックした人を解約の届出書（変更（解約）届出書・Excel）に書き込んでダウンロードする。
  // 合計人数はチェックした人数が入る
  const exportCancelForm = async () => {
    const pickedRows = rows.filter((r) => picked.has(sswCancelRowKey(r)));
    const targets = pickedRows.map(sswCancelFormRow);
    if (targets.length === 0) return;
    if (targets.length > SSW_CANCEL_FORM_MAX_ROWS) {
      onError(`届出書に入れられるのは一度に${SSW_CANCEL_FORM_MAX_ROWS}人までです（チェックを減らしてください）`);
      return;
    }
    const ng = targets.filter((t) => t.problems.length > 0);
    if (
      ng.length > 0 &&
      !window.confirm(
        `次の人は足りない項目があるため、その欄は空のまま出力します。よろしいですか？\n\n${ng
          .map((t) => `・${t.name || "（氏名なし）"}: ${t.problems.join("・")}`)
          .join("\n")}`,
      )
    ) {
      return;
    }
    setExporting(true);
    onError(null);
    try {
      const res = await fetch(CANCEL_TEMPLATE_URL);
      if (!res.ok) throw new Error("解約の届出書のひな形を読み込めませんでした");
      const bytes = await fillXlsxTemplate(await res.arrayBuffer(), sswCancelFormCells(targets, today));
      downloadXlsx(bytes, `特定技能総合保険_解約届_${today.replaceAll("-", "")}.xlsx`);
      // 出力した人の解約手続きのTODOを「解約書類郵送済み」にして、投函日・追跡番号の入力欄を出す
      const ids = pickedRows.map(sswCancelRowKey);
      if (canEdit) await onExported(ids);
      openMailing(ids);
    } catch (err) {
      onError(err instanceof Error ? err.message : "出力に失敗しました");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 text-sm font-black">退職した人・特定技能2号へ移行した人の解約手続き</p>
        {canEdit && (
          <button
            type="button"
            onClick={onAdd}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-brand bg-surface px-3 text-xs font-bold text-brand"
          >
            <Plus size={14} />
            所属機関を指定して解約手続きを追加
          </button>
        )}
        <button
          type="button"
          disabled={pickedCount === 0 || exporting}
          onClick={() => void exportCancelForm()}
          className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          チェックした人（{pickedCount}人）を解約の届出書に出力
        </button>
        {canEdit && (
          <button
            type="button"
            disabled={pickedCount === 0 || exporting}
            onClick={() => openMailing(rows.filter((r) => picked.has(sswCancelRowKey(r))).map((r) => sswCancelRowKey(r)))}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-brand disabled:opacity-50"
            title="出力はせずに、チェックした人の投函日・追跡番号だけを入れ直します"
          >
            <Mail size={14} />
            チェックした人の投函日・追跡番号を入力
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            disabled={pickedCount === 0 || exporting}
            onClick={() => openRefund(rows.filter((r) => picked.has(sswCancelRowKey(r))).map((r) => sswCancelRowKey(r)))}
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-brand disabled:opacity-50"
            title="国際研修サービスから届いた「中途解約返戻金明細のご案内」の返戻保険料と振込日を入れます"
          >
            <Receipt size={14} />
            チェックした人の返戻金（明細）を入力
          </button>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-muted">
        被保険者証明書番号と有効期限が入っていて、有効期限から4か月たっていない人だけを出しています（それより後は解約できません）。特定技能2号へ移行した人は、随時報告書の支援委託終了を記録すると解約手続きのTODOが自動で入ってここに出ます（退職日の欄は空のまま）。解約の手続きが済んだら「解約済み」を押してください。
        届出書に入れる人にチェックを付けて出力すると、変更（解約）届出書（エクセル）に被保険者番号・氏名・変更日（退職日）・変更理由「③自己都合」の○が入り、合計はチェックした人数になります（一度に{SSW_CANCEL_FORM_MAX_ROWS}人まで）。
        出力した人の経過は自動で「{SSW_CANCEL_MAILED_STATUS}」になり、続けて投函日と追跡番号をまとめて入れられます。
      </p>
      {/* 解約書類の送付先（宛名書き用にコピーできる） */}
      <SswCancelMailTo />
      {/* 届出書を出力した人の投函日・追跡番号（1通にまとめて送るので、同じ日付・番号を全員に保存する） */}
      {mailingRows.length > 0 && (
        <div className="rounded-xl border border-brand/40 bg-brand/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-black">
            <Mail size={14} className="text-brand" />
            出力した{mailingRows.length}人の投函日・追跡番号を入力
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {mailingRows.map((r) => r.worker.name).join("・")}
          </p>
          {/* 出力した書類の送り先をここにも出す（宛名を書くときにすぐコピーできる） */}
          <div className="mt-2">
            <SswCancelMailTo />
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-0.5 block text-[11px] text-muted">投函日</span>
              <input
                type="date"
                value={mailedOn}
                onChange={(e) => setMailedOn(e.target.value)}
                className={`${CELL_INPUT} min-w-[9rem]`}
              />
            </label>
            <label className="block min-w-[14rem] flex-1">
              <span className="mb-0.5 block text-[11px] text-muted">追跡番号（レターパックなど）</span>
              <input
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
                placeholder="例: 1234-5678-9012"
                className={`${CELL_INPUT} w-full tabular-nums`}
              />
            </label>
            <button
              type="button"
              disabled={savingMailing || !canEdit}
              onClick={() => void saveMailing()}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {savingMailing && <Loader2 size={14} className="animate-spin" />}
              {mailingRows.length}人に保存
            </button>
            <button
              type="button"
              disabled={savingMailing}
              onClick={() => setMailingIds([])}
              className={SMALL_BTN}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
      {/* 中途解約返戻金明細の返戻金（1人ずつ）と振込日 */}
      {refundRows.length > 0 && (
        <div className="rounded-xl border border-brand/40 bg-brand/5 p-3">
          <p className="flex items-center gap-1.5 text-xs font-black">
            <Receipt size={14} className="text-brand" />
            中途解約返戻金明細の返戻金を入力（{refundRows.length}人）
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            明細（変更（解約）届出書の「返戻保険料」の欄）の金額を1人ずつ入れ、振込日（ご案内に書かれた日）を入れてください。返戻金が無い人は 0 を入れます。
            解約売上No.は「解約済み・返戻金」のタブで入れられます。
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[28rem] border-collapse text-xs">
              <thead>
                <tr>
                  <th className={`${TH} text-left`}>被保険者名</th>
                  <th className={TH}>被保険者証</th>
                  <th className={TH}>返戻保険料（円）</th>
                </tr>
              </thead>
              <tbody>
                {refundRows.map((r) => (
                  <tr key={sswCancelRowKey(r)}>
                    <td className={TD}>{r.worker.name}</td>
                    <td className={`${TD} text-center tabular-nums`}>{r.worker.ssw_insurance_no}</td>
                    <td className={TD}>
                      <input
                        inputMode="numeric"
                        value={refundTexts[sswCancelRowKey(r)] ?? ""}
                        onChange={(e) => {
                          const v = e.target.value.normalize("NFKC").replace(/[^\d,]/g, "");
                          setRefundTexts((prev) => ({ ...prev, [sswCancelRowKey(r)]: v }));
                        }}
                        onBlur={(e) => {
                          const v = formatYenInput(parseYenDigits(e.target.value));
                          setRefundTexts((prev) => ({ ...prev, [sswCancelRowKey(r)]: v }));
                        }}
                        placeholder="例: 1320"
                        aria-label={`${r.worker.name}の返戻保険料`}
                        className={`${CELL_INPUT} text-right tabular-nums`}
                      />
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className={`${TD} text-right font-bold`} colSpan={2}>
                    合計 {refundRows.length}人
                  </td>
                  <td className={`${TD} text-right font-black tabular-nums`}>{formatYenLabel(refundTotal)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-0.5 block text-[11px] text-muted">振込日（ご案内に書かれた日）</span>
              <input
                type="date"
                value={refundPaidOn}
                onChange={(e) => setRefundPaidOn(e.target.value)}
                className={`${CELL_INPUT} min-w-[9rem]`}
              />
            </label>
            <label className="flex min-h-[36px] items-center gap-1.5 text-[11px] font-bold">
              <input
                type="checkbox"
                checked={refundMarkDone}
                onChange={(e) => setRefundMarkDone(e.target.checked)}
                className="h-4 w-4"
              />
              あわせて解約済みにする
            </label>
            <button
              type="button"
              disabled={savingRefund || !canEdit}
              onClick={() => void saveRefund()}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {savingRefund && <Loader2 size={14} className="animate-spin" />}
              {refundRows.length}人に保存
            </button>
            <button type="button" disabled={savingRefund} onClick={() => setRefundIds([])} className={SMALL_BTN}>
              閉じる
            </button>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-background p-4 text-center text-[11px] text-muted">解約手続きが必要な人はいません。</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#9fd3e0] bg-surface">
          <table className="w-full min-w-[58rem] border-collapse text-xs">
            <thead>
              <tr>
                <th className={`${TH} w-8`}>
                  <input
                    type="checkbox"
                    checked={allPicked}
                    onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => sswCancelRowKey(r))))}
                    aria-label="全員を選ぶ"
                    className="h-4 w-4"
                  />
                </th>
                <th className={`${TH} text-left`}>被保険者名</th>
                <th className={`${TH} text-left`}>所属機関名</th>
                <th className={TH}>退職日</th>
                <th className={TH}>保険終期</th>
                <th className={TH}>被保険者証</th>
                <th className={TH}>経過</th>
                <th className={TH}>郵送（投函日・追跡番号）</th>
                <th className={TH}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const w = row.worker;
                const key = sswCancelRowKey(row);
                const open = openId === key;
                return (
                  <Fragment key={key}>
                    <tr className={picked.has(key) ? "bg-brand/5" : ""}>
                      <td className={`${TD} text-center`}>
                        <input
                          type="checkbox"
                          checked={picked.has(key)}
                          onChange={() => toggle(key)}
                          aria-label={`${w.name}を届出書に入れる`}
                          className="h-4 w-4"
                        />
                      </td>
                      <td className={TD}>
                        <SswNameCell worker={w} permit={row.permit} />
                      </td>
                      <td className={TD}>
                        {row.orgName}
                        {!row.orgCancel && canEdit && w.leaving_on && w.status === "在籍中" && (
                          <button type="button" className={`${SMALL_BTN} mt-1 block`} onClick={() => onSplit(row)}>
                            前の所属機関の解約として分ける
                          </button>
                        )}
                      </td>
                      <td className={`${TD} text-center`}>{w.leaving_on ? slashDate(w.leaving_on) : "―"}</td>
                      <td className={`${TD} text-center`}>{slashDate(w.ssw_insurance_expiry_date)}</td>
                      <td className={`${TD} text-center`}>{w.ssw_insurance_no}</td>
                      <td className={TD}>
                        <TodoCell
                          row={row}
                          title="特定技能総合保険の解約手続き"
                          canEdit={canEdit}
                          statusOptions={statusOptions}
                          onMakeTodo={() => onMakeTodo(row)}
                          onTodoStatus={onTodoStatus}
                        />
                      </td>
                      <td className={`${TD} whitespace-nowrap text-center text-[11px]`}>
                        {w.ssw_insurance_cancel_mailed_on || (w.ssw_insurance_cancel_tracking_no ?? "").trim() ? (
                          <span className="inline-flex flex-col items-center gap-0.5">
                            <span className="tabular-nums">{w.ssw_insurance_cancel_mailed_on ? slashDate(w.ssw_insurance_cancel_mailed_on) : "投函日なし"}</span>
                            {(w.ssw_insurance_cancel_tracking_no ?? "").trim() ? (
                              <span className="inline-flex items-center gap-0.5 tabular-nums text-muted">
                                {w.ssw_insurance_cancel_tracking_no}
                                <CopyButton value={w.ssw_insurance_cancel_tracking_no ?? ""} label="追跡番号をコピー" size={11} />
                              </span>
                            ) : (
                              <span className="text-muted">追跡番号なし</span>
                            )}
                          </span>
                        ) : (
                          <span className="text-muted">―</span>
                        )}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-center`}>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => onCancelled(row)}
                            className="mr-1 rounded-lg bg-brand px-2.5 py-1.5 text-[11px] font-bold text-brand-foreground"
                          >
                            解約済み
                          </button>
                        )}
                        <button type="button" className={SMALL_BTN} onClick={() => onToggle(key)} aria-expanded={open}>
                          {open ? <ChevronDown size={11} className="inline" /> : <ChevronRight size={11} className="inline" />}
                          詳細
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={9} className="border border-border bg-background p-2">
                          {renderDetail(row)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// 解約書類の送付先・問合せ先。会社名・住所・電話番号をそれぞれコピーでき、宛名はまとめてコピーできる
function SswCancelMailTo() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-background px-3 py-2 text-[11px]">
      <span className="font-bold text-muted">書類送付・問合せ先</span>
      <span className="inline-flex items-center gap-1 font-bold">
        {SSW_CANCEL_MAIL_TO.company}
        <CopyButton value={SSW_CANCEL_MAIL_TO.company} label="会社名をコピー" size={12} />
      </span>
      <span className="inline-flex items-center gap-1">
        {SSW_CANCEL_MAIL_TO.postal}　{SSW_CANCEL_MAIL_TO.address}
        <CopyButton value={`${SSW_CANCEL_MAIL_TO.postal} ${SSW_CANCEL_MAIL_TO.address}`} label="住所をコピー" size={12} />
      </span>
      <span className="inline-flex items-center gap-1 tabular-nums">
        TEL {SSW_CANCEL_MAIL_TO.tel}
        <CopyButton value={SSW_CANCEL_MAIL_TO.tel} label="電話番号をコピー" size={12} />
      </span>
      <span className="tabular-nums text-muted">FAX {SSW_CANCEL_MAIL_TO.fax}</span>
      <span className="inline-flex items-center gap-1 font-bold text-brand">
        <CopyButton value={sswCancelMailToText()} label="宛名（郵便番号・住所・会社名・電話）をまとめてコピー" size={12} />
        宛名をまとめてコピー
      </span>
    </div>
  );
}

// 申込手続中か（②の結果を登録する表に出す人）
export function isSswApplying(row: SswInsuranceRow): boolean {
  return row.state !== "cancel" && sswColumnOf(row) === "inProgress";
}

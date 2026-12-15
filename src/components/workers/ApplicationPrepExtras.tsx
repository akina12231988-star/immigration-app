"use client";

import { buildWorkerOptions, type WorkerLite } from "@/lib/worker-label";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { Building2, ExternalLink, Printer, Upload } from "lucide-react";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { Combobox } from "@/components/ui/Combobox";
import { createClient } from "@/lib/supabase/client";
import { updateWorker } from "@/lib/supabase/queries/workers";
import { ensurePrepTodo, updateTodo, type TodoRow } from "@/lib/supabase/queries/todos";
import { getPensionRecord } from "@/lib/supabase/queries/pension";
import { pensionOverview, warekiMonthLabel, type PensionOverview } from "@/lib/pension";
import {
  TODO_CHECK_KIND,
  TODO_STAGES,
  isCheckingStatus,
  isWaitingDocsStatus,
  stageOfStatus,
  type TodoStatusOption,
} from "@/lib/todo";
import { PREP_SIGN_STATUSES } from "@/lib/application-prep";
import {
  listJointLinksTo,
  type JointLinkFrom,
  type PrepChecklistRow,
} from "@/lib/supabase/queries/application-prep";
import { listOrganizationFiles } from "@/lib/supabase/queries/organization-files";
import { getOrgFilePreviewUrl } from "@/app/(app)/organizations/actions";
import {
  ORG_FILE_KIND_AGRI_NOTICE,
  ORG_FILE_KIND_LABOR_AGREEMENT,
  ORG_FILE_KIND_YEAR_CALENDAR,
  flexHoursLabel,
  isAgricultureIndustry,
  isImageFile,
  latestOrgFiles,
  needsFlexDocs,
  orgFilesPrintHref,
  type OrgLatestFiles,
} from "@/lib/org-attachments";
import {
  STAFF_COUNT_FIELDS,
  financialSalesText,
  normalizeOrganizationIntake,
  staffCountText,
  staffCountUpdatedNote,
  weeklyHoursText,
  councilSubmissionsLine,
  financialsWithSalesNewestFirst,
} from "@/lib/organization-intake";
import { listWorkerWages } from "@/lib/supabase/queries/wages";
import { sortWages, wageStartedOnLabel } from "@/lib/wage";
import {
  findPlanDatesForTodo,
  listPlanDates,
  updatePlanDates,
  upsertPlanDates,
  planDatesIsForTodo,
  type SavedPlanDates,
} from "@/lib/supabase/queries/plan-dates";
import {
  CONTRACT_YEAR_CHOICES,
  CONTRACT_YEARS_KEY,
  contractPeriodEnd,
  contractYearsOf,
  formatYmdJa,
  isTokuteiKatsudoContent,
  planDateGroupsFor,
  SUPPORT_CONTRACT_YEARS,
} from "@/lib/support-plan-dates";
import { planDatesCardFileName } from "@/lib/plan-dates-card";
import { downloadPlanDatesCard } from "@/lib/plan-dates-card-image";
import { CopyButton } from "@/components/ui/CopyButton";
import { listOrganizations, updateOrganization } from "@/lib/supabase/queries/organizations";
import { WorkerWages } from "@/components/workers/WorkerWages";
import { normalizeOrgEmploymentStarts } from "@/lib/org-employment";
import { WorkerContracts } from "@/components/workers/WorkerContracts";
import { todayStr } from "@/lib/ssw/calc";
import { dbErrorMessage } from "@/lib/errors";
import { uploadOrgFiles } from "@/lib/org-file-upload";
import { ASSEN_NONE_REASONS, ASSEN_OTHER, assenReasonChoice } from "@/lib/prep-detail";
// 循環 import になるが、使うのは描画のときだけなので問題ない（PrepSupportOrgSection も OrgAttachmentPreview をここから使う）
import { PlacementAgencyCard } from "@/components/workers/PrepSupportOrgSection";
import { useCurrentPath } from "@/hooks/useCurrentPath";
import { supportPrintHref } from "@/lib/support-print-link";
import type {
  Organization,
  OrganizationFileRow,
  OrganizationIntake,
  WorkerOrgEmploymentStart,
  WorkerWage,
} from "@/types/db";

// 申請準備 書類チェックリストの追加表示・入力。
//  - 申請準備TODOのステータス（本人の名前の下に常時表示・編集可）
//  - 現在の住所（未登録なら入力して保存）
//  - 所属機関の情報（住所・電話・代表者・協力確認書・売上高）
//  - 単独/連名申請の選択と連名相手の紐づけ
//  - 本人から署名をもらったかのステータス
//  - 賃金（採用時いくらか）の表示とリンク
//  - あっせんの有無（TODOと共有）と求人への採用の流れ

const INPUT =
  "min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";
const TEXTAREA =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm leading-relaxed focus:border-brand focus:outline-none";

// ---- 申請準備TODOのステータス（名前の下に常時表示） ----

// ステータスの選択（TODO一覧と同じ選択肢。経過が「〜チェック中」のときは確認ステータスも出す）
function TodoStatusSelects({
  todo,
  kindOptions,
  checkOptions,
  canEdit,
  onSave,
  waitingSuggestion = "",
}: {
  todo: TodoRow;
  kindOptions: TodoStatusOption[];
  checkOptions: TodoStatusOption[];
  canEdit: boolean;
  onSave: (patch: Partial<Pick<TodoRow, "status" | "check_status" | "waiting_note">>) => void;
  waitingSuggestion?: string; // 不足の書類から作った「待っている書類」の文（ボタン1つで入れられる）
}) {
  // 「必要な書類まち」のときに何の書類を待っているか（保存されている値と違うときだけ保存）
  const [waitingNote, setWaitingNote] = useState(todo.waiting_note ?? "");
  const [prevWaiting, setPrevWaiting] = useState(todo.waiting_note ?? "");
  if ((todo.waiting_note ?? "") !== prevWaiting) {
    setPrevWaiting(todo.waiting_note ?? "");
    setWaitingNote(todo.waiting_note ?? "");
  }
  return (
    <>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <select
          value={todo.status}
          disabled={!canEdit}
          onChange={(e) => onSave({ status: e.target.value })}
          className={`${INPUT} min-w-0 flex-1`}
          aria-label={`TODO ${todo.todo_no} のステータス`}
        >
          {/* 選択肢から消された（または自由入力の）値もそのまま残す */}
          {todo.status && !kindOptions.some((o) => o.name === todo.status) && (
            <option value={todo.status}>{todo.status}</option>
          )}
          {!todo.status && <option value="">未選択</option>}
          {TODO_STAGES.map((s) => {
            const group = kindOptions.filter((o) => o.stage === s);
            return group.length > 0 ? (
              <optgroup key={s} label={s}>
                {group.map((o) => (
                  <option key={o.id} value={o.name}>
                    {o.name}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      </div>
      {/* 「必要な書類まち」のときは、何の書類を待っているかを記入できる（TODO一覧・A4印刷のメモにも出る） */}
      {isWaitingDocsStatus(todo.status) && (
        <label className="mt-1.5 block">
          <span className="text-[11px] font-bold text-status-notice-fg">
            何の書類を待っていますか？（TODO一覧と A4 印刷のメモに出ます）
          </span>
          <input
            value={waitingNote}
            onChange={(e) => setWaitingNote(e.target.value)}
            onBlur={() => {
              if (waitingNote.trim() !== (todo.waiting_note ?? "")) onSave({ waiting_note: waitingNote.trim() });
            }}
            disabled={!canEdit}
            placeholder="例: 課税証明書（本人が市役所で取得中）・雇用契約書の会社印"
            className={`${INPUT} mt-0.5 w-full`}
          />
          {canEdit && waitingSuggestion && waitingSuggestion !== waitingNote.trim() && (
            <button
              type="button"
              onClick={() => {
                setWaitingNote(waitingSuggestion);
                onSave({ waiting_note: waitingSuggestion });
              }}
              className="mt-1 rounded-lg border border-brand bg-surface px-2 py-1 text-[11px] font-bold text-brand"
            >
              不足の書類を入れる
            </button>
          )}
        </label>
      )}
      {/* 経過が「〜チェック中」のときは確認ステータスも出す */}
      {isCheckingStatus(todo.status) && (
        <div className="mt-1.5 flex items-center gap-2">
          <span className="shrink-0 text-[11px] font-bold text-muted">チェック</span>
          <select
            value={todo.check_status ?? ""}
            disabled={!canEdit}
            onChange={(e) => onSave({ check_status: e.target.value })}
            className={`${INPUT} min-w-0 flex-1`}
          >
            <option value="">未選択</option>
            {todo.check_status &&
              !checkOptions.some((o) => o.name === todo.check_status) && (
                <option value={todo.check_status}>{todo.check_status}</option>
              )}
            {TODO_STAGES.map((s) => {
              const group = checkOptions.filter((o) => o.stage === s);
              return group.length > 0 ? (
                <optgroup key={s} label={s}>
                  {group.map((o) => (
                    <option key={o.id} value={o.name}>
                      {o.name}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
        </div>
      )}
    </>
  );
}

function StageBadge({ stage }: { stage: string }) {
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
        stage === "完了"
          ? "bg-status-approved-bg text-status-approved-fg"
          : stage === "進行中"
            ? "bg-status-applied-bg text-status-applied-fg"
            : "bg-background text-muted ring-1 ring-border"
      }`}
    >
      {stage}
    </span>
  );
}

export function PrepTodoStatusField({
  todo,
  otherTodos = [],
  listTodoNo = "",
  options,
  canEdit,
  onError,
  onChanged,
  onUseTodoNo,
  onRenameTodo,
  onCreate,
  beforeStatusChange,
  waitingSuggestion = "",
  compact = false,
}: {
  todo: TodoRow | null; // 表示中のTODO番号に対応する申請準備のTODO（無ければ null）
  otherTodos?: TodoRow[]; // この外国人のほかの申請準備TODO（番号が食い違っているときの候補）
  listTodoNo?: string; // 表示中の準備リストのTODO番号
  options: TodoStatusOption[]; // すべての選択肢（申請準備＋チェック）
  canEdit: boolean;
  onError: (m: string) => void;
  onChanged: () => void;
  onUseTodoNo?: (no: string) => void; // 準備リストの番号をそのTODOの番号にそろえる（TODO側の番号に統一）
  onRenameTodo?: (todo: TodoRow) => Promise<void>; // そのTODOの番号を準備リストの番号に変える（リスト側の番号に統一）
  onCreate?: () => Promise<void>; // この番号の申請準備TODOを作る
  // ステータスを変える前に呼ぶ（false を返すと変えない）。「入管へ申請！！」の前の確認に使う
  beforeStatusChange?: (next: string) => Promise<boolean>;
  waitingSuggestion?: string; // 「何の書類を待っていますか？」に入れる候補（不足の書類から）
  compact?: boolean; // 左の目次の下に置くとき（見出しを短くする）
}) {
  const kindOptions = options.filter((o) => o.kind === "申請準備");
  const checkOptions = options.filter((o) => o.kind === TODO_CHECK_KIND);
  const [creating, setCreating] = useState(false);
  const [unifying, setUnifying] = useState<string | null>(null);

  const saveFor = (t: TodoRow) => (patch: Partial<Pick<TodoRow, "status" | "check_status" | "waiting_note">>) => {
    void (async () => {
      // ステータスを変えるときは、先に確認（入管へ申請！！の前の不足書類など）
      if (patch.status !== undefined && patch.status !== t.status && beforeStatusChange) {
        const ok = await beforeStatusChange(patch.status);
        if (!ok) return;
      }
      await updateTodo(createClient(), t.id, patch);
      onChanged();
    })().catch((err) => onError(dbErrorMessage(err, "0102_todos.sql", "ステータスの保存に失敗しました")));
  };

  if (!todo) {
    // 番号が食い違っているとき: この外国人のほかの申請準備TODO（進行中を先に）のステータスをここで変えられるようにし、
    // 準備リストの番号をそろえるボタンも出す
    const others = [...otherTodos].sort((a, b) => {
      const sa = stageOfStatus(a.status, kindOptions) === "完了" ? 1 : 0;
      const sb = stageOfStatus(b.status, kindOptions) === "完了" ? 1 : 0;
      return sa - sb;
    });
    const create = async () => {
      if (!onCreate || creating) return;
      setCreating(true);
      try {
        await onCreate();
      } catch (err) {
        onError(dbErrorMessage(err, "0102_todos.sql", "申請準備TODOの作成に失敗しました"));
      } finally {
        setCreating(false);
      }
    };
    const renameTodo = async (t: TodoRow) => {
      if (!onRenameTodo || unifying) return;
      setUnifying(t.id);
      try {
        await onRenameTodo(t);
      } catch (err) {
        onError(dbErrorMessage(err, "0102_todos.sql", "TODO番号の変更に失敗しました"));
      } finally {
        setUnifying(null);
      }
    };
    return (
      <div className="mb-3 rounded-xl border border-seal/40 bg-seal/5 px-3 py-2.5 text-[11px]">
        <p className="font-bold text-seal">
          この準備リストの番号{listTodoNo ? `（${listTodoNo}）` : ""}に対応する申請準備のTODOがTODO一覧にありません。
        </p>
        {others.length > 0 ? (
          <div className="mt-1.5 space-y-2">
            <p className="text-muted">
              この外国人の申請準備TODOは次の番号で登録されています。番号が食い違っているので、どちらの番号に統一するか選んでください
              （統一すると、ステータス・あっせんなどが常にこの画面とTODO一覧で同じものを指します）。
              ステータス（印鑑済みなど）は統一前でもここで変えられます。
            </p>
            {others.map((t) => (
              <div key={t.id} className="rounded-lg border border-border bg-surface px-2.5 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">TODO-{t.todo_no.replace(/^TODO-?/i, "")}</span>
                  <StageBadge stage={stageOfStatus(t.status, kindOptions)} />
                  {t.title && <span className="text-muted">{t.title}</span>}
                </div>
                {canEdit && listTodoNo && listTodoNo !== t.todo_no && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-muted">統一する番号：</span>
                    {onUseTodoNo && (
                      <button
                        type="button"
                        disabled={unifying != null}
                        onClick={() => onUseTodoNo(t.todo_no)}
                        className="rounded-lg border border-brand bg-surface px-2 py-1 text-[10px] font-bold text-brand disabled:opacity-50"
                      >
                        {t.todo_no} に統一（準備リストの番号を変える）
                      </button>
                    )}
                    {onRenameTodo && (
                      <button
                        type="button"
                        disabled={unifying != null}
                        onClick={() => void renameTodo(t)}
                        className="rounded-lg border border-brand bg-surface px-2 py-1 text-[10px] font-bold text-brand disabled:opacity-50"
                      >
                        {unifying === t.id ? "変更中…" : `${listTodoNo} に統一（TODO一覧の番号を変える）`}
                      </button>
                    )}
                  </div>
                )}
                <TodoStatusSelects
                  todo={t}
                  kindOptions={kindOptions}
                  checkOptions={checkOptions}
                  canEdit={canEdit}
                  onSave={saveFor(t)}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-muted">この外国人の申請準備TODOはまだありません。</p>
        )}
        {canEdit && onCreate && listTodoNo && (
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating}
            className="mt-2 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
          >
            {creating ? "作成中…" : `${listTodoNo} の申請準備TODOをTODO一覧に作る`}
          </button>
        )}
      </div>
    );
  }

  const stage = stageOfStatus(todo.status, kindOptions);
  return (
    <div className={compact ? "" : "mb-3 rounded-xl border border-brand/40 bg-brand/5 px-3 py-2.5"}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-muted">
          {compact
            ? `TODO No.${todo.todo_no}（TODO一覧と同じ）`
            : `申請準備TODO（No.${todo.todo_no}）のステータス（進捗。印鑑済み・署名済みなど。TODO一覧と同じ）`}
        </span>
        <StageBadge stage={stage} />
      </div>
      <TodoStatusSelects
        todo={todo}
        kindOptions={kindOptions}
        checkOptions={checkOptions}
        canEdit={canEdit}
        onSave={saveFor(todo)}
        waitingSuggestion={waitingSuggestion}
      />
    </div>
  );
}

// ---- 年金記録の確認結果（年金記録ページで控えた記号の判定を、申請準備の書類カードに出す） ----

export function PrepPensionSummary({ workerId }: { workerId: string }) {
  const [overview, setOverview] = useState<PensionOverview | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPensionRecord(createClient(), workerId)
      .then((r) => {
        if (!cancelled) setOverview(pensionOverview(r));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  if (failed || !overview) return null;
  if (!overview.entered) {
    return (
      <p className="ml-[18px] mt-1 text-[11px] text-muted">
        年金記録の記号はまだ控えていません。上のリンクから記録票の記号を入れると、ここに確認結果（未納の有無）が出ます。
      </p>
    );
  }
  const tone =
    overview.judgment === "pay"
      ? "bg-seal/10 text-seal"
      : overview.judgment === "ok"
        ? "bg-status-approved-bg text-status-approved-fg"
        : "bg-status-notice-bg text-status-notice-fg";
  return (
    <div className={`ml-[18px] mt-1.5 rounded-lg px-2 py-1.5 text-[11px] leading-relaxed ${tone}`}>
      <p className="font-bold">
        {overview.judgment === "ok" ? "✓ " : "⚠ "}
        年金記録の確認結果: {overview.alert}
      </p>
      {overview.total > 0 && (
        <p>
          確認する期間: {overview.periodLabel}
          {overview.applyMonth && `（申請月 ${warekiMonthLabel(overview.applyMonth)}）`}・入力済み {overview.filled} / {overview.total} か月
          {overview.filled < overview.total && "（未入力の月があります）"}
        </p>
      )}
      {overview.payMonths.length > 0 && (
        <p>
          未納の月（{overview.payMonths.length}か月）: {overview.payMonths.map((m) => warekiMonthLabel(m)).join("・")}
        </p>
      )}
    </div>
  );
}

// ---- 現在の住所（未登録なら入力して保存できる） ----

// 申請準備のメモ（いま何を依頼していて、何を待っているか）。
// TODO番号ごとの準備リストに保存され、A4印刷（申請準備の詳細）のメモ欄にも印字される
export function PrepMemoField({
  memo,
  canEdit,
  onSave,
}: {
  memo: string; // 保存済みの値
  canEdit: boolean;
  onSave: (memo: string) => Promise<void>;
}) {
  const [value, setValue] = useState(memo);
  const [prev, setPrev] = useState(memo);
  if (memo !== prev) {
    setPrev(memo);
    setValue(memo);
  }
  const [saving, setSaving] = useState(false);
  const changed = value.trim() !== memo.trim();

  const save = async () => {
    setSaving(true);
    try {
      await onSave(value.trim());
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-3 rounded-xl border border-status-notice-fg/30 bg-status-notice-bg/40 px-3 py-2.5">
      <p className="mb-1 text-[11px] font-bold text-muted">
        メモ（いま何を依頼していて、何を待っているか）
        <span className="ml-1 font-normal">A4印刷のメモ欄にもそのまま印字されます</span>
      </p>
      {canEdit ? (
        <div className="flex items-start gap-2">
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={value.split("\n").length > 2 ? Math.min(value.split("\n").length, 6) : 2}
            placeholder="例: 9/15 会社へ雇用契約書の押印を依頼中（返送待ち）。課税証明書は郵送請求中"
            className={`${TEXTAREA} min-w-0 flex-1`}
          />
          {changed && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {saving ? "保存中…" : "保存"}
            </button>
          )}
        </div>
      ) : (
        <p className="whitespace-pre-wrap text-xs">{memo || "（メモなし）"}</p>
      )}
    </div>
  );
}

export function PrepAddressField({
  workerId,
  address,
  canEdit,
  onSaved,
}: {
  workerId: string;
  address: string; // 現在の登録値
  canEdit: boolean;
  onSaved: (address: string) => void;
}) {
  const [value, setValue] = useState(address);
  const [prev, setPrev] = useState(address);
  if (address !== prev) {
    setPrev(address);
    setValue(address);
  }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = value.trim() !== address;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await updateWorker(createClient(), workerId, { address: value.trim() });
      onSaved(value.trim());
    } catch {
      setError("住所の保存に失敗しました。通信状況を確認してもう一度お試しください。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mb-3 rounded-xl border border-border bg-background px-3 py-2.5">
      <p className="mb-1 text-[11px] font-bold text-muted">現在の住所</p>
      {error && <p className="mb-1 rounded-lg bg-seal/10 px-2 py-1 text-[11px] text-seal">{error}</p>}
      {canEdit ? (
        <div className="flex items-center gap-2">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="未登録（入力して保存できます）"
            className={`${INPUT} min-w-0 flex-1`}
          />
          {changed && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {saving ? "保存中…" : "保存"}
            </button>
          )}
        </div>
      ) : (
        <p className="text-xs">{address || "未登録"}</p>
      )}
    </div>
  );
}

// ---- 所属機関の情報（申請種別の下に表示） ----

export function PrepOrgInfo({
  orgId,
  canEdit = false,
  workerId,
  currentOrganizationId = null,
  onOrgChanged,
}: {
  orgId: string | null;
  canEdit?: boolean;
  workerId?: string; // 渡すと、この画面で申請準備の所属機関（転職先）を選び直せる
  currentOrganizationId?: string | null; // 現在の所属機関（これを選ぶと「転職先の指定なし」に戻す）
  onOrgChanged?: (orgId: string | null) => void; // 保存後に呼ぶ（application_prep_organization_id の新しい値）
}) {
  // 支援体制の印刷ページの「←」で、この申請準備の画面へ戻れるようにする
  const currentPath = useCurrentPath();
  const [error, setError] = useState<string | null>(null);
  // 所属機関の選び直し用の一覧（workerId を渡された画面だけ読む）
  const [orgChoices, setOrgChoices] = useState<{ id: string; name: string }[]>([]);
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    if (!workerId) return;
    let cancelled = false;
    listOrganizations(createClient())
      .then((rows) => {
        if (!cancelled) setOrgChoices(rows.map((o) => ({ id: o.id, name: o.name })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  // 申請準備の所属機関を変える。現在の所属機関を選んだときは「転職先の指定なし」（null）で保存し、
  // 以後は現在の所属機関に自動で追従する
  const switchOrg = async (nextId: string) => {
    if (!workerId) return;
    setSwitching(true);
    setError(null);
    try {
      const value = nextId && nextId !== currentOrganizationId ? nextId : null;
      await updateWorker(createClient(), workerId, { application_prep_organization_id: value });
      onOrgChanged?.(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "所属機関の変更に失敗しました");
    } finally {
      setSwitching(false);
    }
  };

  // 所属機関の選択欄（見出しの下に出す。未設定のときも出す）
  const orgSelector =
    workerId && canEdit ? (
      <label className="flex flex-wrap items-center gap-1.5 rounded-lg border border-brand/40 bg-brand/5 px-2 py-1.5">
        <span className="font-bold text-brand">申請準備の所属機関</span>
        <select
          value={orgId ?? ""}
          disabled={switching}
          onChange={(e) => void switchOrg(e.target.value)}
          className={`${INPUT} min-w-[12rem] flex-1`}
          aria-label="申請準備の所属機関"
        >
          <option value="">未設定</option>
          {orgChoices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
              {o.id === currentOrganizationId ? "（現在の所属機関）" : ""}
            </option>
          ))}
        </select>
        <span className="text-muted">
          {switching
            ? "変更中…"
            : orgId && orgId !== currentOrganizationId
              ? "転職先として指定しています（現在の所属機関を選ぶと指定を外します）"
              : "転職の場合は転職先を選んでください（賃金・契約書・申請書の情報もこの機関になります）"}
        </span>
      </label>
    ) : null;

  // どの機関のデータかも一緒に持ち、機関が切り替わった直後に前の機関の情報を出さないようにする
  const [loadedData, setLoadedData] = useState<{
    orgId: string;
    org: Organization | null;
    files: OrganizationFileRow[];
  } | null>(null);
  // 未登録の欄をこの場で保存したあとに読み直すためのキー
  const [reloadKey, setReloadKey] = useState(0);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  // 未登録の添付をこの場で入れるときの保存先の種類（農業特定技能加入通知書）
  const uploadKindRef = useRef<string>("");
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!orgId) return;
    let cancelled = false;
    const supabase = createClient();
    void Promise.all([
      supabase
        .from("organizations")
        .select("*")
        .eq("id", orgId)
        .maybeSingle()
        .then(({ data }) => (data as Organization | null) ?? null),
      listOrganizationFiles(supabase, orgId).catch(() => [] as OrganizationFileRow[]),
    ]).then(([org, files]) => {
      if (!cancelled) setLoadedData({ orgId, org, files });
    });
    return () => {
      cancelled = true;
    };
  }, [orgId, reloadKey]);

  const org = loadedData?.orgId === orgId ? loadedData.org : null;
  const files = loadedData?.orgId === orgId ? loadedData.files : [];
  const intake = useMemo(() => normalizeOrganizationIntake(org?.intake), [org]);

  if (!orgId) {
    return (
      <div className="space-y-1.5 rounded-lg bg-surface/60 px-2.5 py-2 text-[11px] text-muted">
        {orgSelector}
        {error && <p className="rounded-lg bg-seal/10 px-2 py-1 text-seal">{error}</p>}
        <p>所属機関が未設定です。{orgSelector ? "上で所属機関（転職の場合は転職先）を選んでください。" : "上の「申請準備の対応状況」または申請一覧で所属機関（転職の場合は転職先）を選んでください。"}</p>
      </div>
    );
  }
  if (!org) return null;

  // 直近の売上高（決算情報のうち売上が入っている行。例: 「令和7年分 13,903,547円」）
  const sales = financialsWithSalesNewestFirst(intake.financials, intake.fiscal_kind).slice(0, 2);
  // 農業の会社は農業特定技能加入通知書、1年単位の変形労働時間制の会社は年間カレンダー・労使協定書を
  // 最新版（いちばん新しいアップロード日の分）だけ表示する
  const isAgri = isAgricultureIndustry(org.industry);
  const flexDocs = needsFlexDocs(intake.flex_hours_kind);
  const agriNotice = isAgri ? latestOrgFiles(files, ORG_FILE_KIND_AGRI_NOTICE) : null;
  const yearCalendar = flexDocs ? latestOrgFiles(files, ORG_FILE_KIND_YEAR_CALENDAR) : null;
  const laborAgreement = flexDocs ? latestOrgFiles(files, ORG_FILE_KIND_LABOR_AGREEMENT) : null;

  const preview = async (id: string) => {
    const res = await getOrgFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  };

  const councilLine = councilSubmissionsLine;

  // 未登録の添付（農業特定技能加入通知書）をこの場で入れる。所属機関の添付に保存される
  const startUpload = (kind: string) => {
    uploadKindRef.current = kind;
    uploadInputRef.current?.click();
  };
  const handleUpload = async (list: FileList | null, kind = uploadKindRef.current) => {
    if (!list || list.length === 0 || !kind) return;
    setUploading(true);
    setError(null);
    try {
      await uploadOrgFiles(org.id, kind, list);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setUploading(false);
    }
  };
  // 協力確認書: 提出先だけ入っていて提出日が無いときは、提出日だけをこの場で入れる
  const councilDateMissing = (key: "council_office_submissions" | "council_residence_submissions") => {
    const first = intake[key][0];
    return !!first && !!first.to.trim() && !first.on;
  };

  // 未登録の欄をこの場で保存する（所属機関の基本情報 / 申込書の内容）。保存後は読み直す
  const saveOrg = async (patch: { address?: string; contact?: string }) => {
    await updateOrganization(createClient(), org.id, patch);
    setReloadKey((k) => k + 1);
  };
  const saveIntake = async (patch: Partial<OrganizationIntake>) => {
    await updateOrganization(createClient(), org.id, { intake: { ...intake, ...patch } });
    setReloadKey((k) => k + 1);
  };
  // 協力確認書の1行目（提出先・提出日）を保存する
  const saveCouncil = (key: "council_office_submissions" | "council_residence_submissions") =>
    async (values: string[]) => {
      const rows = intake[key].map((r) => ({ ...r }));
      if (rows.length === 0) rows.push({ to: "", on: "", method: "" });
      rows[0] = { ...rows[0], to: values[0] ?? "", on: values[1] ?? "" };
      await saveIntake({ [key]: rows });
    };
  // 直近の売上高（決算情報の1行目）を保存する。個人事業主は令和何年分、法人は何期分
  const saveSales = async (values: string[]) => {
    const rows = intake.financials.map((r) => ({ ...r }));
    if (rows.length === 0) rows.push({ year: "", term: "", period_from: "", period_to: "", sales: "", ordinary: "", net: "", assets: "" });
    rows[0] = intake.fiscal_kind === "法人"
      ? { ...rows[0], term: values[0] ?? "", sales: values[1] ?? "" }
      : { ...rows[0], year: values[0] ?? "", sales: values[1] ?? "" };
    await saveIntake({ financials: rows });
  };
  const fill = canEdit;

  return (
    <div className="space-y-1.5 rounded-lg bg-surface/60 p-2.5 text-[11px] leading-relaxed">
      <p className="flex flex-wrap items-center gap-1.5 font-bold">
        <Building2 size={13} className="text-brand" />
        {org.name}
        <Link
          href={`/organizations/${org.id}`}
          className="font-bold text-brand hover:underline"
        >
          所属機関を開く →
        </Link>
        {/* この機関の支援責任者・支援担当者を「支援業務を行う体制についての説明」としてA4で印刷する */}
        <a
          href={supportPrintHref(org.id, currentPath || null)}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-brand-foreground"
        >
          <Printer size={11} />
          支援体制を印刷（A4）
        </a>
      </p>
      {orgSelector}
      {error && <p className="rounded-lg bg-seal/10 px-2 py-1 text-seal">{error}</p>}
      {fill && (
        <p className="text-muted">
          「未登録」の欄は、この場で入力して保存できます（所属機関の登録内容に保存されます）。登録済みの内容を直すときは「所属機関を開く」から編集してください。
        </p>
      )}
      <OrgInfoLine label="住所" value={org.address} canFill={fill} inputs={[{ placeholder: "住所" }]} onSave={(v) => saveOrg({ address: v[0] })} />
      <OrgInfoLine label="電話番号" value={org.contact} canFill={fill} inputs={[{ placeholder: "電話番号" }]} onSave={(v) => saveOrg({ contact: v[0] })} />
      <OrgInfoLine
        label="代表者"
        value={intake.rep_name ? `${intake.rep_name}${intake.rep_kana ? `（${intake.rep_kana}）` : ""}` : ""}
        canFill={fill}
        inputs={[{ placeholder: "代表者の氏名" }, { placeholder: "フリガナ" }]}
        onSave={(v) => saveIntake({ rep_name: v[0], rep_kana: v[1] })}
      />
      {/* 常勤職員数（申請書の所属機関の欄に書く。年1回更新なので最終更新日も出す） */}
      <OrgInfoLine
        label="常勤職員数"
        value={staffCountText(intake)}
        note={
          staffCountText(intake)
            ? staffCountUpdatedNote(intake.staff_updated_on, todayStr())
            : "日本人・技能実習生・特定技能1号・特定技能2号・特定活動の人数"
        }
        canFill={fill}
        inputs={STAFF_COUNT_FIELDS.map((f) => ({ placeholder: f.label, width: "w-24" }))}
        onSave={(v) =>
          saveIntake({
            ...Object.fromEntries(STAFF_COUNT_FIELDS.map((f, i) => [f.key, (v[i] ?? "").trim()])),
            staff_updated_on: todayStr(),
          })
        }
      />
      <OrgInfoLine
        label="所定労働時間"
        value={
          weeklyHoursText(intake).value || intake.posting_monthly_hours
            ? `週平均 ${weeklyHoursText(intake).value || "未登録"}時間${weeklyHoursText(intake).auto ? "（年間 ÷ 52 で自動計算）" : ""} ／ 月平均 ${intake.posting_monthly_hours || "未登録"}時間`
            : ""
        }
        note="申請書の所定労働時間に使います。所属機関の求人の欄で直せます"
        canFill={fill}
        inputs={[{ placeholder: "週平均（時間）", width: "w-28" }, { placeholder: "月平均（例: 173時間20分）", width: "w-40" }]}
        onSave={(v) => saveIntake({ posting_weekly_hours: v[0], posting_monthly_hours: v[1] })}
      />
      <OrgInfoLine
        label="変形労働時間制"
        value={intake.flex_hours_kind ? flexHoursLabel(intake.flex_hours_kind) : ""}
        note={flexDocs ? `年間カレンダー・労使協定書が必要です${intake.flex_docs_start ? `。書類の有効期間の開始日: ${intake.flex_docs_start}` : ""}` : undefined}
        canFill={fill}
        inputs={[{ options: ["なし", "1ヶ月単位", "1年単位"] }]}
        onSave={(v) => saveIntake({ flex_hours_kind: v[0] })}
      />
      {flexDocs && (
        <OrgInfoLine
          label="書類の有効期間の開始日"
          value={intake.flex_docs_start}
          canFill={fill}
          inputs={[{ type: "date" }]}
          onSave={(v) => saveIntake({ flex_docs_start: v[0] })}
        />
      )}
      {flexDocs && (
        <>
          <OrgAttachmentPreview
            label="年間カレンダー（最新版）"
            latest={yearCalendar}
            onPreview={preview}
            printHref={orgFilesPrintHref(org.id, [ORG_FILE_KIND_YEAR_CALENDAR, ORG_FILE_KIND_LABOR_AGREEMENT])}
            printLabel="年間カレンダー・労使協定書を印刷（A4縦）"
          />
          <OrgAttachmentPreview
            label="労使協定書（最新版）"
            latest={laborAgreement}
            onPreview={preview}
          />
        </>
      )}
      {/* 画像・PDF をこの枠にドラッグ＆ドロップしても添付できる（所属機関の添付に保存される） */}
      {isAgri && (
        <FileDropArea
          disabled={!fill || uploading}
          onFiles={(files) => void handleUpload(files, ORG_FILE_KIND_AGRI_NOTICE)}
          title="農業特定技能加入通知書の画像・PDFをここにドロップしても添付できます"
          className="rounded-lg"
        >
          <OrgAttachmentPreview
            label={ORG_FILE_KIND_AGRI_NOTICE}
            latest={agriNotice}
            onPreview={preview}
            printHref={orgFilesPrintHref(org.id, [ORG_FILE_KIND_AGRI_NOTICE])}
            printLabel="印刷（A4縦）"
            onUpload={fill && !uploading ? () => startUpload(ORG_FILE_KIND_AGRI_NOTICE) : undefined}
          />
          {fill && (
            <p className="mt-0.5 text-[10px] text-muted">
              {uploading ? "アップロード中…" : "画像・PDFをこの枠にドラッグ＆ドロップしても添付できます"}
            </p>
          )}
        </FileDropArea>
      )}
      {councilDateMissing("council_office_submissions") ? (
        <OrgInfoLine
          label={`協力確認書（事業所の所在地） 提出先: ${intake.council_office_submissions[0].to} ／ 提出日`}
          value=""
          canFill={fill}
          inputs={[{ type: "date" }]}
          onSave={(v) => saveCouncil("council_office_submissions")([intake.council_office_submissions[0].to, v[0] ?? ""])}
        />
      ) : (
      <OrgInfoLine
        label="協力確認書（事業所の所在地）"
        value={councilLine(intake.council_office_submissions)}
        canFill={fill}
        inputs={[{ placeholder: "提出先（例: 熊本県八代市）" }, { type: "date" }]}
        onSave={saveCouncil("council_office_submissions")}
      />
      )}
      {councilDateMissing("council_residence_submissions") ? (
        <OrgInfoLine
          label={`協力確認書（住居地） 提出先: ${intake.council_residence_submissions[0].to} ／ 提出日`}
          value=""
          canFill={fill}
          inputs={[{ type: "date" }]}
          onSave={(v) => saveCouncil("council_residence_submissions")([intake.council_residence_submissions[0].to, v[0] ?? ""])}
        />
      ) : (
      <OrgInfoLine
        label="協力確認書（住居地）"
        value={councilLine(intake.council_residence_submissions)}
        canFill={fill}
        inputs={[{ placeholder: "提出先" }, { type: "date" }]}
        onSave={saveCouncil("council_residence_submissions")}
      />
      )}
      <OrgInfoLine
        label="協議会メモ"
        value={intake.council_note}
        canFill={fill}
        inputs={[{ placeholder: "例: 上天草市 2026/4/25" }]}
        onSave={(v) => saveIntake({ council_note: v[0] })}
      />
      <OrgInfoLine
        label="直近の売上高"
        value={sales.length > 0 ? sales.map((f) => financialSalesText(f, intake.fiscal_kind)).join("、") : ""}
        note={sales.length === 0 ? "所属機関の決算情報に入力すると表示されます" : undefined}
        canFill={fill}
        inputs={
          intake.fiscal_kind === "法人"
            ? [{ placeholder: "第何期（例: 12）", width: "w-28" }, { placeholder: "売上高（数字だけ）" }]
            : [{ placeholder: "令和何年分（例: 7）", width: "w-32" }, { placeholder: "売上高（数字だけ）" }]
        }
        onSave={saveSales}
      />
      {uploading && <p className="text-muted">アップロード中…</p>}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleUpload(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// 所属機関の情報の1行。登録があればそのまま出し、未登録なら（編集できる人には）この場で入力して保存できる。
// 入力欄は項目ごとに1つ以上（代表者は氏名とフリガナ、協力確認書は提出先と提出日など）
interface OrgInfoInput {
  placeholder?: string;
  type?: "text" | "date";
  options?: string[]; // 選択式にするとき
  width?: string; // 入力欄の幅（Tailwind のクラス）
}
function OrgInfoLine({
  label,
  value,
  note,
  canFill,
  inputs,
  onSave,
}: {
  label: string;
  value: string; // 空なら未登録
  note?: string;
  canFill: boolean;
  inputs: OrgInfoInput[];
  onSave: (values: string[]) => Promise<void>;
}) {
  const [values, setValues] = useState<string[]>(() => inputs.map(() => ""));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = values.some((v) => v.trim());

  if (value || !canFill) {
    return (
      <p>
        {label}: {value || "未登録"}
        {note && <span className="text-muted">（{note}）</span>}
      </p>
    );
  }

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(values.map((v) => v.trim()));
      setValues(inputs.map(() => ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="shrink-0">{label}:</span>
      {inputs.map((inp, i) =>
        inp.options ? (
          <select
            key={i}
            value={values[i]}
            aria-label={label}
            onChange={(e) => setValues((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))}
            className={`${INPUT} ${inp.width ?? ""}`}
          >
            <option value="">選択</option>
            {inp.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <input
            key={i}
            type={inp.type ?? "text"}
            value={values[i]}
            aria-label={inp.placeholder ? `${label} ${inp.placeholder}` : label}
            placeholder={inp.placeholder ?? "未登録（入力して保存）"}
            onChange={(e) => setValues((prev) => prev.map((v, idx) => (idx === i ? e.target.value : v)))}
            className={`${INPUT} ${inp.width ?? "min-w-[10rem] flex-1"}`}
          />
        ),
      )}
      {filled && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存"}
        </button>
      )}
      {note && <span className="text-muted">（{note}）</span>}
      {error && <span className="text-seal">{error}</span>}
    </div>
  );
}

// 所属機関の添付ファイル（農業特定技能加入通知書・年間カレンダー・労使協定書）の最新版を、
// 画像はその場で表示し、PDF は「添付済み」ボタンで別タブに開く（埋め込みはしない）。
// 印刷リンクは別タブで A4縦の印刷ページを開く
export function OrgAttachmentPreview({
  label,
  latest,
  onPreview,
  printHref,
  printLabel,
  onUpload,
}: {
  label: string;
  latest: OrgLatestFiles | null;
  onPreview: (id: string) => Promise<void>;
  printHref?: string;
  printLabel?: string;
  onUpload?: () => void; // 渡すと、未登録のときにこの場で添付できる
}) {
  // 画像の表示用の署名付きURL（ファイルIDごと。PDF は「添付済み」ボタンで別タブに開く）
  const [urls, setUrls] = useState<Record<string, string>>({});
  const imageIds = (latest?.files ?? []).filter(isImageFile).map((f) => f.id);
  const imageKey = imageIds.join(",");

  useEffect(() => {
    if (!imageKey) return;
    let cancelled = false;
    void Promise.all(
      imageKey.split(",").map(async (id) => {
        const res = await getOrgFilePreviewUrl(id);
        return [id, res.ok ? res.url : ""] as const;
      }),
    ).then((pairs) => {
      if (!cancelled) setUrls(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [imageKey]);

  const printLink = printHref && (
    <a
      href={printHref}
      target="_blank"
      rel="noopener"
      className="inline-flex items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-brand-foreground"
    >
      <Printer size={11} />
      {printLabel ?? "印刷（A4縦）"}
    </a>
  );

  if (!latest) {
    if (onUpload) {
      return (
        <p className="flex flex-wrap items-center gap-1.5 rounded-lg border border-seal/40 bg-seal/5 px-2 py-1.5">
          <span>
            {label}: <span className="font-bold text-seal">未登録</span>
          </span>
          <button
            type="button"
            onClick={onUpload}
            className="flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground"
          >
            <Upload size={12} />
            添付する
          </button>
        </p>
      );
    }
    return (
      <p className="flex flex-wrap items-center gap-1.5">
        <span>{label}: 未登録（所属機関の編集画面からアップロードできます）</span>
      </p>
    );
  }
  return (
    <div>
      <p className="flex flex-wrap items-center gap-1.5 font-bold">
        {label}
        <span className="font-normal text-muted">（{latest.uploadedOn} にアップロード）</span>
        {printLink}
      </p>
      <div className="mt-0.5 flex flex-col gap-1">
        {latest.files.map((f) => (
          <div key={f.id} className="flex flex-col gap-0.5">
            <AttachedFileButton
              fileName={f.file_name}
              onOpen={() => void onPreview(f.id)}
              className="self-start"
            />
            {isImageFile(f) && urls[f.id] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={urls[f.id]}
                alt={`${label} ${f.file_name}`}
                className="max-h-64 w-auto max-w-full self-start rounded border border-border bg-white object-contain"
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- 単独申請か連名申請か（連名の場合は相手を名前検索してTODO番号と紐づける） ----

export function JointApplicationField({
  workerId,
  workerName = "",
  row,
  canEdit,
  onChange,
}: {
  workerId: string;
  workerName?: string; // この人の名前（筆頭者の表示に使う）
  row: PrepChecklistRow;
  canEdit: boolean;
  onChange: (
    patch: Partial<
      Pick<PrepChecklistRow, "joint_kind" | "joint_worker_id" | "joint_todo_no" | "joint_lead">
    >,
  ) => void;
}) {
  // 連名相手の候補（自分以外の外国人）。連名を選んだときだけ読み込む
  const [workers, setWorkers] = useState<{ id: string; label: string }[] | null>(null);
  const [todoNo, setTodoNo] = useState(row.joint_todo_no);
  const [prevNo, setPrevNo] = useState(row.joint_todo_no);
  if (row.joint_todo_no !== prevNo) {
    setPrevNo(row.joint_todo_no);
    setTodoNo(row.joint_todo_no);
  }
  // 相手側からのリンク（この人を連名相手に設定している準備リスト）。
  // どちらの申請準備TODOからも連名相手と筆頭者が分かるようにする
  const [linksFrom, setLinksFrom] = useState<JointLinkFrom[]>([]);
  useEffect(() => {
    let cancelled = false;
    listJointLinksTo(createClient(), workerId)
      .then((rows) => {
        if (!cancelled) setLinksFrom(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  useEffect(() => {
    if (row.joint_kind !== "連名" || workers !== null) return;
    let cancelled = false;
    const supabase = createClient();
    // 同姓同名は「氏名（所属機関名）」で区別する（ほかの外国人の選択欄と同じ）
    void Promise.all([
      supabase.from("workers").select("id, name, current_organization_id").order("name"),
      supabase.from("organizations").select("id, name"),
    ]).then(([w, o]) => {
      if (cancelled) return;
      const all = (w.data as WorkerLite[] | null) ?? [];
      const orgs = (o.data as { id: string; name: string }[] | null) ?? [];
      setWorkers(buildWorkerOptions(all, orgs).filter((x) => x.id !== workerId));
    });
    return () => {
      cancelled = true;
    };
  }, [row.joint_kind, workers, workerId]);

  // 相手を選んだら、その人の申請TODO番号を引いて紐づける
  const selectPartner = (id: string) => {
    if (!id) {
      onChange({ joint_worker_id: null, joint_todo_no: "" });
      return;
    }
    void createClient()
      .from("workers")
      .select("residence_renewal_todo")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => {
        const no = (data as { residence_renewal_todo: string | null } | null)?.residence_renewal_todo ?? "";
        onChange({ joint_worker_id: id, joint_todo_no: no });
      });
  };

  const partnerName = row.joint_worker_id
    ? (workers?.find((w) => w.id === row.joint_worker_id)?.label ?? null)
    : null;

  // 単独申請か連名申請かは必須（あっせんの有無と同じく、大きなボタンで選ぶ）
  const kindBtn = (active: boolean) =>
    `min-h-[48px] flex-1 rounded-xl border-2 px-4 text-base font-bold disabled:opacity-60 ${
      active ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-foreground"
    }`;
  const kindMissing = !row.joint_kind;

  return (
    <div
      className={`mt-3 rounded-xl border-2 p-3 ${kindMissing ? "border-seal/50 bg-seal/5" : "border-border bg-surface/60"}`}
    >
      <div className="flex flex-col gap-1.5">
        <p className="flex items-center gap-2 text-sm font-bold">
          この申請は単独申請ですか？連名申請ですか？
          {kindMissing && (
            <span className="rounded-md bg-seal px-2 py-0.5 text-[11px] font-bold text-seal-foreground">必須</span>
          )}
        </p>
        <div className="flex max-w-md gap-2">
          <button
            type="button"
            disabled={!canEdit}
            aria-pressed={row.joint_kind === "単独"}
            onClick={() => onChange({ joint_kind: "単独" })}
            className={kindBtn(row.joint_kind === "単独")}
          >
            単独申請
          </button>
          <button
            type="button"
            disabled={!canEdit}
            aria-pressed={row.joint_kind === "連名"}
            onClick={() => onChange({ joint_kind: "連名" })}
            className={kindBtn(row.joint_kind === "連名")}
          >
            連名申請
          </button>
        </div>
        {kindMissing && <p className="text-xs font-bold text-seal">どちらかを選んでください（必須）。</p>}
        {row.joint_kind === "単独" && (
          <span className="text-xs text-muted">単独申請のため、連名相手の設定はありません。</span>
        )}
      </div>
      {row.joint_kind === "連名" && (
        <div className="mt-3 space-y-2 border-t border-dashed border-border pt-3">
          <p className="text-xs text-muted">
            どの人と連名申請をするか名前で検索して選ぶと、その人のTODO番号と紐づきます。
          </p>
          {canEdit && (
            <Combobox
              options={workers ?? []}
              value={row.joint_worker_id ?? ""}
              onChange={selectPartner}
              placeholder="連名相手を氏名で検索して選択"
            />
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold text-muted">連名相手:</span>
            {row.joint_worker_id ? (
              <Link
                href={`/workers/${row.joint_worker_id}`}
                className="font-bold text-brand hover:underline"
              >
                {partnerName ?? "外国人詳細を開く"}
              </Link>
            ) : (
              <span className="text-muted">未選択</span>
            )}
            <span className="font-bold text-muted">相手のTODO番号:</span>
            <input
              value={todoNo}
              readOnly={!canEdit}
              onChange={(e) => setTodoNo(e.target.value)}
              onBlur={() => {
                if (todoNo.trim() !== row.joint_todo_no) onChange({ joint_todo_no: todoNo.trim() });
              }}
              placeholder="例: TODO-1234"
              className={`${INPUT} w-28 tabular-nums`}
            />
          </div>
          {/* 筆頭者の選択。相手側の申請準備TODOにも自動で表示される */}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-bold text-muted">筆頭者:</span>
            <select
              value={row.joint_lead}
              disabled={!canEdit}
              onChange={(e) => onChange({ joint_lead: e.target.value })}
              className={INPUT}
            >
              <option value="">未選択</option>
              <option value="本人">{workerName || "この人"}（本人）が筆頭者</option>
              <option value="相手">
                {partnerName ? `${partnerName}（連名相手）が筆頭者` : "連名相手が筆頭者"}
              </option>
            </select>
            {row.joint_lead === "本人" && (
              <span className="font-bold text-brand">
                筆頭者は {workerName || "この人"} さんです
              </span>
            )}
            {row.joint_lead === "相手" && partnerName && (
              <span className="font-bold text-brand">筆頭者は {partnerName} さんです</span>
            )}
          </div>
        </div>
      )}
      {/* 相手側からのリンク。相手の準備リストで連名相手に設定されていたらここに出る */}
      {linksFrom.length > 0 && (
        <div className="mt-2 space-y-1 rounded-lg border border-brand/40 bg-brand/5 p-2">
          <p className="text-[11px] font-bold text-brand">連名申請のリンク（相手側の設定）</p>
          {linksFrom.map((l) => (
            <p key={`${l.worker_id}-${l.todo_no}`} className="text-[11px] leading-relaxed">
              <Link
                href={`/workers/${l.worker_id}`}
                className="font-bold text-brand hover:underline"
              >
                {l.worker_name || "（外国人）"}
              </Link>
              <span className="text-muted">
                （{l.todo_no || "番号未設定"}）がこの人と連名申請です。
              </span>
              <span className="font-bold">
                筆頭者:{" "}
                {l.joint_lead === "本人"
                  ? `${l.worker_name || "相手"} さん`
                  : l.joint_lead === "相手"
                    ? `${workerName || "この人"} さん`
                    : "未選択"}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- 本人から署名をもらったかのステータス ----

export function PrepSignStatusField({
  value,
  canEdit,
  onChange,
}: {
  value: string;
  canEdit: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="rounded-xl border border-border bg-background px-3 py-2.5">
      <p className="mb-1 text-[11px] font-bold text-muted">本人から署名をもらったか</p>
      <select
        value={value}
        disabled={!canEdit}
        onChange={(e) => onChange(e.target.value)}
        className={`${INPUT} w-full`}
      >
        <option value="">未選択</option>
        {/* 選択肢から外れた保存済みの値もそのまま残す */}
        {value && !PREP_SIGN_STATUSES.includes(value as (typeof PREP_SIGN_STATUSES)[number]) && (
          <option value={value}>{value}</option>
        )}
        {PREP_SIGN_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </div>
  );
}

// ---- 賃金（いくらで採用となっているか）。外国人詳細の賃金の記録と同じデータを表示 ----

export function PrepWageSummary({ workerId }: { workerId: string }) {
  const [wages, setWages] = useState<WorkerWage[]>([]);
  const [orgNames, setOrgNames] = useState<Map<string, string>>(new Map());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    listWorkerWages(supabase, workerId)
      .then((rows) => {
        if (cancelled) return;
        setWages(rows);
        setLoaded(true);
        const ids = [...new Set(rows.map((r) => r.organization_id).filter(Boolean))] as string[];
        if (ids.length === 0) return;
        void supabase
          .from("organizations")
          .select("id, name")
          .in("id", ids)
          .then(({ data }) => {
            if (cancelled) return;
            setOrgNames(
              new Map(((data as { id: string; name: string }[] | null) ?? []).map((o) => [o.id, o.name])),
            );
          });
      })
      .catch(() => setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  return (
    <div className="rounded-xl border border-border bg-background px-3 py-2.5">
      <p className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-muted">
        賃金（いくらで採用となっているか）
        <Link
          href={`/workers/${workerId}#wages`}
          className="font-bold text-brand hover:underline"
        >
          賃金（1-6号別紙）を開く →
        </Link>
      </p>
      {!loaded ? null : wages.length === 0 ? (
        <p className="text-[11px] text-muted">
          賃金の記録がまだありません。「賃金（1-6号別紙）を開く」から申請時の賃金を登録してください（雇用開始日が未定でも入れられます）。
        </p>
      ) : (
        <div className="space-y-0.5 text-[11px] leading-relaxed">
          {sortWages(wages).map((w, i) => (
            <p key={w.id}>
              <span className="font-bold">
                {w.kind} {w.amount.toLocaleString("ja-JP")}円
              </span>
              （{wageStartedOnLabel(w)}〜{w.reason && `・${w.reason}`}）
              {w.organization_id && orgNames.get(w.organization_id) && (
                <span className="text-muted">　{orgNames.get(w.organization_id)}</span>
              )}
              {i === 0 && (
                <span className="ml-1 rounded-full bg-status-approved-bg px-1.5 py-0.5 text-[10px] font-bold text-status-approved-fg">
                  現在
                </span>
              )}
              {w.detail && Object.keys(w.detail).length > 0 && (
                <span className="ml-1 text-[10px] text-muted">1-6号別紙あり</span>
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- 支援計画書 日付計算の保存済みの日付（表示・この場で編集できる） ----

export function SavedPlanDatesSection({
  workerId,
  todoNo,
  canEdit,
  workerName = "",
  appContent = "",
  renewal = false,
  onSaved,
}: {
  workerId: string;
  todoNo: string;
  canEdit: boolean;
  renewal?: boolean; // 在留期間の更新申請（支援計画書・支援委託契約書の枠を出さない）
  workerName?: string; // 名刺サイズの画像の見出しとファイル名に使う
  appContent?: string; // 申請の内容。特定活動なら 1-5号・1-6号・その他だけを出し、日付計算なしで直接入力できる
  onSaved?: () => void; // 保存したあと（同じページの１－１７号・申請書に貼る情報を読み直したいとき）
}) {
  // 特定活動の申請は支援計画書の日付計算を使わないので、この欄で直接入力して保存する
  const tokuteiKatsudo = isTokuteiKatsudoContent(appContent);
  const groups = planDateGroupsFor(tokuteiKatsudo, renewal);
  const [saved, setSaved] = useState<SavedPlanDates | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listPlanDates(createClient(), workerId)
      .then((rows) => {
        if (cancelled) return;
        const hit = findPlanDatesForTodo(rows, todoNo);
        setSaved(hit);
        setDates(hit?.dates ?? {});
        setDirty(false);
        setLoaded(true);
      })
      .catch(() => setLoaded(true)); // 0107未適用でも他の機能は使える
    return () => {
      cancelled = true;
    };
  }, [workerId, todoNo]);

  // 入力したら自動で保存する（少し待ってから。続けて入れたら最後の内容で1回）。
  // 保存ボタンを押さずにページを移ると消えていたため（2026-11-30）
  const AUTOSAVE_MS = 700;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Record<string, string> | null>(null);
  const savedRef = useRef<SavedPlanDates | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    savedRef.current = saved;
  }, [saved]);

  const persist = async (all: Record<string, string>) => {
    // 空にした項目は消して保存する
    const next = Object.fromEntries(Object.entries(all).filter(([, v]) => v));
    const cur = savedRef.current;
    if (cur && planDatesIsForTodo(cur, todoNo)) {
      await updatePlanDates(createClient(), cur.id, next);
    } else {
      // この申請（外国人×TODO番号）の保存記録がまだ無いとき（特定活動で直接入力したとき・
      // 前の申請の日付を初期値として出しているとき）は、このTODO番号で新しく作る
      await upsertPlanDates(createClient(), {
        worker_id: workerId,
        todo_no: todoNo,
        name: cur?.name || workerName,
        org: cur?.org ?? "",
        is_legal: cur?.is_legal ?? false,
        inputs: cur?.inputs ?? {},
        dates: next,
      });
      const rows = await listPlanDates(createClient(), workerId);
      const hit = rows.find((r) => planDatesIsForTodo(r, todoNo)) ?? null;
      savedRef.current = hit;
      setSaved(hit);
    }
  };

  // 保存を順番に行う（前の保存が終わってから次）
  const save = (all?: Record<string, string>) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const target = all ?? pending.current;
    pending.current = null;
    if (!target) return queue.current;
    setBusy(true);
    setError(null);
    queue.current = queue.current
      .then(() => persist(target))
      .then(() => {
        if (!pending.current) setDirty(false);
        onSaved?.();
      })
      .catch((err) => {
        setError(dbErrorMessage(err, "0107_support_plan_dates.sql", "日付の保存に失敗しました"));
      })
      .finally(() => {
        if (!pending.current) setBusy(false);
      });
    return queue.current;
  };

  const change = (next: Record<string, string>) => {
    setDates(next);
    setDirty(true);
    if (!canEdit) return;
    pending.current = next;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  };

  // まだ保存していない入力があるうちにページを閉じる・移るときは確かめる。
  // 画面の中の移動（このコンポーネントが消えるとき）は、待たずにすぐ保存する
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(
    () => () => {
      if (pending.current) void saveRef.current();
    },
    [],
  );

  // 雇用契約の年数（既定2年）。3年を選ぶと雇用終了日を雇用開始日の3年後の前日にする
  const eeYears = contractYearsOf(dates);
  const chooseContractYears = (years: number) => {
    const next: Record<string, string> = { ...dates, [CONTRACT_YEARS_KEY]: years === 2 ? "" : String(years) };
    if (dates.es) next.eeEnd = contractPeriodEnd(dates.es, years);
    change(next);
  };

  if (!loaded) return null;

  return (
    <div className="rounded-lg bg-background p-2">
      <p className="mb-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-muted">
        📅 支援計画書の日付（入力して保存すると、申請書に貼る情報にも入ります）
        <span className="flex flex-wrap items-center gap-2">
          {/* 名刺サイズ（横 91×55mm / 縦 55×91mm）の白黒画像にして保存。印刷して手元に置ける */}
          {saved &&
            (["landscape", "portrait"] as const).map((o) => (
              <button
                key={o}
                type="button"
                onClick={() =>
                  void downloadPlanDatesCard(
                    dates,
                    workerName || "支援計画書の日付",
                    todoNo,
                    planDatesCardFileName(workerName, todoNo, o),
                    o,
                    tokuteiKatsudo,
                  ).catch((err) => setError(err instanceof Error ? err.message : "画像の作成に失敗しました"))
                }
                className="inline-flex items-center gap-1 rounded-full border border-brand px-2 py-0.5 text-[10px] font-bold text-brand"
              >
                名刺サイズの画像を保存（{o === "landscape" ? "横" : "縦"}）
              </button>
            ))}
          <Link
            href={`/todos/plan-dates?workerId=${workerId}&todo=${encodeURIComponent(todoNo)}`}
            className="font-bold text-brand hover:underline"
          >
            日付計算を開く →
          </Link>
        </span>
      </p>
      {error && <p className="mb-1 rounded-lg bg-seal/10 px-2 py-1 text-[11px] text-seal">{error}</p>}
      {/* 保存がまだ無くても、ここで直接入力して保存できる（日付計算で出した結果もここに入る） */}
      {(
        <div className="space-y-1">
          {!saved && !tokuteiKatsudo && (
            <p className="text-[11px] text-muted">
              保存された日付はまだありません。ここに直接入力すると自動で保存されます（日付計算で算出して「この結果を保存」することもできます）。
            </p>
          )}
          {tokuteiKatsudo && (
            <p className="text-[11px] text-muted">
              特定活動の申請は支援計画書の日付計算を使わないため、ここに直接入力してください（自動で保存されます）。
            </p>
          )}
          {/* 参考様式ごとの枠に分けた一覧表。同じ日付が2つの枠に出ることがある（雇用契約日＝支援委託契約日） */}
          <table className="w-full border-collapse text-[11px]">
            <tbody>
              {groups.map((g) => (
                <Fragment key={g.title}>
                  <tr>
                    <th colSpan={3} className="border-t border-border bg-surface px-2 py-1 text-left text-xs font-bold">
                      {g.title}
                    </th>
                  </tr>
                  {g.rows.map((r) => {
                    // 契約期間は保存した日付から自動で出す。
                    // 雇用契約期間は雇用開始日から2年間（3年も選べる）、支援委託契約の契約期間は支援委託契約日から5年間（終了はその前日）
                    if (r.key === "period" || r.key === "scPeriod") {
                      const start = r.key === "period" ? dates.es : dates.con;
                      const years = r.key === "period" ? eeYears : SUPPORT_CONTRACT_YEARS;
                      const period = start ? `${formatYmdJa(start)} から ${formatYmdJa(contractPeriodEnd(start, years))} まで` : "";
                      const hint = r.key === "period" ? "雇用開始日を入れると自動で出ます" : "支援委託契約日を入れると自動で出ます";
                      return (
                        <tr key={r.key} className="border-t border-border">
                          <th className="w-[45%] px-2 py-1 text-left font-normal">
                            {r.key === "period" ? `雇用契約期間（${eeYears}年間契約）` : r.label}
                            {/* 雇用契約の年数（既定2年）。選ぶと雇用終了日も自動で入る */}
                            {r.key === "period" && (
                              <span className="mt-0.5 flex flex-wrap gap-1">
                                {CONTRACT_YEAR_CHOICES.map((y) => (
                                  <button
                                    key={y}
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => chooseContractYears(y)}
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold disabled:opacity-50 ${
                                      eeYears === y
                                        ? "border-brand bg-brand text-brand-foreground"
                                        : "border-border bg-surface text-brand"
                                    }`}
                                  >
                                    {y}年
                                  </button>
                                ))}
                              </span>
                            )}
                          </th>
                          <td className="px-2 py-1 font-bold">{period || <span className="font-normal text-muted">{hint}</span>}</td>
                          <td className="w-8 px-1 py-1">{period && <CopyButton value={period} label={`${r.label}をコピー`} size={13} />}</td>
                        </tr>
                      );
                    }
                    const value = dates[r.key] ?? "";
                    return (
                      <tr key={`${g.title}-${r.key}`} className="border-t border-border">
                        <th className="w-[45%] px-2 py-1 text-left font-normal">
                          <label htmlFor={`plan-date-${g.title}-${r.key}`}>{r.label}</label>
                        </th>
                        <td className="px-2 py-1">
                          <input
                            id={`plan-date-${g.title}-${r.key}`}
                            type="date"
                            value={value}
                            disabled={!canEdit}
                            onChange={(e) => change({ ...dates, [r.key]: e.target.value })}
                            onBlur={() => {
                              if (pending.current) void save();
                            }}
                            className="min-h-[32px] rounded-lg border border-border bg-surface px-2 text-xs tabular-nums disabled:opacity-60"
                          />
                        </td>
                        {/* 申請書に貼るための日付のコピー（2026年10月1日 の形） */}
                        <td className="w-8 px-1 py-1">
                          {value && <CopyButton value={formatYmdJa(value)} label={`${r.label}（${formatYmdJa(value)}）をコピー`} size={13} />}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
          {/* 入力すると自動で保存する。保存の状態だけ出す */}
          {canEdit && (busy || dirty) && (
            <p className="mt-1 text-[11px] font-bold text-muted">{busy ? "保存中…" : "まもなく保存します…"}</p>
          )}
        </div>
      )}
    </div>
  );
}

// ---- 賃金（1-6号別紙）と雇用契約書・雇用条件書を申請準備の中で直接入力する ----
// 申請の時点で「この内容になっている」という記録を申請準備の中に残すための埋め込み。
// 必要な所属機関などのデータはこの場で取得する

export function PrepEmploymentSection({
  workerId,
  canEdit,
  showWages,
  showContracts = true,
}: {
  workerId: string;
  canEdit: boolean;
  showWages: boolean; // 外国人詳細では賃金の記録が別カードにあるため、モーダル表示のときだけ出す
  showContracts?: boolean; // 雇用契約書・雇用条件書も出すか（所属機関からの返答の下では賃金だけを出す）
}) {
  const [orgs, setOrgs] = useState<Organization[] | null>(null);
  const [info, setInfo] = useState<{
    current_organization_id: string | null;
    application_prep_organization_id: string | null;
    employment_start_on: string | null;
    status: string; // 申請準備中 / 在籍中 など（在籍中なら申請時の賃金が採用時の賃金になる）
    messenger_link: string;
    org_employment_starts: WorkerOrgEmploymentStart[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    listOrganizations(supabase)
      .then((rows) => {
        if (!cancelled) setOrgs(rows);
      })
      .catch(() => undefined);
    void supabase
      .from("workers")
      .select(
        "current_organization_id, application_prep_organization_id, employment_start_on, status, messenger_link, org_employment_starts",
      )
      .eq("id", workerId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const w = data as {
          current_organization_id: string | null;
          application_prep_organization_id: string | null;
          employment_start_on: string | null;
          status: string | null;
          messenger_link: string | null;
          org_employment_starts: WorkerOrgEmploymentStart[] | null;
        } | null;
        if (w) {
          setInfo({
            current_organization_id: w.current_organization_id,
            application_prep_organization_id: w.application_prep_organization_id,
            employment_start_on: w.employment_start_on,
            status: w.status ?? "",
            messenger_link: w.messenger_link ?? "",
            org_employment_starts: w.org_employment_starts ?? [],
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  if (!orgs || !info) return null;

  // 賃金・雇用契約書の会社は、申請準備の所属機関（転職先）を自動で使う。
  // 未設定なら現在の所属機関
  const prepOrgId = info.application_prep_organization_id ?? info.current_organization_id;
  // 転職先を指定しているときは、外国人の雇用開始日（今の会社のもの）は転職先には当てはまらない。
  // 所属機関別の雇用開始日に転職先の日があればそれを使い、無ければ未定（「雇用開始日から」で入れられる）
  const prepIsNewOrg = !!prepOrgId && prepOrgId !== info.current_organization_id;
  const prepOrgStart = prepIsNewOrg
    ? (normalizeOrgEmploymentStarts(info.org_employment_starts).find((e) => e.organization_id === prepOrgId)?.start_on ?? null)
    : info.employment_start_on;

  return (
    <>
      {showWages && (
        <WorkerWages
          workerId={workerId}
          currentOrganizationId={prepOrgId}
          employmentStartOn={prepOrgStart}
          employmentStarted={!prepIsNewOrg && info.status === "在籍中"}
          organizations={orgs}
          today={todayStr()}
          canEdit={canEdit}
        />
      )}
      {/* 雇用契約書・雇用条件書（日付なし版・正式版）は申請準備の中で保管する。
          登録先の会社は申請準備の所属機関を自動入力する */}
      {showContracts && (
      <WorkerContracts
        workerId={workerId}
        canEdit={canEdit}
        messengerLink={info.messenger_link}
        organizations={orgs}
        currentOrganizationId={prepOrgId}
        orgEmploymentStarts={info.org_employment_starts}
      />
      )}
    </>
  );
}

// ---- あっせんの有無（申請準備のTODOと共有）と求人への採用の流れ ----

// 更新申請のときに自動で入れる、あっせん無しの理由
export const RENEWAL_ASSEN_NOTE = "特定技能の更新申請のため";

interface PrepJobFlow {
  id: string;
  organizationId: string | null; // 採用された（応募した）所属機関のID。準備中の所属機関と照合する
  applied_on: string;
  interview_on: string | null;
  result_on: string | null;
  result: string;
  orgName: string;
  postingReceivedOn: string | null;
  postingJobType: string;
}

export function PrepAssenSection({
  workerId,
  todo,
  mismatch = false,
  todoNo = "",
  todoTitle = "申請準備",
  prepOrgId = null,
  prepOrgName = "",
  isRenewal = false,
  canEdit,
  onError,
  onChanged,
  part = "all",
}: {
  workerId: string;
  // choice: 有無のボタンと無しの理由だけ（基本情報の単独／連名申請の下に置く）
  // detail: 有りのときの中身（職業紹介事業者の情報・採用の流れ）だけ。有りでなければ案内だけ出す
  part?: "all" | "choice" | "detail";
  todo: TodoRow | null; // あっせんの有無はTODOに保存して /todos と共有する
  isRenewal?: boolean; // 更新申請（あっせんは自動で「なし」、理由は「特定技能の更新申請のため」）
  mismatch?: boolean; // true: 準備リストの番号と違う番号のTODO（この外国人の申請準備TODO）に保存している
  todoNo?: string; // 表示中の準備リストのTODO番号（TODOがまだ無いとき、この番号で作る）
  todoTitle?: string; // TODOを作るときの題名（準備の内容から）
  prepOrgId?: string | null; // 申請準備で選んでいる所属機関（採用された機関と一致しているかを確かめる）
  prepOrgName?: string;
  canEdit: boolean;
  onError: (m: string) => void;
  onChanged: () => void;
}) {
  const [creating, setCreating] = useState(false);
  // 更新申請は職業紹介（あっせん）を通らないので、TODOがあれば自動で「なし」と理由を保存する（1回だけ）
  const autoSavedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isRenewal || !canEdit || !todo) return;
    const needs = todo.assen !== "なし" || !todo.assen_note;
    if (!needs || autoSavedRef.current === todo.id) return;
    autoSavedRef.current = todo.id;
    updateTodo(createClient(), todo.id, { assen: "なし", assen_note: RENEWAL_ASSEN_NOTE })
      .then(onChanged)
      .catch((err) => onError(dbErrorMessage(err, "0103_todo_prep_extras.sql", "あっせんの保存に失敗しました")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRenewal, canEdit, todo?.id, todo?.assen, todo?.assen_note]);
  const [flows, setFlows] = useState<PrepJobFlow[]>([]);
  const [flowsLoaded, setFlowsLoaded] = useState(false);
  const [note, setNote] = useState(todo?.assen_note ?? "");
  const [prevNote, setPrevNote] = useState(todo?.assen_note ?? "");
  if ((todo?.assen_note ?? "") !== prevNote) {
    setPrevNote(todo?.assen_note ?? "");
    setNote(todo?.assen_note ?? "");
  }

  useEffect(() => {
    let cancelled = false;
    void createClient()
      .from("job_applications")
      .select(
        "id, organization_id, applied_on, interview_on, result_on, result, organizations(name), job_postings(received_on, job_type)",
      )
      .eq("worker_id", workerId)
      .order("applied_on", { ascending: false })
      .then(({ data }) => {
        if (cancelled) return;
        const rows =
          (data as unknown as {
            id: string;
            organization_id: string | null;
            applied_on: string;
            interview_on: string | null;
            result_on: string | null;
            result: string;
            organizations: { name: string } | null;
            job_postings: { received_on: string | null; job_type: string } | null;
          }[]) ?? [];
        setFlows(
          rows.map((r) => ({
            id: r.id,
            organizationId: r.organization_id,
            applied_on: r.applied_on,
            interview_on: r.interview_on,
            result_on: r.result_on,
            result: r.result,
            orgName: r.organizations?.name ?? "",
            postingReceivedOn: r.job_postings?.received_on ?? null,
            postingJobType: r.job_postings?.job_type ?? "",
          })),
        );
        setFlowsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);

  // TODOがまだ無いときは、この場で申請準備のTODOを作ってから保存する
  // （以前は「TODOが作成されると設定できます」と出て入力できなかった）
  const save = async (patch: Partial<Pick<TodoRow, "assen" | "assen_note">>) => {
    try {
      let target = todo;
      if (!target) {
        setCreating(true);
        const { row } = await ensurePrepTodo(createClient(), {
          worker_id: workerId,
          title: todoTitle,
          todo_no: todoNo || undefined,
        });
        target = row;
      }
      await updateTodo(createClient(), target.id, patch);
      onChanged();
    } catch (err) {
      onError(dbErrorMessage(err, "0103_todo_prep_extras.sql", "あっせんの保存に失敗しました"));
    } finally {
      setCreating(false);
    }
  };

  // 求人への採用の流れは、準備している所属機関への応募だけを出す（過去の他の機関の応募は出さない）
  const shownFlows = prepOrgId ? flows.filter((f) => f.organizationId === prepOrgId) : flows;
  // 採用になった応募（求職管理簿）。準備している所属機関と同じ機関での採用かを確かめる
  const hired = flows.filter((f) => f.result === "採用");
  const hiredAtPrepOrg = prepOrgId ? hired.find((f) => f.organizationId === prepOrgId) : undefined;

  // 「無し」の理由: 3つから選ぶ（その他は文字で入れる）
  const reason = assenReasonChoice(note);
  const [otherText, setOtherText] = useState(reason.choice === ASSEN_OTHER ? reason.other : "");
  const [pickedOther, setPickedOther] = useState(false);
  const showOther = reason.choice === ASSEN_OTHER || pickedOther;
  const choiceBtn = (active: boolean) =>
    `min-h-[48px] flex-1 rounded-xl border-2 px-4 text-base font-bold disabled:opacity-60 ${
      active ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-foreground"
    }`;

  const showChoice = part !== "detail";
  const showDetail = part !== "choice";
  if (part === "detail" && todo?.assen !== "あり") {
    return (
      <p className="rounded-xl bg-background px-3 py-2.5 text-xs text-muted">
        {todo?.assen === "なし"
          ? "あっせん無しのため、職業紹介事業者の情報はいりません。"
          : "上の「基本情報・所属機関」の「あっせんは有りましたか？」で「有り」を選ぶと、ここに職業紹介事業者の情報と採用の流れが出ます。"}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {showChoice && (
      <>
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-bold">あっせんは有りましたか？</p>
        <div className="flex max-w-md gap-2">
          <button
            type="button"
            aria-pressed={todo?.assen === "あり"}
            disabled={!canEdit || creating || isRenewal}
            onClick={() => void save({ assen: "あり" })}
            className={choiceBtn(todo?.assen === "あり")}
          >
            有り
          </button>
          <button
            type="button"
            aria-pressed={todo?.assen === "なし"}
            disabled={!canEdit || creating || isRenewal}
            onClick={() => void save({ assen: "なし" })}
            className={choiceBtn(todo?.assen === "なし")}
          >
            無し
          </button>
        </div>
        {!todo?.assen && <p className="text-xs font-bold text-seal">どちらかを選んでください（必須）。</p>}
        {isRenewal && (
          <span className="text-[11px] font-bold text-muted">更新申請のため「無し」になります（理由は自動で入ります）</span>
        )}
        {creating ? (
          <span className="text-[11px] text-muted">申請準備のTODOを作って保存中…</span>
        ) : !todo ? (
          <span className="text-[11px] text-muted">
            申請準備のTODOがまだ無いので、選ぶと{todoNo ? `番号「${todoNo}」で` : "自動採番で"}TODOを作って保存します（TODOと共有）。
          </span>
        ) : mismatch ? (
          <span className="text-[11px] font-bold text-seal">
            準備リストの番号（{todoNo || "未設定"}）と違う TODO-{todo.todo_no.replace(/^TODO-?/i, "")} に保存しています。上の欄で番号を統一してください。
          </span>
        ) : null}
      </div>
      {todo?.assen === "なし" && (
        <fieldset className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <legend className="px-1 text-xs font-bold text-muted">無しの理由</legend>
          {isRenewal ? (
            <p className="text-sm">{note || RENEWAL_ASSEN_NOTE}</p>
          ) : (
            <>
              {ASSEN_NONE_REASONS.map((r) => (
                <label key={r} className="flex min-h-[40px] items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name={`assen-reason-${todo.id}`}
                    checked={reason.choice === r && !pickedOther}
                    disabled={!canEdit}
                    onChange={() => {
                      setPickedOther(false);
                      setNote(r);
                      void save({ assen_note: r });
                    }}
                    className="h-5 w-5"
                  />
                  {r}
                </label>
              ))}
              <label className="flex min-h-[40px] items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`assen-reason-${todo.id}`}
                  checked={showOther}
                  disabled={!canEdit}
                  onChange={() => setPickedOther(true)}
                  className="h-5 w-5"
                />
                {ASSEN_OTHER}
              </label>
              {showOther && (
                <input
                  value={otherText}
                  onChange={(e) => setOtherText(e.target.value)}
                  onBlur={() => {
                    const v = otherText.trim();
                    if (v && v !== note) {
                      setNote(v);
                      void save({ assen_note: v });
                    }
                  }}
                  disabled={!canEdit}
                  placeholder="その他の理由を入力（例: 知人の紹介で本人から直接依頼があった）"
                  aria-label="その他の理由"
                  className={`${INPUT} ml-7 py-2`}
                />
              )}
              {!note.trim() && <p className="text-xs font-bold text-seal">理由を選んでください（必須）。</p>}
            </>
          )}
        </fieldset>
      )}
      {part === "choice" && todo?.assen === "あり" && (
        <>
          {/* 求職の記録（求職管理簿）があるか。無ければ求職一覧で登録してもらう */}
          {flowsLoaded &&
            (flows.length === 0 ? (
              <p className="rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs font-bold text-seal">
                求職の記録（求職管理簿）がありません。
                <Link href="/jobs" className="ml-1 underline">
                  求職一覧
                </Link>
                で応募・採用を登録してください。
              </p>
            ) : (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-xs ${
                  shownFlows.length > 0 && (hiredAtPrepOrg || !prepOrgId) ? "bg-status-approved-bg text-status-approved-fg" : "bg-seal/10 text-seal"
                }`}
              >
                <p className="font-bold">
                  求職の記録あり（{flows.length}件）
                  {hiredAtPrepOrg
                    ? `・${hiredAtPrepOrg.orgName || prepOrgName}で採用（${hiredAtPrepOrg.result_on ?? "採用年月日未登録"}）`
                    : shownFlows.length === 0 && prepOrgId
                      ? `・準備している所属機関（${prepOrgName || "選択中の機関"}）への応募はありません`
                      : hired.length === 0
                        ? "・「採用」の登録がまだありません"
                        : ""}
                </p>
                {shownFlows.slice(0, 3).map((f) => (
                  <p key={f.id} className="text-[11px]">
                    {f.orgName}：紹介年月日 {f.applied_on} → {f.result || "結果未登録"} {f.result_on ?? ""}
                  </p>
                ))}
              </div>
            ))}
          <p className="text-[11px] font-bold text-brand">
            あっせん有りのため、下の「あっせんについて」に職業紹介事業者の情報と採用の流れが出ます。
            <a href="#prep-assen" className="ml-1 underline">
              見る →
            </a>
          </p>
        </>
      )}
      </>
      )}
      {showDetail && todo?.assen === "あり" && <PlacementAgencyCard />}
      {showDetail && todo?.assen === "あり" && (
        <div className="rounded-lg bg-surface/60 p-2">
          {/* あっせん有りの申請では、雇用の経緯に係る説明書（参考様式1-16号）が必要 */}
          <p className="mb-2 rounded-lg bg-status-notice-bg px-2.5 py-1.5 text-xs font-bold text-status-notice-fg">
            あっせん有りのため、参考様式1-16号（雇用の経緯に係る説明書）を作成してください。
          </p>
          {/* どこの所属機関に採用されたかを大きく出し、準備している所属機関と一致しているかを確かめる */}
          {hired.length > 0 && (
            <div
              className={`mb-2 rounded-lg border-2 px-2.5 py-2 ${
                !prepOrgId ? "border-border" : hiredAtPrepOrg ? "border-brand bg-brand/5" : "border-seal bg-seal/5"
              }`}
            >
              <p className="text-[11px] text-muted">求職管理簿で採用された所属機関</p>
              {hired.map((f) => (
                <p key={f.id} className="text-base font-bold leading-snug">
                  {f.orgName || "（機関名なし）"}
                  <span className="ml-2 text-xs font-normal text-muted">採用年月日 {f.result_on ?? "—"}</span>
                </p>
              ))}
              {!prepOrgId ? (
                <p className="mt-1 text-[11px] text-muted">
                  申請準備の所属機関が未設定のため、一致しているか確かめられません。上の「申請準備の対応状況」で所属機関を選んでください。
                </p>
              ) : hiredAtPrepOrg ? (
                <p className="mt-1 text-[11px] font-bold text-brand">
                  ✓ 準備している所属機関（{prepOrgName || "選択中の機関"}）での採用と一致しています。
                </p>
              ) : (
                <p className="mt-1 text-[11px] font-bold text-seal">
                  ！ 準備している所属機関（{prepOrgName || "選択中の機関"}）と違います。所属機関の選択か、求職管理簿の採用の登録を確認してください。
                </p>
              )}
            </div>
          )}
          {flows.length > 0 && hired.length === 0 && (
            <p className="mb-2 text-[11px] font-bold text-seal">
              求職管理簿に「採用」の登録がありません。採用が決まっていれば求職一覧で採用年月日を登録してください。
            </p>
          )}
          <p className="mb-1 text-[11px] font-bold text-muted">
            求人への採用の一連の流れ（求職管理簿から）
          </p>
          {shownFlows.length === 0 ? (
            <p className="text-[11px] text-muted">
              {flows.length > 0
                ? `準備している所属機関（${prepOrgName || "選択中の機関"}）への応募が求職管理簿にありません（他の機関への応募は ${flows.length} 件）。`
                : "この外国人の応募（求職管理簿）が見つかりません。"}
              <Link href="/jobs" className="mx-1 font-bold text-brand hover:underline">
                求職一覧
              </Link>
              で応募・採用を登録してください。
            </p>
          ) : (
            <div className="space-y-1">
              {shownFlows.map((f) => (
                <p key={f.id} className="text-[11px] leading-relaxed">
                  <span className="font-bold">{f.orgName}</span>
                  {f.postingJobType && `（${f.postingJobType}）`}
                  求人受付日 {f.postingReceivedOn ?? "—"} → 紹介年月日 {f.applied_on} →{" "}
                  {f.result === "採用" ? "採用年月日" : f.result} {f.result_on ?? "—"}
                </p>
              ))}
              <Link
                href="/jobs"
                className="inline-flex items-center gap-1 text-[10px] font-bold text-brand hover:underline"
              >
                <ExternalLink size={10} />
                求職一覧を開く
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

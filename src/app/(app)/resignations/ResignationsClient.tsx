"use client";

import { messengerWebUrl } from "@/lib/messenger-link";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarClock,
  ExternalLink,
  FileOutput,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  UserMinus,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Combobox } from "@/components/ui/Combobox";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { createClient } from "@/lib/supabase/client";
import {
  deleteResignation,
  insertResignation,
  updateResignation,
  type ResignationWithRefs,
} from "@/lib/supabase/queries/resignations";
import { updateWorker, type WorkerForResignation } from "@/lib/supabase/queries/workers";
import { updateHistory } from "@/lib/supabase/queries/histories";
import { ensureSswCancelTodoOnLeaving } from "@/lib/supabase/queries/ssw-insurance";
import { releaseSsw2InstructionForRetired } from "@/lib/supabase/queries/ssw2-instructees";
import { ssw2ReleaseMessage } from "@/lib/ssw2-external-instructors";
import { historyToCloseOnLeaving, type OrgHistoryRow } from "@/lib/worker-org-dates";
import { fetchNextTodoNo, insertTodo } from "@/lib/supabase/queries/todos";
import { notionAppUrl } from "@/lib/notion-link";
import { formsForKind } from "@/lib/resignation";
import { needsKoyoJokyoForm } from "@/lib/koyo-jokyo";
import {
  countByAdhocStatus,
  adhocReportStatus,
} from "@/lib/adhoc-report-progress";
import { AdhocPosting } from "./AdhocPosting";
import { LeavingDateChanges } from "./LeavingDateChanges";
import {
  LEAVING_TIMINGS,
  appendLeavingDateChange,
  isPlannedLeaving,
  leavingTimingOf,
  normalizeLeavingDateChanges,
  type LeavingTiming,
} from "@/lib/resignation-plan";
import { adhocReportFileName } from "@/lib/adhoc-report-files";
import {
  isPastLeavingDate,
  resignationFlowLabel,
  resignationReportNeeded,
} from "@/lib/resignation-report";
import { todayStr } from "@/lib/application-alerts";
import { dbErrorMessage } from "@/lib/errors";
import { AdhocOrgSearch } from "./AdhocOrgSearch";
import { matchesAdhocOrg } from "@/lib/adhoc-report-org";
import {
  RESIGNATION_KINDS,
  RESIGNATION_STATUSES,
  type Organization,
  type ResignationKind,
  type ResignationStatus,
} from "@/types/db";

const INPUT =
  "min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";
const TEXTAREA =
  "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus:border-brand focus:outline-none";

// 随時報告書が要らない退職（特定活動の人）の絞り込み
const NO_REPORT = "届出不要" as const;
type StatusFilter = ResignationStatus | typeof NO_REPORT;

// 随時報告書を作る記録か（0157 未適用の古い記録は「作る」あつかい）
function needsReport(r: { report_needed?: boolean }): boolean {
  return r.report_needed !== false;
}

const KIND_CLASS: Record<ResignationKind, string> = {
  会社都合: "bg-seal/10 text-seal",
  自己都合: "bg-status-notice-bg text-status-notice-fg",
};

// 進み具合のバッジの色（準備中 → 署名依頼中 → 投函完了）
const STATUS_CLASS: Record<ResignationStatus, string> = {
  準備中: "bg-background text-muted",
  署名依頼中: "bg-status-notice-bg text-status-notice-fg",
  投函完了: "bg-status-approved-bg text-status-approved-fg",
};

export function ResignationsClient({
  resignations,
  workers = [],
  organizations = [],
  canEdit,
  canDelete,
}: {
  resignations: ResignationWithRefs[];
  workers?: WorkerForResignation[];
  organizations?: Organization[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ResignationWithRefs | null>(null);
  const [todoTarget, setTodoTarget] = useState<ResignationWithRefs | null>(null);
  const [deleting, setDeleting] = useState<ResignationWithRefs | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [kindFilter, setKindFilter] = useState<ResignationKind | "all">("all");
  // 進み具合は3つのどれかを必ず選ぶ（既定は準備中＝これからやる分）。
  // 特定活動の人は随時報告書が要らないので、進み具合とは別に「届出不要」でまとめて見る
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("準備中");
  // 所属機関の名称での絞り込み
  const [orgQuery, setOrgQuery] = useState("");

  // 投函日・追跡番号・進み具合はこの画面で直せるので、手元でも最新の値を持つ
  const [rows, setRows] = useState(resignations);
  const [prevRows, setPrevRows] = useState(resignations);
  if (resignations !== prevRows) {
    setPrevRows(resignations);
    setRows(resignations);
  }
  const patchRow = (id: string, patch: Partial<ResignationWithRefs>) =>
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  // 進み具合の件数は届出書を作る記録だけで数える（届出不要の分は別に数える）
  const statusCounts = useMemo(() => countByAdhocStatus(rows.filter(needsReport)), [rows]);
  const noReportCount = useMemo(() => rows.filter((r) => !needsReport(r)).length, [rows]);

  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (kindFilter === "all" || r.kind === kindFilter) &&
          (statusFilter === NO_REPORT
            ? !needsReport(r)
            : needsReport(r) && adhocReportStatus(r) === statusFilter) &&
          matchesAdhocOrg(r, orgQuery),
      ),
    [rows, kindFilter, statusFilter, orgQuery],
  );

  const remove = async () => {
    if (!deleting) return;
    setBusyDelete(true);
    try {
      await deleteResignation(createClient(), deleting.id);
      setDeleting(null);
      router.refresh();
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted">
          <UserMinus size={14} className="mt-0.5 shrink-0" />
          退職を記録して外国人情報の退職者情報へ転記し、所属機関の随時届出（参考様式第3-1-2号ほか）を作成します。
          特定活動の人は随時報告書を作らず、退職扱い（退職日で請求の日割り計算）だけにします。
          ステータスは退職日を過ぎてから自動で「退職」になります。
        </p>
        {canEdit && (
          <Button className="shrink-0" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
            退職を記録
          </Button>
        )}
      </div>

      {/* 退職区分フィルター */}
      <div className="flex flex-wrap gap-2">
        {(["all", ...RESIGNATION_KINDS] as (ResignationKind | "all")[]).map((k) => {
          const active = kindFilter === k;
          const count =
            k === "all" ? resignations.length : resignations.filter((r) => r.kind === k).length;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                active
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-border bg-surface text-muted"
              }`}
            >
              {k === "all" ? "すべて" : k}（{count}）
            </button>
          );
        })}
      </div>

      {/* 進み具合フィルター（準備中 → 署名依頼中 → 投函完了）＋ 届出不要（特定活動） */}
      <div className="flex flex-wrap gap-2">
        {([...RESIGNATION_STATUSES, NO_REPORT] as StatusFilter[]).map((st) => {
          const active = statusFilter === st;
          const count = st === NO_REPORT ? noReportCount : statusCounts[st];
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                active
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-border bg-surface text-muted"
              }`}
            >
              {st === NO_REPORT ? "届出不要（特定活動）" : st}（{count}）
            </button>
          );
        })}
      </div>

      {/* 所属機関の名称で絞り込み */}
      <AdhocOrgSearch rows={rows} value={orgQuery} onChange={setOrgQuery} />

      {filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-muted">
          {orgQuery.trim()
            ? `「${orgQuery}」に当てはまる${statusFilter}の退職の記録はありません。`
            : statusFilter === NO_REPORT
              ? "随時報告書が不要（特定活動）の退職の記録はありません。"
              : `${statusFilter}の退職の記録はありません。`}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="mb-1 flex items-start justify-between gap-2">
                <Link href={r.workers ? `/workers/${r.workers.id}` : "#"} className="min-w-0">
                  <p className="truncate font-bold">{r.workers?.name ?? "（削除済み）"}</p>
                  <p className="flex items-center gap-1 truncate text-xs text-muted">
                    <Building2 size={12} className="shrink-0" />
                    {r.org_name || r.organizations?.name || "所属機関未設定"}
                  </p>
                </Link>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${KIND_CLASS[r.kind]}`}
                  >
                    {r.kind}
                  </span>
                  {needsReport(r) ? (
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CLASS[adhocReportStatus(r)]}`}
                    >
                      {adhocReportStatus(r)}
                    </span>
                  ) : (
                    <span className="rounded-full bg-background px-2.5 py-1 text-[11px] font-bold text-muted">
                      届出不要
                    </span>
                  )}
                </div>
              </div>
              {r.residence_status && (
                <p className="text-xs text-muted">在留資格 {r.residence_status}</p>
              )}
              {!needsReport(r) && (
                <p className="mt-1 rounded-lg bg-background px-2.5 py-1.5 text-xs text-muted">
                  特定活動のため随時報告書は作りません。退職日を過ぎるとステータスが「退職」になり、
                  請求書は退職日まで日割り計算になります。本人が提出する1の4（契約機関に関する届出）は下のボタンから作れます。
                </p>
              )}
              <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums text-muted">
                <span className="flex items-center gap-1">
                  <CalendarClock size={12} />
                  退職日 {r.leaving_on ?? "未定"}
                </span>
                <span>随時報告TODO {r.todo_no || "未入力"}</span>
              </p>
              {/* 退職予定（退職日がまだ来ていない・許可が降りてから退職）。その日を過ぎたら自動で退職扱い */}
              {isPlannedLeaving(r, todayStr()) && (
                <p className="mt-1.5 rounded-lg bg-status-notice-bg px-2.5 py-1.5 text-xs text-status-notice-fg">
                  <b>
                    退職予定
                    {leavingTimingOf(r.leaving_timing) === "許可が降りてから退職" && !r.leaving_on
                      ? "（許可が降りてから退職）"
                      : `（${r.leaving_on}に退職）`}
                  </b>
                  <span className="block">
                    {r.leaving_on
                      ? "退職日を過ぎると自動で「退職」扱いになります。それまでは在籍中のままです。"
                      : "許可が降りて退職日が決まったら「記録を編集」で退職日を入れてください。入れた日を過ぎると自動で「退職」扱いになります。"}
                  </span>
                </p>
              )}
              {r.leaving_plan_note && (
                <p className="mt-1 whitespace-pre-wrap text-xs text-muted">退職予定のメモ: {r.leaving_plan_note}</p>
              )}
              {/* 退職日の変更ごとに、会社へ報告したか・報告日・了承を記録する */}
              <LeavingDateChanges
                changes={normalizeLeavingDateChanges(r.leaving_date_changes)}
                canEdit={canEdit}
                onSave={async (changes) => {
                  patchRow(r.id, { leaving_date_changes: changes });
                  await updateResignation(createClient(), r.id, { leaving_date_changes: changes });
                }}
              />
              {/* 退職希望は出ているが退職日がまだ決まっていない人。忘れないように目立たせる（許可待ちの人は除く） */}
              {!r.leaving_on && leavingTimingOf(r.leaving_timing) !== "許可が降りてから退職" && (
                <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-seal/10 px-2.5 py-1.5 text-xs font-bold text-seal">
                  <TriangleAlert size={14} className="shrink-0" />
                  退職日を聞いて！！（退職日が未定のままです）
                </p>
              )}
              {r.reason && <p className="mt-1 text-xs text-muted">理由: {r.reason}</p>}

              {/* Messenger・Notion リンク */}
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                {r.workers?.messenger_link && (
                  <a
                    href={messengerWebUrl(r.workers.messenger_link)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-xs font-bold text-brand"
                  >
                    <MessageCircle size={13} />
                    Messenger
                  </a>
                )}
                {r.workers?.notion_link && (
                  <a
                    href={notionAppUrl(r.workers.notion_link)}
                    className="flex items-center gap-1 text-xs font-bold text-brand"
                  >
                    <ExternalLink size={13} />
                    Notion
                  </a>
                )}
              </div>

              {canEdit && (
                <div className="mt-3 flex flex-col gap-2">
                  {/* 特定活動の人も、本人が提出する1の4（契約機関に関する届出・契約の終了）は作って案内できる */}
                  {!needsReport(r) && (
                    <div className="flex flex-col gap-1">
                      {r.leaving_on ? (
                        <Link
                          href={`/resignations/${r.id}/forms`}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-brand px-4 py-2.5 text-sm font-bold text-brand transition hover:bg-brand/5 active:scale-[0.98]"
                        >
                          <FileOutput size={15} />
                          1の4（契約機関に関する届出）を作成・本人に案内
                        </Link>
                      ) : (
                        <span
                          title="退職日が決まったら「記録を編集」で入れてください"
                          className="inline-flex min-h-[44px] cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-bold text-muted"
                        >
                          <FileOutput size={15} />
                          1の4の作成（退職日待ち）
                        </span>
                      )}
                      <p className="text-center text-[11px] text-muted">
                        本人への案内：
                        {r.form14_guided_on ? (
                          <span className="font-bold text-brand">
                            案内済み（{r.form14_guided_on}）
                            {r.form14_posted_on ? `・弊社で投函 ${r.form14_posted_on}` : ""}
                          </span>
                        ) : (
                          <span className="font-bold text-seal">未案内</span>
                        )}
                      </p>
                    </div>
                  )}
                  {needsReport(r) && (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant={r.todo_no ? "secondary" : "primary"}
                        icon={<Pencil size={15} />}
                        onClick={() => setTodoTarget(r)}
                      >
                        TODO番号
                      </Button>
                      {r.leaving_on ? (
                        <Link
                          href={`/resignations/${r.id}/forms`}
                          className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3.5 text-base font-bold text-brand-foreground transition hover:bg-brand-strong active:scale-[0.98]"
                        >
                          <FileOutput size={15} />
                          届出書作成
                        </Link>
                      ) : (
                        // 様式には退職日を書く欄があるため、決まるまでは作れない
                        <span
                          title="退職日が決まったら「記録を編集」で入れてください"
                          className="inline-flex min-h-[52px] cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-border bg-background px-5 py-3.5 text-sm font-bold text-muted"
                        >
                          <FileOutput size={15} />
                          届出書作成（退職日待ち）
                        </span>
                      )}
                    </div>
                  )}
                  {needsReport(r) && (
                    <p className="text-center text-[11px] text-muted">
                      作成する様式:{" "}
                      {formsForKind(
                        r.kind,
                        needsKoyoJokyoForm(r.organizations?.intake?.koyo_covered),
                      ).join("・")}
                      {adhocReportStatus(r) === "準備中" &&
                        "（ダウンロードすると「署名依頼中」になります）"}
                    </p>
                  )}

                  {/* 署名済みの届出書を郵送したときの記録（届出不要の記録には出さない） */}
                  {needsReport(r) && (
                    <AdhocPosting
                      kind="resignation"
                      recordId={r.id}
                      record={r}
                      canEdit={canEdit}
                      fileName={adhocReportFileName("resignation", {
                        todoNo: r.todo_no,
                        orgName: r.organizations?.name ?? r.org_name,
                        workerName: r.workers?.name ?? "",
                      })}
                      onPatch={async (patch) => {
                        patchRow(r.id, patch);
                        await updateResignation(createClient(), r.id, patch);
                      }}
                    />
                  )}
                  <div className="flex justify-between">
                    <button
                      type="button"
                      onClick={() => setEditing(r)}
                      className="text-xs font-bold text-brand"
                    >
                      記録を編集
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleting(r)}
                        className="flex items-center gap-1 text-xs font-bold text-seal"
                      >
                        <Trash2 size={13} />
                        削除
                      </button>
                    )}
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {(creating || editing) && (
        <ResignationDialog
          workers={workers}
          organizations={organizations}
          editing={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      {todoTarget && (
        <TodoDialog
          resignation={todoTarget}
          onClose={() => setTodoTarget(null)}
          onSaved={() => {
            setTodoTarget(null);
            router.refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="退職記録の削除"
        message={`${deleting?.workers?.name ?? ""} さんの退職記録を削除します。外国人情報の退職者情報はそのまま残ります。よろしいですか？`}
        busy={busyDelete}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

// 退職の記録・編集ダイアログ。
// 外国人を氏名で検索 → Messenger/Notionリンク・登録済み所属機関を表示 →
// どの機関の退職かを選択 → 会社都合/自己都合・理由・退職日を入力して保存する。
// 保存時は外国人情報（workers）の退職者情報にも転記する。
function ResignationDialog({
  workers,
  organizations,
  editing,
  onClose,
  onSaved,
}: {
  workers: WorkerForResignation[];
  organizations: Organization[];
  editing: ResignationWithRefs | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [workerId, setWorkerId] = useState(editing?.worker_id ?? "");
  // 編集時は保存済みの機関をコンボボックスで表示する（登録済み機関の自動選択は新規時のみ）
  const [useRegisteredOrg, setUseRegisteredOrg] = useState(!editing);
  const [orgId, setOrgId] = useState(editing?.organization_id ?? "");
  const [kind, setKind] = useState<ResignationKind>(editing?.kind ?? "自己都合");
  const [reason, setReason] = useState(editing?.reason ?? "");
  const [leavingOn, setLeavingOn] = useState(editing?.leaving_on ?? "");
  // 退職日の決め方（許可が降りてから退職＝日付未定のまま退職予定として記録できる）と、退職予定のメモ
  const [timing, setTiming] = useState<LeavingTiming>(leavingTimingOf(editing?.leaving_timing));
  const [planNote, setPlanNote] = useState(editing?.leaving_plan_note ?? "");
  // 編集で退職日が変わるときは、変更の記録（会社への報告のチェック用）を1件足す
  const dateChanged = !!editing && (editing.leaving_on || null) !== (leavingOn || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const worker = findWorker(workers, workerId);
  // 在留資格で流れが分かれる: 特定技能1号・2号は随時報告書を作る、特定活動は退職扱いだけ。
  // 編集時は記録したときの在留資格（スナップショット）を優先する
  const residenceStatus = editing?.residence_status || worker?.residence_status || "";
  const reportNeeded = resignationReportNeeded(residenceStatus);
  // 退職日を過ぎていれば、保存と同時にステータスを「退職」にする（それまでは在籍中のまま）
  const pastLeaving = isPastLeavingDate(leavingOn || null, todayStr());
  const registeredOrg = useMemo(
    () => organizations.find((o) => o.id === worker?.current_organization_id) ?? null,
    [organizations, worker],
  );
  // 記録対象の機関: 登録済み機関を使うか、別の機関を検索して選ぶ
  const targetOrg = useMemo(() => {
    if (useRegisteredOrg && registeredOrg) return registeredOrg;
    return organizations.find((o) => o.id === orgId) ?? null;
  }, [useRegisteredOrg, registeredOrg, organizations, orgId]);

  const workerOptions = useMemo(
    () =>
      workers.map((w) => ({
        id: w.id,
        label: w.kana ? `${w.name}（${w.kana}）` : w.name,
      })),
    [workers],
  );
  const orgOptions = useMemo(
    () => organizations.map((o) => ({ id: o.id, label: o.name })),
    [organizations],
  );

  const save = async () => {
    if (!workerId) {
      setError("外国人を選択してください");
      return;
    }
    if (!targetOrg) {
      setError("退職する所属機関を選択してください");
      return;
    }
    const input = {
      worker_id: workerId,
      organization_id: targetOrg.id,
      org_name: targetOrg.name,
      org_address: targetOrg.address,
      org_contact: targetOrg.contact,
      kind,
      reason: reason.trim(),
      // 退職希望は出ているが退職日が未定のことがある。空なら未定として残す
      leaving_on: leavingOn || null,
      todo_no: editing?.todo_no ?? "",
      note: editing?.note ?? "",
      // 記録したときの在留資格と、随時報告書を作るか（特定活動は不要）
      residence_status: residenceStatus,
      report_needed: reportNeeded,
      // 退職予定と退職日の変更の記録（0173）。既定のままなら送らない（未実行の環境でも保存できるように）
      ...(timing !== "日付で決まっている" || editing?.leaving_timing ? { leaving_timing: timing } : {}),
      ...(planNote.trim() || editing?.leaving_plan_note ? { leaving_plan_note: planNote.trim() } : {}),
      ...(dateChanged
        ? {
            leaving_date_changes: appendLeavingDateChange(
              normalizeLeavingDateChanges(editing?.leaving_date_changes),
              editing?.leaving_on ?? null,
              leavingOn || null,
              todayStr(),
            ),
          }
        : {}),
    };
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (editing) {
        await updateResignation(supabase, editing.id, input);
      } else {
        await insertResignation(supabase, input);
      }
      // 外国人情報の退職者情報へ転記（退職日・区分・理由・退職元機関）
      await updateWorker(supabase, workerId, {
        // 退職日が未定のうちは、外国人情報の退職日は空のままにする
        ...(leavingOn ? { leaving_on: leavingOn } : {}),
        // 決まっていた退職日を未定に戻したとき（許可待ちに変わったなど）は、外国人情報の退職日も空にする
        ...(!leavingOn && editing?.leaving_on ? { leaving_on: null } : {}),
        leaving_kind: kind,
        leaving_reason: reason.trim(),
        leaving_org_name: targetOrg.name,
        leaving_org_address: targetOrg.address,
        // 退職扱い（ステータス「退職」）は退職日を過ぎてから。
        // まだなら退職日の翌日以降に一覧を開いたときに自動で切り替わる
        ...(pastLeaving ? { status: "退職" as const } : {}),
      });
      // その会社の職歴にも退職日を入れる（個人票などは職歴の退職日を使うため）
      if (leavingOn) {
        const { data: hs } = await supabase
          .from("work_histories")
          .select("id, org_name, start_date, end_date, visa")
          .eq("worker_id", workerId);
        const target = historyToCloseOnLeaving(
          ((hs as (OrgHistoryRow & { id: string })[] | null) ?? []),
          { orgName: targetOrg.name, leavingOn },
        );
        if (target) await updateHistory(supabase, target.id, { end_date: leavingOn });
      }
      // 退職したら特定技能総合保険の解約手続きが必要なので、そのTODOを作る
      // （保険に入っていない人には作らない。未適用の環境でも退職の保存は止めない）
      await ensureSswCancelTodoOnLeaving(supabase, workerId).catch(() => undefined);
      // 退職になったら、特定技能２号の指導のつながり（指導していた人・指導を受けていた２号の方）を外す。
      // 外せなくても退職の保存は止めない
      if (pastLeaving) {
        const released = await releaseSsw2InstructionForRetired(supabase, [workerId]).catch(() => []);
        const msg = ssw2ReleaseMessage(released);
        if (msg) window.alert(msg);
      }
      onSaved();
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "leaving_timing" in input || "leaving_plan_note" in input || "leaving_date_changes" in input
            ? "0173_resignation_plan.sql"
            : "0157_resignation_report_needed.sql",
        ),
      );
      setBusy(false);
    }
  };

  return (
    <Modal open title={editing ? "退職記録の編集" : "退職を記録"} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
            {error}
          </p>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">外国人（必須・氏名で検索）</span>
          <Combobox
            options={workerOptions}
            value={workerId}
            onChange={(id) => {
              setWorkerId(id);
              setUseRegisteredOrg(true);
              setOrgId("");
            }}
            placeholder="名前を入力して候補から選択"
          />
        </label>

        {worker && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-xl bg-background px-3 py-2.5">
            {worker.messenger_link ? (
              <a
                href={messengerWebUrl(worker.messenger_link)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs font-bold text-brand"
              >
                <MessageCircle size={14} />
                Messengerを開く
              </a>
            ) : (
              <span className="text-xs text-muted">Messenger未登録</span>
            )}
            {worker.notion_link ? (
              <a
                href={notionAppUrl(worker.notion_link)}
                className="flex items-center gap-1 text-xs font-bold text-brand"
              >
                <ExternalLink size={14} />
                Notionを開く
              </a>
            ) : (
              <span className="text-xs text-muted">Notion未登録</span>
            )}
          </div>
        )}

        {worker && (
          <div
            className={`rounded-xl px-3 py-2.5 text-sm ${
              reportNeeded ? "bg-brand/10 text-brand" : "bg-status-notice-bg text-status-notice-fg"
            }`}
          >
            <p className="text-xs font-bold">
              在留資格: {residenceStatus || "未設定（特定技能として扱います）"}
            </p>
            <p className="mt-0.5 text-xs">{resignationFlowLabel(residenceStatus)}</p>
          </div>
        )}

        {worker && (
          <div className="flex flex-col gap-2 rounded-xl border border-border p-3">
            <p className="text-xs font-bold text-muted">退職する所属機関</p>
            {registeredOrg ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={useRegisteredOrg}
                  onChange={(e) => setUseRegisteredOrg(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-brand"
                />
                <span>
                  登録されている所属機関「<b>{registeredOrg.name}</b>」の退職を記録する
                  {registeredOrg.address && (
                    <span className="block text-xs text-muted">{registeredOrg.address}</span>
                  )}
                </span>
              </label>
            ) : (
              <p className="text-xs text-muted">
                外国人情報に所属機関が登録されていません。下から選択してください。
              </p>
            )}
            {(!useRegisteredOrg || !registeredOrg) && (
              <Combobox
                options={orgOptions}
                value={orgId}
                onChange={setOrgId}
                placeholder="会社・機関名で検索して選択"
              />
            )}
            {targetOrg && (
              <p className="text-[11px] text-muted">
                この機関の名称・住所を外国人情報の退職者情報にも記録します。
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">退職内容（必須）</span>
          <div className="grid grid-cols-2 gap-2">
            {RESIGNATION_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={`min-h-[44px] rounded-xl border px-3 text-sm font-bold ${
                  kind === k
                    ? "border-brand bg-brand text-brand-foreground"
                    : "border-border bg-surface text-muted"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
          {reportNeeded && (
            <p className="text-[11px] text-muted">
              作成する様式: {formsForKind(kind).join("・")}
            </p>
          )}
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">退職理由（わかれば）</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder={
              kind === "会社都合"
                ? "例: 経営悪化により事業所を閉鎖したため"
                : "例: 家庭の事情により帰国するため"
            }
            className={TEXTAREA}
          />
        </label>

        {/* 退職日の決め方。特定活動の人が「許可が降りてから退職したい」ときなどは、日付未定の退職予定として記録する */}
        <div className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">退職日の決め方</span>
          <div className="grid grid-cols-2 gap-2">
            {LEAVING_TIMINGS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTiming(t)}
                aria-pressed={timing === t}
                className={`min-h-[44px] rounded-xl border px-2 text-sm font-bold ${
                  timing === t
                    ? "border-brand bg-brand text-brand-foreground"
                    : "border-border bg-surface text-muted"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">
            {timing === "許可が降りてから退職"
              ? "退職日（許可が降りて決まったら入れる。今は空のままでOK）"
              : "退職日（未定なら空のままでOK）"}
          </span>
          <input
            type="date"
            value={leavingOn}
            onChange={(e) => setLeavingOn(e.target.value)}
            className={INPUT}
          />
          <span className="text-[11px] text-muted">
            外国人情報の退職者情報にも表示・記録されます。
            空のまま保存すると一覧に「退職日を聞いて！！」と出るので、決まったら入れてください
            （届出書の作成には退職日が必要です）。
          </span>
          {dateChanged && (
            <span className="rounded-lg bg-status-notice-bg px-2.5 py-1.5 text-[11px] font-bold text-status-notice-fg">
              退職日を変更します（{editing?.leaving_on ?? "未定"} → {leavingOn || "未定"}）。
              変更の記録が残るので、会社に報告したら一覧で「会社に報告した」にチェックし、報告日と了承をもらえたかを入れてください。
            </span>
          )}
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">退職予定のメモ（わかれば）</span>
          <textarea
            value={planNote}
            onChange={(e) => setPlanNote(e.target.value)}
            rows={2}
            placeholder="例: 特定技能の許可が降りたら退職したいとのこと（9/27 本人より）"
            className={TEXTAREA}
          />
        </label>

        <p className="rounded-lg bg-background px-3 py-2 text-[11px] text-muted">
          {pastLeaving
            ? "退職日を過ぎているので、保存すると外国人のステータスが「退職」になります。"
            : "外国人のステータスは退職日を過ぎてから自動で「退職」になります（退職日までは在籍中のまま）。"}
          {!reportNeeded && " 請求書作成では退職日まで日割り計算になります。"}
        </p>

        <Button fullWidth disabled={busy} onClick={save}>
          {busy ? "保存中…" : "この内容で記録保存"}
        </Button>
        <p className="text-center text-[11px] text-muted">
          {reportNeeded
            ? "保存後、一覧の「TODO番号」からNotion随時報告TODO番号を入力し、「届出書作成」で様式に転記します。"
            : "特定活動のため随時報告書は作りません。保存後は一覧の「届出不要（特定活動）」に表示されます。"}
        </p>
      </div>
    </Modal>
  );
}

function findWorker(
  workers: WorkerForResignation[],
  id: string,
): WorkerForResignation | null {
  return workers.find((w) => w.id === id) ?? null;
}

// Notion随時報告TODO番号の入力（記録保存後のステップ）。
// 外国人情報の「Notion 随時報告TODO番号」にも転記する。
function TodoDialog({
  resignation,
  onClose,
  onSaved,
}: {
  resignation: ResignationWithRefs;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [todo, setTodo] = useState(resignation.todo_no);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 通し番号で自動発行（TODO・申請準備・随時報告の既存番号の続き）
  const autoAssign = async () => {
    setError(null);
    try {
      setTodo(await fetchNextTodoNo(createClient()));
    } catch (err) {
      setError(dbErrorMessage(err, "0102_todos.sql", "自動発行に失敗しました"));
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      await updateResignation(supabase, resignation.id, { todo_no: todo.trim() });
      await updateWorker(supabase, resignation.worker_id, { leaving_todo: todo.trim() });
      // TODO一覧（退職の随時報告書）にも登録する（TODO機能が未適用・番号重複なら黙って続行）
      if (todo.trim()) {
        await insertTodo(supabase, {
          kind: "退職の随時報告書",
          worker_id: resignation.worker_id,
          title: "退職の随時報告書",
          todo_no: todo.trim(),
        }).catch(() => undefined);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
      setBusy(false);
    }
  };

  return (
    <Modal open title="Notion随時報告TODO番号" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
            {error}
          </p>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">
            {resignation.workers?.name ?? ""} さんの随時報告TODO番号
          </span>
          <div className="flex gap-2">
            <input
              value={todo}
              onChange={(e) => setTodo(e.target.value)}
              placeholder="例: TODO-1234"
              className={`${INPUT} min-w-0 flex-1`}
            />
            <button
              type="button"
              onClick={() => void autoAssign()}
              className="shrink-0 rounded-xl border border-border px-3 text-xs font-bold text-brand"
            >
              自動発行
            </button>
          </div>
          <span className="text-[11px] text-muted">
            外国人情報の退職者情報（Notion 随時報告TODO番号）にも転記され、保存するとTODO一覧（退職の随時報告書）にも登録されます。
          </span>
        </label>
        <Button fullWidth disabled={busy} onClick={save}>
          {busy ? "保存中…" : "保存"}
        </Button>
      </div>
    </Modal>
  );
}

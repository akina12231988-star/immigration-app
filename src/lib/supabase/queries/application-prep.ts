import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSubmissionMarks, normalizeSubmissionPast, type SubmissionPast, type SubmitMark } from "@/lib/submission-list";
import { normalizeTodoKey } from "@/lib/todo";
import type { OrgSalesItem } from "@/types/db";
import { normalizeHireCheck, type HireCheck } from "@/lib/hire-check";
import {
  buildPostApplyEntries,
  isIssueOnlyDocDone,
  normalizePostApplyMailings,
  normalizePostApplyNotes,
  normalizePostApplyTasks,
  unmailedDocIds,
  type PostApplyEntry,
  type PostApplyMailing,
  type PostApplyTask,
  type PostApplyNotes,
} from "@/lib/post-apply";
import {
  type PrepAppType,
  evaluatePrepChecklist,
  prepProgressOf,
  type PrepChecklistMeta,
  type PrepProgress,
  type PrepDocStatus,
} from "@/lib/application-prep";

// TODO番号ごとの準備リスト1件分（メタ情報＋識別子＋追加項目）
export interface PrepChecklistRow extends PrepChecklistMeta {
  id: string;
  todo_no: string; // Notion 申請TODO番号（'' = 番号未設定の旧データ）
  joint_kind: string; // 単独申請か連名申請か（'' / 単独 / 連名。0105）
  joint_worker_id: string | null; // 連名相手の外国人
  joint_todo_no: string; // 連名相手のTODO番号
  joint_lead: string; // 連名申請の筆頭者（'' / 本人 / 相手。0111）
  sign_status: string; // 本人から署名をもらったかのステータス
  planned_app_on: string | null; // 申請予定日（健康診断書の有効チェックに使う。0112）
  updated_at: string; // 最終更新日時（前回の準備リストの見当を付けるのに使う）
  created_at: string; // 登録した日時（印紙代の所属機関ごとの自動設定の適用開始日と比べる）
  memo: string; // メモ（いま何を依頼していて何を待っているか。A4印刷のメモ欄にも出す。0160）
  post_apply_tasks: PostApplyTask[]; // 申請後に対応するタスク（0167）
  post_apply_mailings: PostApplyMailing[]; // 申請後に入管へ郵送した記録（0168）
  post_apply_notes: PostApplyNotes; // 申請後の郵送・タスクの項目ごとのメモ（0172）
  stamp_fee_payer: string; // 収入印紙代の負担（'' / 本人負担 / 会社負担 / 会社立替。0175）
  estimate_items: OrgSalesItem[] | null; // 見積書・許可後の請求の明細（null = 未登録で所属機関の売上明細を使う。0214）
  hire_check: HireCheck; // 所属機関への採用条件の確認（0218）
  print_marks: PrintMarks; // 必ず印刷する書類を印刷した日（0223）
  submission_marks: Record<string, SubmitMark>; // 提出書類一覧表の提出確認欄（有／無。0226）
  submission_past: Record<string, SubmissionPast>; // 提出書類一覧表の過去に提出した申請情報（0234）
}

// 必ず印刷する書類を印刷した日（YYYY-MM-DD）。roster = 支援責任者・支援担当者の名簿
export interface PrintMarks {
  roster?: string;
}

export function normalizePrintMarks(v: unknown): PrintMarks {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const r = v as Record<string, unknown>;
  return typeof r.roster === "string" && r.roster ? { roster: r.roster } : {};
}

// 保存されている明細（jsonb）を読む。配列でなければ未登録（null）
export function normalizeEstimateItems(v: unknown): OrgSalesItem[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      name: typeof r.name === "string" ? r.name : "",
      amount: typeof r.amount === "string" ? r.amount : typeof r.amount === "number" ? String(r.amount) : "",
    }));
}

// 外国人の準備リストを全件取得（更新が新しい順）。
// select("*") にして、0105未適用でも追加項目が undefined → 既定値で動くようにする
export async function listPrepChecklists(
  supabase: SupabaseClient,
  workerId: string,
): Promise<PrepChecklistRow[]> {
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .eq("worker_id", workerId)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return ((data as PrepChecklistRow[]) ?? []).map((r) => ({
    id: r.id,
    todo_no: r.todo_no ?? "",
    app_type: r.app_type ?? "",
    app_content: r.app_content ?? "",
    has_kokuho: r.has_kokuho ?? null,
    has_nenkin: r.has_nenkin ?? null,
    target_reiwa: r.target_reiwa ?? null,
    kenshin_items_ok: r.kenshin_items_ok ?? false,
    tantou: r.tantou ?? "",
    cert_pattern: r.cert_pattern ?? "",
    joint_kind: r.joint_kind ?? "",
    joint_worker_id: r.joint_worker_id ?? null,
    joint_todo_no: r.joint_todo_no ?? "",
    joint_lead: r.joint_lead ?? "",
    sign_status: r.sign_status ?? "",
    planned_app_on: r.planned_app_on ?? null,
    updated_at: r.updated_at ?? "",
    created_at: r.created_at ?? "",
    memo: r.memo ?? "",
    post_apply_tasks: normalizePostApplyTasks(r.post_apply_tasks),
    post_apply_mailings: normalizePostApplyMailings(r.post_apply_mailings),
    post_apply_notes: normalizePostApplyNotes(r.post_apply_notes),
    stamp_fee_payer: r.stamp_fee_payer ?? "",
    estimate_items: normalizeEstimateItems((r as { estimate_items?: unknown }).estimate_items),
    hire_check: normalizeHireCheck((r as { hire_check?: unknown }).hire_check),
    print_marks: normalizePrintMarks((r as { print_marks?: unknown }).print_marks),
    submission_marks: normalizeSubmissionMarks((r as { submission_marks?: unknown }).submission_marks),
    submission_past: normalizeSubmissionPast((r as { submission_past?: unknown }).submission_past),
  }));
}

// 見積書のリンクを出すための、全員分の準備リストの要点（外国人ID → 新しい順）。
// 請求書作成の名簿で1人ずつ読まずに済むよう、まとめて取る
export interface PrepChecklistBrief {
  worker_id: string;
  todo_no: string;
  app_content: string;
  app_type: "" | PrepAppType;
  stamp_fee_payer: string;
  updated_at: string;
  planned_app_on: string | null;
  estimate_items: OrgSalesItem[] | null; // 0214 未適用なら null
}

export async function listPrepChecklistBriefs(
  supabase: SupabaseClient,
): Promise<Record<string, PrepChecklistBrief[]>> {
  const base = "worker_id, todo_no, app_content, app_type, stamp_fee_payer, updated_at, planned_app_on";
  // 1回で読める行数には上限（1000行）があるため、ページに分けて全件読む（2026-12-06）。
  // 上限で切れると、古い準備リストの印紙代の負担が請求書作成で「未設定」に見えていた
  const PAGE = 1000;
  const readAll = async (cols: string) => {
    const rows: Partial<PrepChecklistBrief>[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("application_prep_checklists")
        .select(cols)
        .order("updated_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) return { rows, error };
      const page = (data as unknown as Partial<PrepChecklistBrief>[] | null) ?? [];
      rows.push(...page);
      if (page.length < PAGE) return { rows, error: null };
    }
  };
  // 0214（明細の登録）が未適用でも、ほかの項目は読めるようにする
  const first = await readAll(`${base}, estimate_items`);
  const { rows: data, error } = first.error ? await readAll(base) : first;
  if (error) throw error;
  const map: Record<string, PrepChecklistBrief[]> = {};
  for (const r of data) {
    if (!r.worker_id) continue;
    (map[r.worker_id] ??= []).push({
      worker_id: r.worker_id,
      todo_no: r.todo_no ?? "",
      app_content: r.app_content ?? "",
      app_type: (r.app_type ?? "") as "" | PrepAppType,
      stamp_fee_payer: r.stamp_fee_payer ?? "",
      updated_at: r.updated_at ?? "",
      planned_app_on: r.planned_app_on ?? null,
      estimate_items: normalizeEstimateItems((r as { estimate_items?: unknown }).estimate_items),
    });
  }
  return map;
}

// この外国人を連名相手として設定している準備リスト（相手側からのリンク）。
// どちらの申請準備TODOからも「誰と連名で筆頭者が誰か」が分かるようにする
export interface JointLinkFrom {
  worker_id: string; // 設定した側（相手）の外国人
  worker_name: string;
  todo_no: string; // 相手のTODO番号
  joint_todo_no: string; // こちら（この外国人）のTODO番号として登録された番号
  joint_lead: string; // 筆頭者（'' / 本人=相手側が筆頭 / 相手=この外国人が筆頭）
}

export async function listJointLinksTo(
  supabase: SupabaseClient,
  workerId: string,
): Promise<JointLinkFrom[]> {
  // 0111未適用でも動くよう select("*") で読み、無い列は空として扱う
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .eq("joint_worker_id", workerId);
  if (error) throw error;
  const rows = ((data as PrepChecklistRow[]) ?? []).filter((r) => (r.joint_kind ?? "") === "連名");
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.map((r) => (r as unknown as { worker_id: string }).worker_id))];
  const { data: ws } = await supabase.from("workers").select("id, name").in("id", ids);
  const nameById = new Map(
    (((ws as { id: string; name: string }[] | null) ?? [])).map((w) => [w.id, w.name]),
  );
  return rows.map((r) => {
    const workerIdOfRow = (r as unknown as { worker_id: string }).worker_id;
    return {
      worker_id: workerIdOfRow,
      worker_name: nameById.get(workerIdOfRow) ?? "",
      todo_no: r.todo_no ?? "",
      joint_todo_no: r.joint_todo_no ?? "",
      joint_lead: r.joint_lead ?? "",
    };
  });
}

// 追加項目（単独/連名・連名相手・署名ステータス）の保存。0105_prep_checklist_extras.sql が必要
export async function updatePrepChecklistExtras(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<
    Pick<
      PrepChecklistRow,
      | "joint_kind"
      | "joint_worker_id"
      | "joint_todo_no"
      | "joint_lead"
      | "sign_status"
      | "planned_app_on"
      | "memo"
      | "post_apply_tasks"
      | "post_apply_mailings"
      | "post_apply_notes"
      | "stamp_fee_payer"
      | "estimate_items"
      | "hire_check"
      | "print_marks"
      | "submission_marks"
      | "submission_past"
    >
  >,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .update(patch)
    .eq("id", id);
  if (error) throw error;
}

// 準備リストのTODO番号を変更する（書類の準備状況はリストid紐付けのためそのまま残る）
export async function updatePrepChecklistTodoNo(
  supabase: SupabaseClient,
  id: string,
  todoNo: string,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .update({ todo_no: todoNo })
    .eq("id", id);
  if (error) throw error;
}

// TODO番号を指定して保存（同じ番号があれば更新、無ければ新規作成）
function withoutNullInsurance(meta: PrepChecklistMeta): Partial<PrepChecklistMeta> {
  const out: Partial<PrepChecklistMeta> = { ...meta };
  if (out.has_kokuho == null) delete out.has_kokuho;
  if (out.has_nenkin == null) delete out.has_nenkin;
  return out;
}

export async function upsertPrepChecklist(
  supabase: SupabaseClient,
  workerId: string,
  todoNo: string,
  meta: PrepChecklistMeta,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .upsert(
      // 未選択（null）の健康保険・年金は送らない（0246 未適用の環境では列が not null のため。
      // 新しいリストは列の既定値で始まり、すでにあるリストの値は変えない）
      { worker_id: workerId, todo_no: todoNo, ...withoutNullInsurance(meta) },
      { onConflict: "worker_id,todo_no" },
    );
  if (error) throw error;
}

// 担当者だけを保存する（そのTODO番号のリストが無ければ作成する）。
// 申請一覧「申請前＜入管提出！！＞」からのインライン編集用。他のメタ情報は変更しない
// 担当者（申請準備）の一覧。申請一覧を担当者で絞り込むのに使う。
// 担当者は「外国人 × 申請TODO番号」で持つため、その形の対応表で返す
// （キーは `${worker_id} ${todo_no}`。listPrepStatuses と同じ引き方）。
// 表示中のページに関わらず全件で絞れるよう、一覧をまとめて取る
export async function listPrepTantou(
  supabase: SupabaseClient,
): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("worker_id, todo_no, tantou, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const rows =
    (data as { worker_id: string; todo_no: string | null; tantou: string | null }[] | null) ?? [];
  const out: Record<string, string> = {};
  for (const r of rows) {
    const key = `${r.worker_id} ${r.todo_no ?? ""}`;
    if (out[key] === undefined) out[key] = r.tantou ?? "";
  }
  return out;
}

// 準備の内容（申請準備の詳細で選んだ申請種別）。キーは `${worker_id} ${todo_no}`（0121。未適用なら空）
export async function listPrepAppContents(
  supabase: SupabaseClient,
): Promise<Record<string, string>> {
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("worker_id, todo_no, app_content, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const rows =
    (data as { worker_id: string; todo_no: string | null; app_content: string | null }[] | null) ?? [];
  const out: Record<string, string> = {};
  for (const r of rows) {
    const key = `${r.worker_id} ${r.todo_no ?? ""}`;
    if (out[key] === undefined) out[key] = (r.app_content ?? "").trim();
  }
  return out;
}

export async function upsertPrepTantou(
  supabase: SupabaseClient,
  workerId: string,
  todoNo: string,
  tantou: string,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .upsert(
      { worker_id: workerId, todo_no: todoNo, tantou },
      { onConflict: "worker_id,todo_no" },
    );
  if (error) throw error;
}

// TODO番号の準備リストを削除する
export async function deletePrepChecklist(
  supabase: SupabaseClient,
  workerId: string,
  todoNo: string,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .delete()
    .eq("worker_id", workerId)
    .eq("todo_no", todoNo);
  if (error) throw error;
}

// ---- 書類ごとの準備状況（prep_doc_statuses） ----

export interface PrepDocStatusRow {
  id: string;
  checklist_id: string;
  doc_id: string;
  status: string; // 選択した準備状況（'' = 未選択）
  note: string; // 依頼先・理由書・メモ
  amount: string; // 金額（未納額など）
  date_on: string | null; // 受診日など
  tracking_out: string; // レターパック追跡番号（送付）
  tracking_back: string; // レターパック追跡番号（返信用）
  mail_after_apply: boolean; // 申請後に発行され次第、入管へ郵送する
  issue_no_mail: boolean; // 申請後に発行はするが、入管へは郵送しない（0174）
  attach_items: string; // 添付する資料項目（カンマ区切り。年金記録: 年金記録/免除申請書）
  memo: string; // 備考（0161）。書類ごとの自由なメモ。TODO ＞ 依頼中 の一覧の「詳細」と同じもの
  use_reiwa?: number | null; // 課税・納税証明書で対応する年度（令和年。0164。null は対象年度）
}

export type PrepDocStatusInput = Omit<PrepDocStatusRow, "id" | "checklist_id" | "doc_id">;

export const EMPTY_PREP_DOC_STATUS: PrepDocStatusInput = {
  status: "",
  note: "",
  amount: "",
  date_on: null,
  tracking_out: "",
  tracking_back: "",
  mail_after_apply: false,
  issue_no_mail: false,
  attach_items: "",
  memo: "",
};

// チェックリスト1件分の書類ステータスを全件取得
export async function listPrepDocStatuses(
  supabase: SupabaseClient,
  checklistId: string,
): Promise<PrepDocStatusRow[]> {
  const { data, error } = await supabase
    .from("prep_doc_statuses")
    .select("*")
    .eq("checklist_id", checklistId);
  if (error) throw error;
  return (data as PrepDocStatusRow[]) ?? [];
}

// 書類1件分のステータスを保存（無ければ作成）。
// 0174（issue_no_mail）・0161（memo）が未適用の環境では、その項目を外して保存し直す
// 書類の準備状況だけを変える（ほかの列はそのまま）。申請一覧の「発行できた」ボタン用
export async function setPrepDocStatusValue(
  supabase: SupabaseClient,
  checklistId: string,
  docId: string,
  status: string,
): Promise<void> {
  const { error } = await supabase
    .from("prep_doc_statuses")
    .update({ status })
    .eq("checklist_id", checklistId)
    .eq("doc_id", docId);
  if (error) throw error;
}

export async function upsertPrepDocStatus(
  supabase: SupabaseClient,
  checklistId: string,
  docId: string,
  input: PrepDocStatusInput,
): Promise<void> {
  const save = (row: Record<string, unknown>) =>
    supabase
      .from("prep_doc_statuses")
      .upsert({ checklist_id: checklistId, doc_id: docId, ...row }, { onConflict: "checklist_id,doc_id" });
  let row: Record<string, unknown> = { ...input };
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error } = await save(row);
    if (!error) return;
    const missing = ["issue_no_mail", "memo"].find((col) => col in row && isMissingColumnError(error, col));
    if (!missing) throw error;
    row = { ...row };
    delete row[missing];
  }
}

// その列がまだ無い（マイグレーション未適用）ことによるエラーか
function isMissingColumnError(error: { message?: string; code?: string } | null, column: string): boolean {
  if (!error) return false;
  return (error.message ?? "").includes(column);
}

// 申請後に入管へ郵送する書類（mail_after_apply）を外国人単位で取得。
// 申請詳細でのアラート表示用（TODO番号つき・入管へ郵送済みは除く）
export interface MailAfterApplyDoc {
  doc_id: string;
  todo_no: string;
}

// 外国人の申請後のタスク（済みでないもの・TODO番号つき）。申請詳細のアラート用。0167未適用なら空
export async function listOpenPostApplyTasks(
  supabase: SupabaseClient,
  workerId: string,
): Promise<{ todo_no: string; task: PostApplyTask }[]> {
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .eq("worker_id", workerId);
  if (error) throw error;
  return ((data as { todo_no: string | null; post_apply_tasks?: unknown }[]) ?? []).flatMap((c) =>
    normalizePostApplyTasks(c.post_apply_tasks)
      .filter((t) => !t.done)
      .map((task) => ({ todo_no: c.todo_no ?? "", task })),
  );
}

// この外国人の、入管へ郵送した記録（投函日・追跡番号・書類）。申請詳細で見返す用。
// 0168未適用でも読めるよう select("*")（記録は無しとして扱う）
export async function listPostApplyMailingsForWorker(
  supabase: SupabaseClient,
  workerId: string,
): Promise<{ todo_no: string; mailing: PostApplyMailing }[]> {
  const { data, error } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .eq("worker_id", workerId);
  if (error) throw error;
  return ((data as { todo_no: string | null; post_apply_mailings?: unknown }[]) ?? [])
    .flatMap((c) =>
      normalizePostApplyMailings(c.post_apply_mailings).map((mailing) => ({ todo_no: c.todo_no ?? "", mailing })),
    )
    .sort((a, b) => b.mailing.posted_on.localeCompare(a.mailing.posted_on));
}

export async function listMailAfterApplyDocs(
  supabase: SupabaseClient,
  workerId: string,
): Promise<MailAfterApplyDoc[]> {
  // 郵送した記録（0168）も見るので select("*")
  const { data: lists, error: listErr } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .eq("worker_id", workerId);
  if (listErr) throw listErr;
  const checklists =
    (lists as { id: string; todo_no: string | null; post_apply_mailings?: unknown }[]) ?? [];
  if (checklists.length === 0) return [];

  const { data, error } = await supabase
    .from("prep_doc_statuses")
    .select("doc_id, checklist_id")
    .in("checklist_id", checklists.map((c) => c.id))
    .eq("mail_after_apply", true);
  if (error) throw error;
  const todoById = new Map(checklists.map((c) => [c.id, c.todo_no ?? ""]));
  const mailingsById = new Map(checklists.map((c) => [c.id, normalizePostApplyMailings(c.post_apply_mailings)]));
  // 入管へ郵送した書類は除く（まだ郵送していないものだけをアラートに出す）
  return ((data as { doc_id: string; checklist_id: string }[]) ?? [])
    .filter((r) => unmailedDocIds([r.doc_id], mailingsById.get(r.checklist_id) ?? []).length > 0)
    .map((r) => ({
      doc_id: r.doc_id,
      todo_no: todoById.get(r.checklist_id) ?? "",
    }));
}

// ---- 必要書類がどれだけ揃ったか（申請準備のTODO一覧の「書類 ○%」） ----

// 外国人×TODO番号ごとの進捗。キーは `${worker_id} ${todo_no}`（listPrepTantou と同じ引き方）。
// 判定に使う材料（準備リスト・書類の準備状況・添付・顔写真・在留カード・パスポート）を
// まとめて取得して、チェックリストと同じ evaluatePrepChecklist で計算する。
// 材料の一部が読めなくても「揃っていない」として計算し、画面が止まらないようにする
export async function listPrepProgress(
  supabase: SupabaseClient,
  workerIds: string[],
): Promise<Record<string, PrepProgress>> {
  if (workerIds.length === 0) return {};

  // 準備リスト（0105以降の追加列が無くても動くよう select("*")）
  const { data: listData, error } = await supabase
    .from("application_prep_checklists")
    .select("*")
    .in("worker_id", workerIds)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  const lists =
    (listData as (PrepChecklistRow & { worker_id: string })[] | null) ?? [];
  if (lists.length === 0) return {};

  const itemsByList = await evaluatePrepItemsByList(supabase, lists);
  const out: Record<string, PrepProgress> = {};
  for (const l of lists) {
    const key = `${l.worker_id} ${l.todo_no ?? ""}`;
    // 同じ組み合わせが複数あるときは更新の新しい方を優先（並びが updated_at の降順のため先勝ち）
    if (out[key] === undefined) out[key] = prepProgressOf(itemsByList.get(l.id) ?? []);
  }
  return out;
}

// 準備リストごとに必要書類の状態（揃った／揃っていない）を計算する。
// 画面の「必要な書類の準備」と同じ判定（evaluatePrepChecklist）を、申請準備のTODOの進捗と
// 申請一覧の「申請後の郵送・タスク」（発行はするが郵送しない書類の発行済み判定）で共有する
export async function evaluatePrepItemsByList(
  supabase: SupabaseClient,
  lists: (PrepChecklistRow & { worker_id: string })[],
): Promise<Map<string, PrepDocStatus[]>> {
  const result = new Map<string, PrepDocStatus[]>();
  if (lists.length === 0) return result;
  const workerIds = [...new Set(lists.map((l) => l.worker_id))];

  const [docsRes, workersRes, cardsRes, passportsRes, statusRes] = await Promise.all([
    supabase
      .from("onboarding_documents")
      .select("worker_id, doc_key, storage_path")
      .in("worker_id", workerIds),
    supabase.from("workers").select("id, photo_path").in("id", workerIds),
    supabase
      .from("worker_documents")
      .select("worker_id")
      .eq("kind", "在留カード")
      .in("worker_id", workerIds),
    supabase.from("worker_passport_files").select("worker_id").in("worker_id", workerIds),
    // use_reiwa（0164）が未適用でも読めるよう * で取る
    supabase
      .from("prep_doc_statuses")
      .select("*")
      .in("checklist_id", lists.map((l) => l.id)),
  ]);

  // 外国人ごとの添付済みキー（storage_path があるものだけ）
  const filledByWorker = new Map<string, Set<string>>();
  for (const d of (docsRes.data as
    | { worker_id: string; doc_key: string; storage_path: string | null }[]
    | null) ?? []) {
    if (!d.storage_path) continue;
    const set = filledByWorker.get(d.worker_id) ?? new Set<string>();
    set.add(d.doc_key);
    filledByWorker.set(d.worker_id, set);
  }
  const photoByWorker = new Map(
    (((workersRes.data as { id: string; photo_path: string | null }[] | null) ?? [])).map((w) => [
      w.id,
      w.photo_path,
    ]),
  );
  const cardWorkers = new Set(
    (((cardsRes.data as { worker_id: string }[] | null) ?? [])).map((r) => r.worker_id),
  );
  const passportWorkers = new Set(
    (((passportsRes.data as { worker_id: string }[] | null) ?? [])).map((r) => r.worker_id),
  );
  // 準備リストごとの「書類ID → 選択中の準備状況」と「書類ID → 使う年度」
  const statusByList = new Map<string, Record<string, string>>();
  const yearByList = new Map<string, Record<string, number | null>>();
  for (const r of (statusRes.data as
    | { checklist_id: string; doc_id: string; status: string | null; use_reiwa?: number | null }[]
    | null) ?? []) {
    const cur = statusByList.get(r.checklist_id) ?? {};
    cur[r.doc_id] = r.status ?? "";
    statusByList.set(r.checklist_id, cur);
    const years = yearByList.get(r.checklist_id) ?? {};
    years[r.doc_id] = r.use_reiwa ?? null;
    yearByList.set(r.checklist_id, years);
  }

  for (const l of lists) {
    const filledDocKeys = filledByWorker.get(l.worker_id) ?? new Set<string>();
    const meta: PrepChecklistMeta = {
      app_type: l.app_type ?? "",
      app_content: l.app_content ?? "",
      has_kokuho: l.has_kokuho ?? false,
      has_nenkin: l.has_nenkin ?? false,
      target_reiwa: l.target_reiwa ?? null,
      kenshin_items_ok: l.kenshin_items_ok ?? false,
      tantou: l.tantou ?? "",
      cert_pattern: l.cert_pattern ?? "",
    };
    const { items } = evaluatePrepChecklist(
      meta,
      {
        filledDocKeys,
        photoPath: photoByWorker.get(l.worker_id) ?? null,
        healthComplete: filledDocKeys.has("kenshin"),
        hasResidenceCard: cardWorkers.has(l.worker_id),
        hasPassportFile: passportWorkers.has(l.worker_id),
        yearOverrides: yearByList.get(l.id) ?? {},
      },
      statusByList.get(l.id) ?? {},
    );
    result.set(l.id, items);
  }
  return result;
}

// 申請準備に追加したときに、選んだ準備の内容（只今の状況）を
// そのTODO番号の準備リストの「申請種別」に入れる（0121）。
// 必要書類のチェックリストを決める app_type も、内容から自動で決まる。
export async function upsertPrepAppContent(
  supabase: SupabaseClient,
  workerId: string,
  todoNo: string,
  appContent: string,
  appType: string,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .upsert(
      { worker_id: workerId, todo_no: todoNo, app_content: appContent, app_type: appType },
      { onConflict: "worker_id,todo_no" },
    );
  if (error) throw error;
}

// ---- 申請後の郵送・タスク（申請一覧の「申請後の郵送・タスク」タブ） ----

// 郵送する書類（mail_after_apply）・発行だけする書類（issue_no_mail）か
// タスクがある準備リストを、全員ぶんまとめて取得
export async function listPostApplyEntries(supabase: SupabaseClient): Promise<PostApplyEntry[]> {
  const [{ data: docs, error: docErr }, { data: lists, error: listErr }] = await Promise.all([
    // 0174（issue_no_mail）が未適用の環境では列が無いので、読めなければ郵送分だけにする
    supabase
      .from("prep_doc_statuses")
      .select("checklist_id, doc_id, status, mail_after_apply, issue_no_mail")
      .or("mail_after_apply.eq.true,issue_no_mail.eq.true")
      .then((r) =>
        r.error
          ? supabase
              .from("prep_doc_statuses")
              .select("checklist_id, doc_id, status, mail_after_apply")
              .eq("mail_after_apply", true)
          : r,
      ),
    // 0167未適用でも読めるよう select("*")（タスクは無しとして扱う）
    supabase.from("application_prep_checklists").select("*"),
  ]);
  if (docErr) throw docErr;
  if (listErr) throw listErr;
  const checklists =
    (lists as {
      id: string;
      worker_id: string;
      todo_no: string | null;
      post_apply_tasks?: unknown;
      post_apply_mailings?: unknown;
      post_apply_notes?: unknown;
    }[]) ?? [];
  type DocRow = {
    checklist_id: string;
    doc_id: string;
    status?: string | null;
    mail_after_apply?: boolean | null;
    issue_no_mail?: boolean | null;
  };
  const docRows = (docs as DocRow[]) ?? [];
  const mailDocs = docRows.filter((d) => d.mail_after_apply);
  // 発行はするが郵送しない書類。必要な書類の準備で「揃った」（添付あり・完了の選択肢・対象外）なら
  // 「発行できた」とみなす（画面の判定と同じにするため、該当する準備リストだけ書類の状態を計算する）
  const issueRows = docRows.filter((d) => d.issue_no_mail && !d.mail_after_apply);
  const issueListIds = new Set(issueRows.map((d) => d.checklist_id));
  const itemsByList = await evaluatePrepItemsByList(
    supabase,
    (checklists as (PrepChecklistRow & { worker_id: string })[]).filter((c) => issueListIds.has(c.id)),
  ).catch(() => new Map<string, PrepDocStatus[]>());
  const satisfiedByList = new Map<string, Set<string>>();
  for (const [id, items] of itemsByList) {
    satisfiedByList.set(id, new Set(items.filter((i) => i.satisfied).map((i) => i.def.id)));
  }
  const issueOnlyDocs = issueRows.map((d) => ({
    checklist_id: d.checklist_id,
    doc_id: d.doc_id,
    done: isIssueOnlyDocDone(d.doc_id, d.status ?? "", satisfiedByList.get(d.checklist_id) ?? null),
    status: d.status ?? "",
  }));
  // 残りがある準備リストに加えて、入管へ郵送した記録がある準備リストも取る
  // （全部郵送し終わった人の投函日・追跡番号を「入管へ郵送した記録」で見返せるように）
  const wanted = checklists.filter(
    (c) =>
      unmailedDocIds(
        mailDocs.filter((d) => d.checklist_id === c.id).map((d) => d.doc_id),
        normalizePostApplyMailings(c.post_apply_mailings),
      ).length > 0 ||
      issueOnlyDocs.some((d) => d.checklist_id === c.id && !d.done) ||
      normalizePostApplyTasks(c.post_apply_tasks).some((t) => !t.done) ||
      normalizePostApplyMailings(c.post_apply_mailings).length > 0,
  );
  const workerIds = [...new Set(wanted.map((c) => c.worker_id))];
  const nameById = new Map<string, string>();
  if (workerIds.length > 0) {
    const { data: ws } = await supabase.from("workers").select("id, name").in("id", workerIds);
    for (const w of (ws as { id: string; name: string }[] | null) ?? []) nameById.set(w.id, w.name);
  }
  return buildPostApplyEntries(wanted, mailDocs, nameById, issueOnlyDocs);
}

// 入管へ郵送した記録を保存（0168_prep_post_apply_mailings.sql が必要）
export async function savePostApplyMailings(
  supabase: SupabaseClient,
  checklistId: string,
  mailings: PostApplyMailing[],
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .update({ post_apply_mailings: mailings })
    .eq("id", checklistId);
  if (error) throw error;
}

// 準備リストのタスクを保存（0167_prep_post_apply_tasks.sql が必要）
export async function savePostApplyTasks(
  supabase: SupabaseClient,
  checklistId: string,
  tasks: PostApplyTask[],
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .update({ post_apply_tasks: tasks })
    .eq("id", checklistId);
  if (error) throw error;
}

// 申請後の郵送・タスクの項目ごとのメモを保存（0172_prep_post_apply_notes.sql が必要）
export async function savePostApplyNotes(
  supabase: SupabaseClient,
  checklistId: string,
  notes: PostApplyNotes,
): Promise<void> {
  const { error } = await supabase
    .from("application_prep_checklists")
    .update({ post_apply_notes: notes })
    .eq("id", checklistId);
  if (error) throw error;
}

// 申請一覧の「申請登録へ進む」で申請登録の画面に転記する、申請準備の内容。
// 申請TODO番号（外国人の residence_renewal_todo）の準備リストとTODOを優先し、無ければいちばん新しいものを使う
export interface PrepForApplication {
  appContent: string; // 申請種別（準備の内容）
  agentName: string; // 申請取次士（申請準備のTODO）
  selfApply: boolean; // 本人申請でするか（申請準備のTODO）
}

export async function fetchPrepForApplication(
  supabase: SupabaseClient,
  workerId: string,
  todoNo: string,
): Promise<PrepForApplication> {
  const key = normalizeTodoKey(todoNo);
  const [lists, { data: todos }] = await Promise.all([
    listPrepChecklists(supabase, workerId).catch(() => [] as PrepChecklistRow[]),
    supabase
      .from("todos")
      .select("todo_no, agent_name, self_apply, deleted_at, created_at")
      .eq("worker_id", workerId)
      .eq("kind", "申請準備")
      .order("created_at", { ascending: false }),
  ]);
  const list = (key && lists.find((l) => normalizeTodoKey(l.todo_no) === key)) || lists[0];
  type T = { todo_no: string; agent_name?: string; self_apply?: boolean; deleted_at: string | null };
  const alive = ((todos as T[] | null) ?? []).filter((t) => !t.deleted_at);
  const todo = (key && alive.find((t) => normalizeTodoKey(t.todo_no) === key)) || alive[0];
  return {
    appContent: list?.app_content ?? "",
    agentName: todo?.agent_name ?? "",
    selfApply: todo?.self_apply ?? false,
  };
}

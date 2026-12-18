import type { Application } from "@/types/application";
import type { WorkerWithOrg } from "@/lib/supabase/queries/workers";
import { addMonths } from "@/lib/worker-alerts";
import { isPrepListTarget } from "@/lib/renewal-placeholders";
import { normalizeTodoKey } from "@/lib/todo";

// 在留期限まで何か月以内の人を「出ていなければおかしい」として確認するか
export const RENEWAL_GAP_MONTHS = 3;

type GapWorker = Pick<
  WorkerWithOrg,
  | "id"
  | "name"
  | "status"
  | "residence_expiry_date"
  | "residence_renewal_status"
  | "residence_renewal_todo"
  | "application_prep_kind"
>;

// 更新準備の一覧に出す人か（RenewalPrepClient の表示対象と同じ判定。期限の「いつまで」は limit）
export function isRenewalPrepTarget(w: GapWorker, underReview: Set<string>, limit: string): boolean {
  return (
    w.status !== "退職" &&
    w.status !== "キャンセル" &&
    w.application_prep_kind !== "新規" &&
    !!w.residence_expiry_date &&
    w.residence_expiry_date <= limit &&
    !underReview.has(w.id) &&
    !(w.residence_renewal_todo ?? "").trim() &&
    (w.residence_renewal_status === "" || w.residence_renewal_status === "準備中")
  );
}

export interface RenewalGap {
  workerId: string;
  name: string;
  expiry: string;
  reasons: string[];
  // 前回の準備の記録（対応状況・TODO番号・新規）を消せば更新準備に出せるか
  resettable: boolean;
}

// 在留期限まで3か月以内（または超過）で、退職・キャンセルになっていないのに
// 「更新準備」にも「申請準備（準備中）」にも出ていない人と、その理由。
// すでに入管へ申請して審査中・在留カード受け取り待ちの人（申請の記録、または対応状況「審査中」）は出さない
export function renewalPrepGaps(
  workers: GapWorker[],
  stuck: Pick<Application, "id" | "workerId" | "status" | "applicationContent" | "applicationDate">[],
  today: string,
  months: number = RENEWAL_GAP_MONTHS,
  // 退職の記録があり、退職予定（退職日がまだ先、または未定）の人。更新準備のTODOを作らないことがあるので出さない
  leavingPlanned: Set<string> = new Set(),
): RenewalGap[] {
  const limit = addMonths(today, months);
  const stuckBy = new Map<string, (typeof stuck)[number]>();
  for (const a of stuck) if (a.workerId && !stuckBy.has(a.workerId)) stuckBy.set(a.workerId, a);
  const underReview = new Set(stuckBy.keys());

  const out: RenewalGap[] = [];
  for (const w of workers) {
    if (w.status === "退職" || w.status === "キャンセル") continue;
    if (!w.residence_expiry_date || w.residence_expiry_date > limit) continue;
    if (isRenewalPrepTarget(w, underReview, limit)) continue;
    if (isPrepListTarget(w, today)) continue;

    // すでに入管へ申請して審査中（在留カード受け取り待ちを含む）の人は、準備は済んでいるので出さない
    if (stuckBy.has(w.id)) continue;
    if (leavingPlanned.has(w.id)) continue;
    const st = w.residence_renewal_status;
    if (st === "審査中") continue;

    const reasons: string[] = [];
    if (st === "転職先にて対応中" || st === "他登録支援機関にて対応中" || st === "本人（行政書士）にて対応" || st === "帰国") {
      reasons.push(
        `在留更新の対応状況が「${st}」になっています。弊社で準備しないなら、退職の随時報告書を作って在籍状況を「退職」にしてください。`,
      );
    } else if (st === "準備中") {
      reasons.push("対応状況は「準備中」ですが、在留期限が過ぎているなどで申請準備の一覧に出ていません。");
    }
    if (w.application_prep_kind === "新規") {
      reasons.push("申請準備の種類が「新規」のままです（前回の新規の準備の記録が残っています）。");
    }
    const todo = (w.residence_renewal_todo ?? "").trim();
    if (todo && st !== "準備中") {
      reasons.push(`申請TODO番号「${todo}」が入ったままです（前回のTODO番号が残っている可能性があります）。`);
    }
    if (reasons.length === 0) reasons.push("理由がわかりません。外国人詳細の在留更新の欄を確認してください。");

    out.push({
      workerId: w.id,
      name: w.name,
      expiry: w.residence_expiry_date,
      reasons,
      resettable:
        st !== "転職先にて対応中" &&
        st !== "他登録支援機関にて対応中" &&
        st !== "本人（行政書士）にて対応" &&
        st !== "帰国",
    });
  }
  return out.sort((a, b) => a.expiry.localeCompare(b.expiry));
}

// 「更新準備に出す」ボタンで消す前回の準備の記録（申請の許可を記録したときと同じ）
export const RENEWAL_RESET_PATCH = {
  residence_renewal_status: "" as const,
  residence_renewal_todo: "",
  application_prep_kind: "" as const,
};

// ---- 完了したTODOの番号が外国人詳細に残っている人 ----
// TODOを「完了」にしても、外国人詳細の申請TODO番号・対応状況・申請準備の種類は残る。
// そのままだと「もう準備に入っている人」とみなされて、次の更新の準備（更新準備）に出てこない。

interface PrepTodoLike {
  todo_no: string;
  kind?: string;
  status: string;
  deleted_at?: string | null;
  created_at?: string;
}

// 外国人詳細に入っている申請TODO番号が、終わった（または削除した）申請準備のTODOを指している人のID。
// isDone(TODO, 外国人ID) でそのTODOが終わっているかを決める（「入管へ申請！！」は、
// 入管へ提出して申請の記録ができるまでは終わっていない扱いにするため、外国人IDも渡す）
export function workersWithFinishedTodo(
  workers: Pick<WorkerWithOrg, "id" | "residence_renewal_todo">[],
  todos: PrepTodoLike[],
  isDone: (todo: PrepTodoLike, workerId: string) => boolean,
): Set<string> {
  const byKey = new Map<string, PrepTodoLike[]>();
  for (const t of todos) {
    if (t.kind && t.kind !== "申請準備") continue;
    const key = normalizeTodoKey(t.todo_no ?? "");
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), t]);
  }
  const out = new Set<string>();
  for (const w of workers) {
    const key = normalizeTodoKey(w.residence_renewal_todo ?? "");
    const list = key ? byKey.get(key) : undefined;
    if (!list || list.length === 0) continue;
    // 同じ番号でまだ終わっていないTODOがあるなら、準備の途中とみなす
    if (list.every((t) => !!t.deleted_at || isDone(t, w.id))) out.add(w.id);
  }
  return out;
}

// 申請準備のTODOが終わっているか（更新準備で、前回のTODO番号を無いものとして扱ってよいか）。
//  ・ステータスが「完了」の区分でなければ、終わっていない
//  ・「入管へ申請！！」は完了の区分だが、入管へ提出するまでは申請前＜入管提出！！＞に出る段階。
//    TODOを作った日以降の申請日の入管申請の記録があるときだけ、終わったとみなす
//  ・それ以外の完了の区分は、終わっている
export function isPrepTodoFinished(
  todo: { status: string; created_at?: string },
  stageIsDone: boolean,
  isImmigrationApplied: boolean,
  applicationDates: string[], // その外国人の入管申請の記録の申請日
): boolean {
  if (!stageIsDone) return false;
  if (!isImmigrationApplied) return true;
  const created = (todo.created_at ?? "").slice(0, 10);
  return applicationDates.some((d) => !!d && d >= created);
}

// 終わったTODOの記録を除いた外国人（更新準備の判定・カードの初期値に使う。保存はしない）。
// 弊社で準備しない「転職先」「他登録支援機関」「帰国」と「審査中」はそのまま残す
export function withoutFinishedPrep<
  T extends Pick<WorkerWithOrg, "residence_renewal_status" | "residence_renewal_todo" | "application_prep_kind">,
>(w: T): T {
  const keep =
    w.residence_renewal_status === "転職先にて対応中" ||
    w.residence_renewal_status === "他登録支援機関にて対応中" ||
    w.residence_renewal_status === "本人（行政書士）にて対応" ||
    w.residence_renewal_status === "帰国" ||
    w.residence_renewal_status === "審査中";
  return {
    ...w,
    residence_renewal_todo: "",
    application_prep_kind: "",
    residence_renewal_status: keep ? w.residence_renewal_status : "",
  };
}

// ---- 「対応済み」にした人（アラートから外す）----
// app_settings（key = renewal_gap_ok）に { [外国人ID]: { expiry, on } } で保存する（全員で共有。マイグレーション不要）。
// 対応済みにしたときの在留期限を覚えておき、在留期限が変わったら（新しい在留カード）またアラートに出す
export const RENEWAL_GAP_OK_KEY = "renewal_gap_ok";

export interface RenewalGapOk {
  expiry: string; // 対応済みにしたときの在留期限
  on: string; // 対応済みにした日
}
export type RenewalGapOkMap = Record<string, RenewalGapOk>;

export function normalizeGapOk(v: unknown): RenewalGapOkMap {
  const out: RenewalGapOkMap = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [id, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    if (typeof r.expiry !== "string" || !r.expiry) continue;
    out[id] = { expiry: r.expiry, on: typeof r.on === "string" ? r.on : "" };
  }
  return out;
}

// 対応済みにした人か（対応済みにしたときと在留期限が同じときだけ）
export function isGapDismissed(map: RenewalGapOkMap, gap: Pick<RenewalGap, "workerId" | "expiry">): boolean {
  return map[gap.workerId]?.expiry === gap.expiry;
}

// アラートに出す人と、対応済みにした人に分ける
export function splitDismissedGaps(
  gaps: RenewalGap[],
  map: RenewalGapOkMap,
): { active: RenewalGap[]; dismissed: (RenewalGap & { okOn: string })[] } {
  const active: RenewalGap[] = [];
  const dismissed: (RenewalGap & { okOn: string })[] = [];
  for (const g of gaps) {
    if (isGapDismissed(map, g)) dismissed.push({ ...g, okOn: map[g.workerId].on });
    else active.push(g);
  }
  return { active, dismissed };
}

// 退職の記録のうち、退職予定（退職日がまだ来ていない、または未定）の人のID
export function plannedLeavingWorkerIds(
  rows: { worker_id: string | null; leaving_on: string | null }[],
  today: string,
): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (!r.worker_id) continue;
    if (!r.leaving_on || r.leaving_on >= today) out.add(r.worker_id);
  }
  return out;
}

// 支援委託終了の随時報告書の記録があり、支援区分が「支援対象外」になっている人のID
// （支援委託を終えた人。弊社で更新の準備をしないので、更新準備の対象外にする）
export function supportEndedWorkerIds(
  workers: Pick<WorkerWithOrg, "id" | "support">[],
  supportEnds: { worker_id: string | null }[],
): Set<string> {
  const ended = new Set(supportEnds.map((r) => r.worker_id).filter((id): id is string => !!id));
  return new Set(workers.filter((w) => w.support === "支援対象外" && ended.has(w.id)).map((w) => w.id));
}

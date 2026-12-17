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
  // 申請の状態を進め忘れている申請（開いて直してもらう）
  applicationId: string | null;
}

// 在留期限まで3か月以内（または超過）で、退職・キャンセルになっていないのに
// 「更新準備」にも「申請準備（準備中）」にも出ていない人と、その理由
export function renewalPrepGaps(
  workers: GapWorker[],
  stuck: Pick<Application, "id" | "workerId" | "status" | "applicationContent" | "applicationDate">[],
  today: string,
  months: number = RENEWAL_GAP_MONTHS,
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

    const reasons: string[] = [];
    const app = stuckBy.get(w.id);
    if (app) {
      const what = [app.applicationContent, app.applicationDate ? `申請日 ${app.applicationDate}` : ""]
        .filter(Boolean)
        .join("・");
      reasons.push(
        `入管申請の記録${what ? `（${what}）` : ""}が「${app.status}」のままです。結果が出ていれば、申請の状態を「在留カード受領」まで進めてください。`,
      );
    }
    const st = w.residence_renewal_status;
    if (st === "審査中") {
      reasons.push("在留更新の対応状況が「審査中」のままです（前回の申請のときの状態が残っている可能性があります）。");
    } else if (st === "転職先にて対応中" || st === "他登録支援機関にて対応中" || st === "帰国") {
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
        !app && st !== "転職先にて対応中" && st !== "他登録支援機関にて対応中" && st !== "帰国",
      applicationId: app?.id ?? null,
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
}

// 外国人詳細に入っている申請TODO番号が、完了（または削除）した申請準備のTODOを指している人のID
export function workersWithFinishedTodo(
  workers: Pick<WorkerWithOrg, "id" | "residence_renewal_todo">[],
  todos: PrepTodoLike[],
  isDone: (status: string) => boolean,
): Set<string> {
  const finished = new Set<string>();
  const open = new Set<string>();
  for (const t of todos) {
    if (t.kind && t.kind !== "申請準備") continue;
    const key = normalizeTodoKey(t.todo_no ?? "");
    if (!key) continue;
    if (t.deleted_at || isDone(t.status)) finished.add(key);
    else open.add(key);
  }
  const out = new Set<string>();
  for (const w of workers) {
    const key = normalizeTodoKey(w.residence_renewal_todo ?? "");
    // 同じ番号でまだ終わっていないTODOがあるなら、準備の途中とみなす
    if (key && finished.has(key) && !open.has(key)) out.add(w.id);
  }
  return out;
}

// 終わったTODOの記録を除いた外国人（更新準備の判定・カードの初期値に使う。保存はしない）。
// 弊社で準備しない「転職先」「他登録支援機関」「帰国」と「審査中」はそのまま残す
export function withoutFinishedPrep<
  T extends Pick<WorkerWithOrg, "residence_renewal_status" | "residence_renewal_todo" | "application_prep_kind">,
>(w: T): T {
  const keep =
    w.residence_renewal_status === "転職先にて対応中" ||
    w.residence_renewal_status === "他登録支援機関にて対応中" ||
    w.residence_renewal_status === "帰国" ||
    w.residence_renewal_status === "審査中";
  return {
    ...w,
    residence_renewal_todo: "",
    application_prep_kind: "",
    residence_renewal_status: keep ? w.residence_renewal_status : "",
  };
}

import type { Application } from "@/types/application";
import type { WorkerWithOrg } from "@/lib/supabase/queries/workers";
import { isImmigrationAppliedStatus, normalizeTodoKey } from "@/lib/todo";
import { underReviewWorkerIds } from "@/lib/renewal-filter";

// 申請準備のTODOが「入管へ申請！！」になっていて、まだ申請登録をしていない人を探す。
// この人たちは、在留期限が4か月より先でも、外国人情報の対応状況が「準備中」になっていなくても、
// 申請一覧の「申請前＜入管提出！！＞」に出す（出ないと申請登録に進めないため）。

type ReadyTodo = {
  todo_no: string;
  kind: string;
  worker_id: string | null;
  status: string;
  created_at: string;
  deleted_at?: string | null;
};
type ReadyWorker = Pick<
  WorkerWithOrg,
  | "id"
  | "status"
  | "residence_permit_date"
  | "residence_renewal_status"
  | "residence_renewal_todo"
>;
type ReadyApp = Pick<Application, "workerId" | "status" | "applicationDate">;

// 弊社で申請しない人・すでに審査中としている人の対応状況（ステータスより優先して出さない）
const NOT_OURS = ["審査中", "転職先にて対応中", "他登録支援機関にて対応中", "本人（行政書士）にて対応", "帰国"];

// そのTODOの申請がもう済んでいるか。TODOを作った日以降の申請の記録か、許可年月日があれば済み
export function prepTodoFiled(todo: ReadyTodo, worker: ReadyWorker, applications: ReadyApp[]): boolean {
  const created = (todo.created_at ?? "").slice(0, 10);
  if ((worker.residence_permit_date ?? "") >= created && worker.residence_permit_date) return true;
  return applications.some(
    (a) => a.workerId === worker.id && a.status !== "申請前" && !!a.applicationDate && a.applicationDate >= created,
  );
}

// 「入管へ申請！！」で、まだ申請登録をしていない今の申請準備のTODO（無ければ null）。
// 前の申請のTODOが「入管へ申請！！」のまま残っていても、外国人情報の申請TODO番号のTODOより古ければ見ない
export function submitReadyTodo<T extends ReadyTodo>(
  worker: ReadyWorker,
  todos: T[],
  applications: ReadyApp[],
): T | null {
  const own = todos.filter((t) => t.kind === "申請準備" && !t.deleted_at && t.worker_id === worker.id);
  const key = normalizeTodoKey(worker.residence_renewal_todo ?? "");
  const current = key ? own.find((t) => normalizeTodoKey(t.todo_no) === key) : undefined;
  const newest = own.reduce<T | null>((m, t) => (!m || t.created_at > m.created_at ? t : m), null);
  // 今の番号のTODO。番号が空・見つからない・もう申請済みなら、いちばん新しいTODO
  const target =
    current && !(isImmigrationAppliedStatus(current.status) && prepTodoFiled(current, worker, applications))
      ? current
      : newest;
  if (!target || !isImmigrationAppliedStatus(target.status)) return null;
  return prepTodoFiled(target, worker, applications) ? null : target;
}

// ステータスを優先して申請一覧に出す外国人のID
export function submitReadyWorkerIds(
  workers: ReadyWorker[],
  todos: ReadyTodo[],
  applications: ReadyApp[],
): Set<string> {
  const byWorker = new Map<string, ReadyTodo[]>();
  for (const t of todos) if (t.worker_id) byWorker.set(t.worker_id, [...(byWorker.get(t.worker_id) ?? []), t]);
  const out = new Set<string>();
  for (const w of workers) {
    if (w.status === "退職" || w.status === "キャンセル" || NOT_OURS.includes(w.residence_renewal_status)) continue;
    const own = byWorker.get(w.id);
    if (own && submitReadyTodo(w, own, applications)) out.add(w.id);
  }
  return out;
}

export type SubmitListState =
  | { kind: "none" } // 「入管へ申請！！」ではない、または申請登録が済んでいる
  | { kind: "listed" } // 申請一覧に出ている
  | { kind: "hidden"; reason: string }; // 出ていない（理由）

// 申請準備の画面で「申請一覧に出ているか・出ていないならなぜか」を知らせる。
// todo はその画面で開いている申請準備のTODO
export function submitListState(
  worker: ReadyWorker,
  todo: ReadyTodo | null,
  todos: ReadyTodo[],
  applications: Application[],
): SubmitListState {
  if (!todo || !isImmigrationAppliedStatus(todo.status) || prepTodoFiled(todo, worker, applications))
    return { kind: "none" };
  if (worker.status === "退職" || worker.status === "キャンセル")
    return { kind: "hidden", reason: `外国人情報の在籍状況が「${worker.status}」になっています。` };
  if (NOT_OURS.includes(worker.residence_renewal_status))
    return {
      kind: "hidden",
      reason: `外国人情報の在留更新の対応状況が「${worker.residence_renewal_status}」になっています。`,
    };
  if (applications.some((a) => a.status === "申請前")) return { kind: "listed" };
  if (underReviewWorkerIds(applications, [worker]).length > 0)
    return { kind: "hidden", reason: "前の申請が、審査中または在留カードの受け取り待ちのまま残っています。" };
  // 別の番号のTODOとしてでも出ていれば、申請一覧から申請登録に進める
  if (submitReadyTodo(worker, todos, applications)) return { kind: "listed" };
  const no = (worker.residence_renewal_todo ?? "").trim();
  return {
    kind: "hidden",
    reason: no
      ? `外国人情報の申請TODO番号が「${no}」のため、そちらを今の準備とみなしています。`
      : "この人には、もっと新しい申請準備のTODOがあり、そちらを今の準備とみなしています。",
  };
}

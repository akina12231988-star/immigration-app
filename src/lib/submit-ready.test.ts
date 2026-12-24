import { describe, expect, it } from "vitest";
import { submitListState, submitReadyWorkerIds } from "./submit-ready";
import { buildRenewalPlaceholders } from "./renewal-placeholders";
import type { WorkerWithOrg } from "@/lib/supabase/queries/workers";
import type { Application } from "@/types/application";

const TODAY = "2026-12-24";
// 在留資格の変更で、在留期限はまだ先。対応状況も番号も空
const worker = (over: Partial<WorkerWithOrg> = {}) =>
  ({
    id: "w1",
    name: "SAMPLE",
    status: "在籍中",
    residence_permit_date: "2025-10-01",
    residence_expiry_date: "2027-10-01",
    residence_renewal_status: "",
    residence_renewal_todo: "",
    application_prep_kind: "",
    ...over,
  }) as WorkerWithOrg;
const todo = (over = {}) => ({
  todo_no: "TODO-2241",
  kind: "申請準備",
  worker_id: "w1",
  status: "入管へ申請！！",
  created_at: "2026-11-20T00:00:00Z",
  deleted_at: null,
  ...over,
});
const app = (over: Partial<Application>) =>
  ({ id: "a1", workerId: "w1", status: "申請済", applicationDate: "2026-12-01", ...over }) as Application;
const listed = (w: WorkerWithOrg, todos: ReturnType<typeof todo>[], apps: Application[] = []) =>
  buildRenewalPlaceholders([w], apps, TODAY, undefined, submitReadyWorkerIds([w], todos, apps)).length;

describe("「入管へ申請！！」で申請登録がまだの人", () => {
  it("在留期限が先・対応状況や番号が空でも申請一覧に出す", () => {
    expect(listed(worker(), [todo()])).toBe(1);
    expect(listed(worker({ residence_renewal_status: "準備中", residence_renewal_todo: "2241" }), [todo()])).toBe(1);
  });
  it("まだ「入管へ申請！！」でなければ出さない", () => {
    expect(listed(worker(), [todo({ status: "未着手" })])).toBe(0);
  });
  it("申請登録したら・許可がおりたら出さない", () => {
    expect(listed(worker(), [todo()], [app({})])).toBe(0);
    expect(listed(worker(), [todo()], [app({ status: "在留カード受領" })])).toBe(0);
    expect(listed(worker({ residence_permit_date: "2026-12-10" }), [todo()])).toBe(0);
  });
  it("前の申請のTODOが残っていても、今の準備がまだなら出さない", () => {
    const old = todo({ todo_no: "TODO-1355", created_at: "2026-01-10T00:00:00Z" });
    const now = todo({ status: "未着手" });
    expect(listed(worker({ residence_renewal_todo: "TODO-2241" }), [old, now])).toBe(0);
    expect(listed(worker(), [old, now])).toBe(0);
  });
  it("前の番号が残っていても、その申請が済んでいれば新しいTODOで出す", () => {
    const old = todo({ todo_no: "TODO-1355", created_at: "2025-08-01T00:00:00Z" });
    expect(listed(worker({ residence_renewal_todo: "TODO-1355" }), [old, todo()])).toBe(1);
  });
  it("許可年月日が記録済みの古い申請が「通知書到着」のままでも出す。本当に審査中なら出さない", () => {
    const old = app({ status: "通知書到着", applicationDate: "2025-08-01" });
    expect(listed(worker(), [todo()], [old])).toBe(1);
    expect(listed(worker({ residence_permit_date: "2025-01-01" }), [todo()], [old])).toBe(0);
  });
  it("退職・キャンセル・弊社で申請しない人・削除したTODOは出さない", () => {
    expect(listed(worker({ status: "退職" }), [todo()])).toBe(0);
    expect(listed(worker({ residence_renewal_status: "帰国" }), [todo()])).toBe(0);
    expect(listed(worker(), [todo({ deleted_at: "2026-12-01" })])).toBe(0);
  });
});

describe("submitListState", () => {
  const st = (w: WorkerWithOrg, t = todo(), apps: Application[] = []) => submitListState(w, t, [t], apps);
  it("一覧に出ているか、出ない理由を返す", () => {
    expect(st(worker()).kind).toBe("listed");
    expect(st(worker(), todo({ status: "未着手" })).kind).toBe("none");
    expect(st(worker(), todo(), [app({})]).kind).toBe("none");
    expect(st(worker({ status: "退職" }))).toMatchObject({ kind: "hidden", reason: expect.stringContaining("退職") });
    expect(st(worker({ residence_renewal_status: "審査中" }))).toMatchObject({ kind: "hidden" });
    const old = app({ applicationDate: "2025-11-01" });
    expect(st(worker(), todo(), [old])).toMatchObject({ kind: "hidden", reason: expect.stringContaining("前の申請") });
  });
});

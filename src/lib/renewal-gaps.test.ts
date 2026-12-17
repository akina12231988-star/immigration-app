import { describe, expect, test } from "vitest";
import {
  isRenewalPrepTarget,
  isPrepTodoFinished,
  normalizeGapOk,
  plannedLeavingWorkerIds,
  supportEndedWorkerIds,
  renewalPrepGaps,
  splitDismissedGaps,
  withoutFinishedPrep,
  workersWithFinishedTodo,
} from "@/lib/renewal-gaps";
import { stuckApplications, underReviewWorkerIds } from "@/lib/renewal-filter";
import type { Application } from "@/types/application";

const today = "2026-12-17";
const worker = (over: Record<string, unknown> = {}) =>
  ({
    id: "w1",
    name: "NGUYEN THI THANH THUY",
    status: "在籍中",
    residence_expiry_date: "2027-01-07",
    residence_renewal_status: "",
    residence_renewal_todo: "",
    application_prep_kind: "",
    residence_permit_date: null,
    ...over,
  }) as never;

describe("renewalPrepGaps", () => {
  test("更新準備に出る人は対象外", () => {
    expect(renewalPrepGaps([worker()], [], today)).toEqual([]);
  });

  test("申請準備（準備中）に出る人も対象外", () => {
    expect(
      renewalPrepGaps([worker({ residence_renewal_status: "準備中", residence_renewal_todo: "TODO-1" })], [], today),
    ).toEqual([]);
  });

  test("在留期限が3か月より先・退職の人は対象外", () => {
    expect(renewalPrepGaps([worker({ residence_expiry_date: "2027-04-01", application_prep_kind: "新規" })], [], today)).toEqual([]);
    expect(renewalPrepGaps([worker({ status: "退職", application_prep_kind: "新規" })], [], today)).toEqual([]);
  });

  test("前回の新規・TODO番号が残っている人は理由つきで出し、消して出せる", () => {
    const gaps = renewalPrepGaps(
      [worker({ application_prep_kind: "新規", residence_renewal_todo: "TODO-9" })],
      [],
      today,
    );
    expect(gaps).toHaveLength(1);
    expect(gaps[0].reasons.join()).toContain("新規");
    expect(gaps[0].reasons.join()).toContain("TODO-9");
    expect(gaps[0].resettable).toBe(true);
  });

  test("入管へ申請して審査中・在留カード受け取り待ちの人は出さない", () => {
    const app = { id: "a1", workerId: "w1", status: "LINE報告済", applicationContent: "在留期間更新", applicationDate: "2026-11-02" } as unknown as Application;
    expect(renewalPrepGaps([worker({ application_prep_kind: "新規" })], [app], today)).toEqual([]);
  });

  test("対応状況が「審査中」の人も出さない", () => {
    expect(renewalPrepGaps([worker({ residence_renewal_status: "審査中" })], [], today)).toEqual([]);
  });

  test("転職先にて対応中の人は退職の随時報告書を案内する", () => {
    const gaps = renewalPrepGaps([worker({ residence_renewal_status: "転職先にて対応中" })], [], today);
    expect(gaps[0].reasons[0]).toContain("随時報告書");
    expect(gaps[0].resettable).toBe(false);
  });
});

describe("stuckApplications（workers を渡したとき）", () => {
  const app = (over: Partial<Application>) =>
    ({ id: "a", workerId: "w1", status: "許可済", applicationDate: "2026-01-05", ...over }) as unknown as Application;
  test("申請日以降の許可年月日が記録済みなら、状態を進め忘れているだけとして除く", () => {
    const ws = [{ id: "w1", residence_permit_date: "2026-02-01" }];
    expect(stuckApplications([app({})], ws)).toEqual([]);
    expect(underReviewWorkerIds([app({})], ws)).toEqual([]);
  });
  test("取下げた申請も除く", () => {
    expect(stuckApplications([app({ withdrawnOn: "2026-02-01" })], [{ id: "w1" }])).toEqual([]);
  });
  test("許可年月日が未記録なら、これまでどおり申請の途中とみなす", () => {
    expect(underReviewWorkerIds([app({})], [{ id: "w1", residence_permit_date: null }])).toEqual(["w1"]);
  });
  test("workers を渡さなければ、これまでどおり", () => {
    expect(underReviewWorkerIds([app({ withdrawnOn: "2026-02-01" })])).toEqual(["w1"]);
  });
});

describe("完了したTODOの番号が残っている人", () => {
  const isDone = (t: { status: string }) => t.status === "完了";
  test("完了・削除したTODOの番号が残っている人を見つける", () => {
    const ws = [
      { id: "w1", residence_renewal_todo: "TODO-1305" },
      { id: "w2", residence_renewal_todo: "2001" },
      { id: "w3", residence_renewal_todo: "TODO-2002" },
      { id: "w4", residence_renewal_todo: "" },
    ];
    const todos = [
      { todo_no: "1305", kind: "申請準備", status: "完了" },
      { todo_no: "TODO-2001", kind: "申請準備", status: "書類作成中" },
      { todo_no: "TODO-2002", kind: "申請準備", status: "未着手", deleted_at: "2026-11-01" },
    ];
    expect([...workersWithFinishedTodo(ws, todos, isDone)].sort()).toEqual(["w1", "w3"]);
  });

  test("申請準備以外のTODOは見ない", () => {
    const set = workersWithFinishedTodo(
      [{ id: "w1", residence_renewal_todo: "TODO-1" }],
      [{ todo_no: "TODO-1", kind: "退職", status: "完了" }],
      isDone,
    );
    expect(set.size).toBe(0);
  });

  test("残っている記録を除くと、更新準備に出る（THUYさんのケース）", () => {
    const w = worker({ residence_renewal_status: "準備中", residence_renewal_todo: "TODO-1305", application_prep_kind: "新規" });
    const cleaned = withoutFinishedPrep(w as never) as never;
    expect(isRenewalPrepTarget(cleaned, new Set(), "2027-04-17")).toBe(true);
    expect(isRenewalPrepTarget(w, new Set(), "2027-04-17")).toBe(false);
  });

  test("転職先・帰国・審査中はそのまま残す", () => {
    const w = withoutFinishedPrep(worker({ residence_renewal_status: "帰国", residence_renewal_todo: "TODO-1" }) as never) as {
      residence_renewal_status: string;
      residence_renewal_todo: string;
    };
    expect(w.residence_renewal_status).toBe("帰国");
    expect(w.residence_renewal_todo).toBe("");
  });
});

describe("対応済みにした人", () => {
  const gap = (workerId: string, expiry: string) =>
    ({ workerId, name: workerId, expiry, reasons: [], resettable: false });
  test("対応済みにしたときと在留期限が同じ間だけ、アラートから外す", () => {
    const map = normalizeGapOk({
      w1: { expiry: "2026-08-26", on: "2026-12-17" },
      w2: { expiry: "2026-01-01", on: "2026-12-17" }, // 在留期限が変わった
      w3: "壊れた値",
    });
    const { active, dismissed } = splitDismissedGaps(
      [gap("w1", "2026-08-26"), gap("w2", "2027-02-01"), gap("w3", "2027-01-01")],
      map,
    );
    expect(dismissed.map((g) => g.workerId)).toEqual(["w1"]);
    expect(dismissed[0].okOn).toBe("2026-12-17");
    expect(active.map((g) => g.workerId)).toEqual(["w2", "w3"]);
  });
  test("値が無い・壊れているときは空", () => {
    expect(normalizeGapOk(null)).toEqual({});
    expect(normalizeGapOk([1, 2])).toEqual({});
  });
});

describe("退職予定の人", () => {
  test("退職の記録で退職日が先・未定の人は出さない", () => {
    const w = worker({ residence_renewal_status: "他登録支援機関にて対応中" });
    const planned = plannedLeavingWorkerIds([{ worker_id: "w1", leaving_on: null }], today);
    expect(renewalPrepGaps([w], [], today, undefined, planned)).toEqual([]);
  });
  test("退職日が過ぎた記録は退職予定に数えない", () => {
    const set = plannedLeavingWorkerIds(
      [
        { worker_id: "w1", leaving_on: "2026-12-01" },
        { worker_id: "w2", leaving_on: "2027-01-31" },
        { worker_id: null, leaving_on: null },
      ],
      today,
    );
    expect([...set]).toEqual(["w2"]);
  });
});

describe("支援委託終了の人", () => {
  test("支援委託終了の記録があり、支援対象外の人だけを返す", () => {
    const set = supportEndedWorkerIds(
      [
        { id: "w1", support: "支援対象外" },
        { id: "w2", support: "支援対象" },
        { id: "w3", support: "支援対象外" },
      ] as never,
      [{ worker_id: "w1" }, { worker_id: "w2" }, { worker_id: null }],
    );
    expect([...set]).toEqual(["w1"]);
  });
});

describe("isPrepTodoFinished（入管へ申請！！の扱い）", () => {
  test("完了の区分でなければ終わっていない", () => {
    expect(isPrepTodoFinished({ status: "書類作成中" }, false, false, [])).toBe(false);
  });
  test("入管へ申請！！でも、まだ申請の記録が無ければ終わっていない（RUZさんのケース）", () => {
    expect(
      isPrepTodoFinished({ status: "入管へ申請！！", created_at: "2026-10-01T00:00:00Z" }, true, true, []),
    ).toBe(false);
    // TODOより前の古い申請しか無いときも終わっていない
    expect(
      isPrepTodoFinished({ status: "入管へ申請！！", created_at: "2026-10-01T00:00:00Z" }, true, true, ["2025-10-01"]),
    ).toBe(false);
  });
  test("入管へ申請！！で、TODOを作った日以降の申請があれば終わっている", () => {
    expect(
      isPrepTodoFinished({ status: "入管へ申請！！", created_at: "2026-01-05T00:00:00Z" }, true, true, ["2026-01-20"]),
    ).toBe(true);
  });
  test("ほかの完了の区分は終わっている", () => {
    expect(isPrepTodoFinished({ status: "完了" }, true, false, [])).toBe(true);
  });
});

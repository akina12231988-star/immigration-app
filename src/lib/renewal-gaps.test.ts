import { describe, expect, test } from "vitest";
import { renewalPrepGaps } from "@/lib/renewal-gaps";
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

  test("申請の状態が許可済のままの人は、申請を開くよう案内する", () => {
    const app = { id: "a1", workerId: "w1", status: "許可済", applicationContent: "在留期間更新", applicationDate: "2026-01-05" } as unknown as Application;
    const gaps = renewalPrepGaps([worker()], [app], today);
    expect(gaps[0].applicationId).toBe("a1");
    expect(gaps[0].resettable).toBe(false);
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

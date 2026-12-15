import { describe, expect, test } from "vitest";
import {
  inReviewWorkerIds,
  isWorkerInReview,
  inReviewReason,
  latestApplicationByWorker,
  underReviewWorkerIds,
  workerShowsInReview,
} from "@/lib/renewal-filter";
import type { Application, ApplicationStatus } from "@/types/application";

const app = (workerId: string | null, status: ApplicationStatus): Application =>
  ({ id: `app-${workerId}-${status}`, workerId, status }) as unknown as Application;

describe("underReviewWorkerIds", () => {
  test("審査中（申請済〜通知書到着）と在留カード受け取り待ち（許可済）の人を返す", () => {
    const ids = underReviewWorkerIds([
      app("w1", "申請済"),
      app("w2", "LINE報告済"),
      app("w3", "通知書到着"),
      app("w4", "許可済"), // 在留カード受け取り待ち
    ]);
    expect(ids.sort()).toEqual(["w1", "w2", "w3", "w4"]);
  });

  test("申請前・在留カード受領・取下げの人は含めない（次の準備の対象に戻る）", () => {
    expect(
      underReviewWorkerIds([
        app("w1", "申請前"),
        app("w2", "在留カード受領"),
        app("w3", "取下げ"),
      ]),
    ).toEqual([]);
  });

  test("外国人と紐づいていない申請は無視し、重複は1件にまとめる", () => {
    expect(
      underReviewWorkerIds([
        app(null, "申請済"),
        app("w1", "申請済"),
        app("w1", "許可済"),
      ]),
    ).toEqual(["w1"]);
  });
});

describe("inReviewWorkerIds（外国人管理の「審査中」バッジ）", () => {
  test("申請済〜通知書到着で、許可にも取下げにもなっていない申請の人を返す", () => {
    const ids = inReviewWorkerIds([
      app("w1", "申請済"),
      app("w2", "LINE報告済"),
      app("w3", "通知書到着"),
      app("w4", "許可済"), // 在留カード受け取り待ちは審査中ではない
      app("w5", "申請前"),
      app("w6", "取下げ"),
      { ...app("w7", "LINE報告済"), approved: true } as Application,
      { ...app("w8", "申請済"), withdrawnOn: "2026-10-01" } as Application,
      app(null, "申請済"),
    ]);
    expect(ids.sort()).toEqual(["w1", "w2", "w3"]);
  });
});

describe("workerShowsInReview（外国人詳細の見出しの「審査中」）", () => {
  test("審査中の申請がある／在留更新の状況が審査中／只今の状況に「審査中」と書いてある のどれかなら出す", () => {
    expect(workerShowsInReview({}, "", [app("w", "申請済")])).toBe(true);
    expect(workerShowsInReview({ residence_renewal_status: "審査中" }, "", [])).toBe(true);
    expect(workerShowsInReview({}, "特定技能更新許可の審査中", [])).toBe(true);
    expect(workerShowsInReview({ current_situation: "変更申請 審査中" }, "", [])).toBe(true);
  });

  test("どれにも当たらなければ出さない（許可済・取下げの申請は審査中ではない）", () => {
    expect(workerShowsInReview({}, "特定技能1号で在留中", [])).toBe(false);
    expect(workerShowsInReview({}, "", [{ ...app("w", "申請済"), approved: true }])).toBe(false);
    expect(workerShowsInReview({}, "", [{ ...app("w", "申請済"), withdrawnOn: "2026-10-01" }])).toBe(false);
  });
});

describe("isWorkerInReview（一覧のカードと詳細の見出しで同じ判定）", () => {
  test("只今の状況に「審査中」と書いてあれば、審査中の申請が無くても出す", () => {
    expect(isWorkerInReview({}, "特定技能更新許可の審査中", false)).toBe(true);
    expect(isWorkerInReview({ current_situation: "変更申請 審査中" }, "", false)).toBe(true);
    expect(isWorkerInReview({}, "特定技能1号", false)).toBe(false);
    expect(isWorkerInReview({}, "特定技能1号", true)).toBe(true);
    expect(isWorkerInReview({ residence_renewal_status: "審査中" }, "", false)).toBe(true);
  });

  test("workerShowsInReview は申請の一覧から同じ判定をする", () => {
    expect(workerShowsInReview({}, "", [app("w", "申請済")])).toBe(
      isWorkerInReview({}, "", true),
    );
  });

  test("特定活動（移行準備など）の許可がおりている人には、文字の「審査中」ではバッジを出さない", () => {
    // つなぎのビザの許可を記録したあとに、前の「在留更新の状況」「只今の状況」の審査中が残っていても出さない
    expect(
      isWorkerInReview(
        { residence_status: "特定活動（特定技能1号以降準備）", residence_renewal_status: "審査中" },
        "",
        false,
      ),
    ).toBe(false);
    expect(
      isWorkerInReview(
        { residence_status: "特定活動（特定技能１号移行準備）", current_situation: "特定技能1号審査中" },
        "特定技能1号審査中",
        false,
      ),
    ).toBe(false);
    // 入管で審査中の申請が登録されているときは、これまでどおり出す
    expect(
      isWorkerInReview({ residence_status: "特定活動（特定技能2号移行準備）" }, "", true),
    ).toBe(true);
    // 準備のつなぎではない特定活動や、ほかの在留資格はこれまでどおり文字でも出す
    expect(
      isWorkerInReview(
        { residence_status: "特定活動", residence_renewal_status: "審査中" },
        "",
        false,
      ),
    ).toBe(true);
    expect(
      isWorkerInReview({ residence_status: "特定技能1号" }, "更新の審査中", false),
    ).toBe(true);
  });
});

describe("latestApplicationByWorker", () => {
  test("申請日の新しい順の一覧から、外国人ごとに最初の1件を取る", () => {
    const latest = latestApplicationByWorker([
      { ...app("w1", "申請済"), applicationContent: "在留期間の更新許可" },
      { ...app("w1", "在留カード受領"), applicationContent: "在留認定許可申請" },
      app("w2", "許可済"),
      { ...app("w3", "申請済"), workerId: null },
    ]);
    expect(latest).toMatchObject({
      w1: { status: "申請済", applicationContent: "在留期間の更新許可" },
      w2: { status: "許可済", applicationContent: "" },
    });
    expect(Object.keys(latest)).toEqual(["w1", "w2"]);
  });
});

describe("審査が終わったのに「審査中」が残る", () => {
  const ap = (status: string, applicationDate: string) =>
    ({ workerId: "w", status, approved: false, withdrawnOn: null, applicationDate }) as never;

  test("申請の状態を進め忘れていても、申請日以降の許可年月日があれば審査中にしない", () => {
    expect(workerShowsInReview({ residence_permit_date: "2026-11-20" }, "", [ap("申請済", "2026-09-30")])).toBe(false);
    expect(workerShowsInReview({ residence_permit_date: "2025-12-01" }, "", [ap("申請済", "2026-09-30")])).toBe(true);
    expect(inReviewWorkerIds([ap("通知書到着", "2026-09-30")], [{ id: "w", residence_permit_date: "2026-11-20" }])).toEqual([]);
  });

  test("いちばん新しい申請が許可済・受領なら、残った「審査中」の文字ではバッジを出さない", () => {
    const w = { residence_permit_date: "2026-11-20", residence_renewal_status: "審査中", current_situation: "特定技能の審査中" };
    expect(workerShowsInReview(w, "特定技能の審査中", [ap("在留カード受領", "2026-09-30")])).toBe(false);
    // 許可年月日が申請より前（次の申請を申請記録なしで出している）なら、文字の「審査中」を出す
    expect(workerShowsInReview({ ...w, residence_permit_date: "2025-10-01" }, "特定技能の審査中", [ap("許可済", "2026-09-30")])).toBe(true);
  });
});

describe("inReviewReason（審査中と判定する理由）", () => {
  test("isWorkerInReview と同じ判定で、理由の文を返す", () => {
    expect(inReviewReason({}, "", true)).toContain("審査中");
    expect(inReviewReason({ residence_renewal_status: "審査中" }, "", false)).toBe("在留更新の対応状況が「審査中」になっています");
    expect(inReviewReason({}, "変更申請の審査中", false)).toBe("只今の状況が「変更申請の審査中」になっています");
    // つなぎのビザ（特定活動の移行準備）の許可がおりている人は、文字の「審査中」では審査中にしない
    expect(inReviewReason({ residence_status: "特定活動(特定技能1号移行準備)", residence_renewal_status: "審査中" }, "審査中", false)).toBeNull();
    expect(inReviewReason({}, "特定技能1号＜支援委託中＞", false)).toBeNull();
  });
});

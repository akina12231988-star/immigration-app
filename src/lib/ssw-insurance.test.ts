import { describe, expect, it } from "vitest";
import {
  compareSswRefundRecords,
  isSswRefundRecord,
  needsSswRefundSalesNo,
  sumSswRefunds,
  excelDateSerial,
  sswInsuranceExpiryState,
  sswStartOnFromPaidOn,
  sswUploadCells,
  sswUploadRow,
  SSW_CANCEL_MAILED_STATUS,
  SSW_CANCEL_TODO_TITLE,
  SSW_JOIN_TODO_TITLE,
  addMonthsDate,
  sswStatusOptionsFor,
  sswCancelMailToText,
  SSW_CANCEL_MAIL_TO,
  buildSswInsuranceRows,
  isSswInsuranceCandidate,
  isSswJoinHeld,
  hasSswRequestRecord,
  sswJoinStatusWarning,
  needsNewSswJoinTodo,
  isSswStillInsured,
  sswPastJoinSigns,
  sswWithdrawPatch,
  isSswInsuranceTarget,
  sswActionCount,
  sswApplyCopyText,
  sswApplyFields,
  sswAutoDeclineReason,
  hasUnjoinedSales,
  sswBurdenRows,
  sswBurdenUnsetCount,
  isSswTodoInProgress,
  sswColumnOf,
  sswPermitInfo,
  sswApplyMaxMonths,
  sswBilledPremium,
  sswManualMonths,
  sswWorkerMonths,
  sswResidenceStatusLabel,
  isSswMonthsCapped,
  type SswPermitApplication,
  sswDeclineNote,
  sswInsuranceMonths,
  sswInsuranceState,
  sswTodosByWorker,
  sswSalesByWorker,
  sswTaskOf,
  sortSswRows,
  isSswActionRow,
  isSswLeaverInsured,
  sswLeaverCancelState,
  sswCancelFormRow,
  sswCancelFormCells,
  tomorrowOf,
  type SswInsuranceWorker,
  formatYenInput,
  formatYenLabel,
  parseYenDigits,
  sswEffectiveStartOn,
} from "./ssw-insurance";
import type { TodoStatusOption } from "./todo";

const TODAY = "2026-09-07";

function worker(over: Partial<SswInsuranceWorker> = {}): SswInsuranceWorker {
  return {
    id: "w1",
    name: "VU THI NHAN",
    kana: "ヴー ティ ニャン",
    nationality: "ベトナム",
    gender: "女",
    birth: "1988-09-30",
    status: "在籍中",
    support: "支援対象",
    residence_status: "特定技能1号",
    residence_expiry_date: "2027-04-07",
    residence_permit_date: "2026-02-19",
    leaving_on: null,
    current_organization_id: "o1",
    organizations: { name: "株式会社ベース" },
    messenger_link: "",
    ssw_insurance_link: "",
    ssw_insurance_expiry_date: null,
    ssw_insurance_self_join: false,
    ssw_insurance_no: "",
    ssw_insurance_declined: false,
    ssw_insurance_declined_on: null,
    ssw_insurance_declined_org_id: null,
    ssw_insurance_note: "",
    ...over,
  };
}

const OPTIONS: TodoStatusOption[] = [
  { id: "1", kind: "特定技能総合保険", stage: "未着手", name: "未着手", sort_no: 1 },
  { id: "2", kind: "特定技能総合保険", stage: "進行中", name: "申込手続中", sort_no: 1 },
  { id: "3", kind: "特定技能総合保険", stage: "完了", name: "完了", sort_no: 1 },
];

describe("isSswInsuranceTarget", () => {
  it("特定技能1号だけを対象にする", () => {
    expect(isSswInsuranceTarget("特定技能1号")).toBe(true);
    expect(isSswInsuranceTarget("特定技能１号")).toBe(true);
    expect(isSswInsuranceTarget("特定技能1号（農業）")).toBe(true);
    expect(isSswInsuranceTarget("特定技能1号更新")).toBe(true);
    expect(isSswInsuranceTarget("特定活動(特定技能1号移行準備)")).toBe(false);
  });

  it("移行準備の特定活動・特定技能2号・技能実習は対象にしない", () => {
    expect(isSswInsuranceTarget("特定活動（特定技能1号以降準備）")).toBe(false);
    expect(isSswInsuranceTarget("特定活動（特定技能1号移行準備）")).toBe(false);
    expect(isSswInsuranceTarget("特定活動（特定技能2号移行準備）")).toBe(false);
    expect(isSswInsuranceTarget("特定技能2号")).toBe(false);
    expect(isSswInsuranceTarget("技能実習2号ロ")).toBe(false);
    expect(isSswInsuranceTarget("")).toBe(false);
  });
});

describe("sswInsuranceState", () => {
  it("未加入・会社負担は加入手続きが必要", () => {
    expect(sswInsuranceState(worker(), "会社負担", TODAY)).toBe("notJoined");
  });

  it("未加入・外国人負担で希望が未確認なら意思確認", () => {
    expect(sswInsuranceState(worker(), "外国人負担", TODAY)).toBe("willCheck");
  });

  it("外国人負担でも本人が希望していれば加入手続きが必要", () => {
    expect(
      sswInsuranceState(worker({ ssw_insurance_self_join: true }), "外国人負担", TODAY),
    ).toBe("notJoined");
  });

  it("意思確認をして加入しないと決めた人は加入しないの欄に出す", () => {
    expect(
      sswInsuranceState(worker({ ssw_insurance_declined: true }), "外国人負担", TODAY),
    ).toBe("declined");
  });

  it("保険の期限が残っている人は、加入手続きのTODOがあっても加入手続きに出さない（申込手続中の人だけ出す）", () => {
    const active = worker({ ssw_insurance_expiry_date: "2027-04-07" });
    expect(sswInsuranceState(active, "会社負担", TODAY, false, true)).toBe("active");
    expect(sswInsuranceState(active, "会社負担", TODAY, false, true, false, true)).toBe("renew");
    expect(sswInsuranceState(active, "会社負担", TODAY, false, false)).toBe("active");
    const declined = worker({ ssw_insurance_declined: true });
    expect(sswInsuranceState(declined, "外国人負担", TODAY, false, true)).toBe("renew");
    // 退職した人は解約が先
    const left = worker({ status: "退職", ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "B1" });
    expect(sswInsuranceState(left, "会社負担", TODAY, false, true)).toBe("cancel");
  });

  it("解約手続きのTODOが未完了なら、退職していなくても解約手続きに出す（特定技能2号へ移行した人など）", () => {
    // 在籍中で期限に余裕があっても、解約手続きのTODOがあれば解約手続きに出す
    const moved = worker({ ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "B000000001" });
    expect(sswInsuranceState(moved, "会社負担", TODAY, false, false, true)).toBe("cancel");
    // TODOが無ければ今までどおり加入中
    expect(sswInsuranceState(moved, "会社負担", TODAY, false, false, false)).toBe("active");
    // 解約できない人（証明書番号が無い）はTODOがあっても解約手続きには出さない
    const noCert = worker({ ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "" });
    expect(sswInsuranceState(noCert, "会社負担", TODAY, false, false, true)).toBe("active");
  });

  it("有効期限が過ぎていれば期限切れ", () => {
    expect(
      sswInsuranceState(worker({ ssw_insurance_expiry_date: "2026-09-06" }), "会社負担", TODAY),
    ).toBe("expired");
  });

  it("有効期限まで1か月以内はまもなく期限", () => {
    expect(
      sswInsuranceState(worker({ ssw_insurance_expiry_date: "2026-10-01" }), "会社負担", TODAY),
    ).toBe("soon");
  });

  it("有効期限まで余裕があれば加入中", () => {
    expect(
      sswInsuranceState(worker({ ssw_insurance_expiry_date: "2027-04-07" }), "会社負担", TODAY),
    ).toBe("active");
  });

  it("退職者で証明書番号・有効期限が無いものは解約手続きに出さない", () => {
    expect(
      sswInsuranceState(worker({ status: "退職", ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "" }), "会社負担", TODAY),
    ).toBe("none");
  });

  it("退職者で有効期限から4か月以上たった人は解約できないので出さない", () => {
    // TODAY から4か月より前に切れた人は出さない。4か月たっていなければ出す
    const past = addMonthsDate(TODAY, -4);
    expect(
      sswInsuranceState(worker({ status: "退職", ssw_insurance_expiry_date: past, ssw_insurance_no: "B000000001" }), "会社負担", TODAY),
    ).toBe("none");
    const recent = addMonthsDate(TODAY, -3);
    expect(
      sswInsuranceState(worker({ status: "退職", ssw_insurance_expiry_date: recent, ssw_insurance_no: "B000000001" }), "会社負担", TODAY),
    ).toBe("cancel");
  });

  it("退職者で加入したままなら解約手続きが必要", () => {
    const w = worker({ status: "退職", ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "B000000001" });
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("cancel");
    // 解約手続きのTODOが完了していれば一覧から外す
    expect(sswInsuranceState(w, "会社負担", TODAY, true)).toBe("none");
  });

  it("退職者で未加入なら一覧に出さない", () => {
    expect(sswInsuranceState(worker({ status: "退職" }), "会社負担", TODAY)).toBe("none");
  });
});

describe("保険に入る候補の人か", () => {
  it("申請準備中で支援開始前の人は一覧に出さない", () => {
    const w = worker({ status: "申請準備中", support: "支援開始前" });
    expect(isSswInsuranceCandidate(w)).toBe(false);
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("none");
  });

  it("申請準備中でも支援対象なら出す（更新の準備中など）", () => {
    const w = worker({ status: "申請準備中", support: "支援対象" });
    expect(isSswInsuranceCandidate(w)).toBe(true);
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("notJoined");
  });
});

describe("sswTodosByWorker", () => {
  const todos = [
    {
      id: "t1",
      todo_no: "TODO-2001",
      kind: "特定技能総合保険",
      worker_id: "w1",
      title: SSW_JOIN_TODO_TITLE,
      status: "申込手続中",
      deleted_at: null,
    },
    {
      id: "t2",
      todo_no: "TODO-2002",
      kind: "特定技能総合保険",
      worker_id: "w1",
      title: SSW_CANCEL_TODO_TITLE,
      status: "完了",
      deleted_at: null,
    },
    {
      id: "t3",
      todo_no: "TODO-2003",
      kind: "申請準備",
      worker_id: "w1",
      title: "更新",
      status: "未着手",
      deleted_at: null,
    },
    {
      id: "t4",
      todo_no: "TODO-2004",
      kind: "特定技能総合保険",
      worker_id: "w1",
      title: SSW_JOIN_TODO_TITLE,
      status: "未着手",
      deleted_at: "2026-09-01T00:00:00Z",
    },
  ];

  it("加入・解約のTODOを外国人ごとに拾い、完了かどうかを付ける", () => {
    const map = sswTodosByWorker(todos, OPTIONS);
    const pair = map.get("w1");
    expect(pair?.join?.id).toBe("t1");
    expect(pair?.join?.done).toBe(false);
    expect(pair?.cancel?.id).toBe("t2");
    expect(pair?.cancel?.done).toBe(true);
  });

  it("他の構成のTODOと削除フォルダのTODOは拾わない", () => {
    const map = sswTodosByWorker(
      todos.filter((t) => t.id === "t3" || t.id === "t4"),
      OPTIONS,
    );
    expect(map.get("w1")).toBeUndefined();
  });
});

describe("二重加入を防ぐ", () => {
  const build = (over: Partial<SswInsuranceWorker>, status: string) =>
    buildSswInsuranceRows(
      [worker(over)],
      new Map([["o1", { name: "株式会社ベース", burden: "会社負担" }]]),
      sswTodosByWorker(
        [{ id: "t1", todo_no: "TODO-1", kind: "特定技能総合保険", worker_id: "w1", title: SSW_JOIN_TODO_TITLE, status }],
        OPTIONS,
      ),
      TODAY,
    )[0];

  it("期限まで31日以上なら加入中とみなす", () => {
    expect(isSswStillInsured({ ssw_insurance_expiry_date: "2026-10-08" }, TODAY)).toBe(true);
    expect(isSswStillInsured({ ssw_insurance_expiry_date: "2026-10-07" }, TODAY)).toBe(false);
    expect(isSswStillInsured({ ssw_insurance_expiry_date: null }, TODAY)).toBe(false);
  });

  it("期限が残っていて未着手のTODOがある人は、対応が必要な行に入れず別に知らせる", () => {
    const row = build({ ssw_insurance_expiry_date: "2027-09-07" }, "未着手");
    expect(isSswActionRow(row)).toBe(false);
    expect(isSswJoinHeld(row, TODAY)).toBe(true);
  });

  it("申込手続中なら結果の登録に残す。キャンセルにしたら外れる", () => {
    expect(build({ ssw_insurance_expiry_date: "2027-09-07" }, "申込手続中").state).toBe("renew");
    const canceled = build({ ssw_insurance_expiry_date: "2027-09-07" }, "キャンセル");
    expect(canceled.state).toBe("active");
    expect(isSswJoinHeld(canceled, TODAY)).toBe(false);
  });

  it("キャンセルしたTODOがあっても、期限が近づいたらこれから申込む人に出る", () => {
    const row = build({ ssw_insurance_expiry_date: "2026-09-20" }, "キャンセル");
    expect(row.state).toBe("soon");
    expect(sswColumnOf(row)).toBe("notStarted");
  });

  it("前の加入のTODOが完了の人は、期限が近づいたらこれから申込む人に出る", () => {
    const old = {
      ssw_insurance_expiry_date: "2026-09-20",
      ssw_insurance_paid_on: "2025-09-18",
      ssw_insurance_start_on: "2025-09-21",
      ssw_insurance_requested_on: "2025-09-18",
    };
    const row = build(old, "完了");
    expect(sswColumnOf(row)).toBe("notStarted");
    expect(needsNewSswJoinTodo(row)).toBe(true);
    // 去年の振込日・保険始期を今回の申込に使わない
    expect(sswEffectiveStartOn(row.worker)).toBe("");
    // 今回の振込日を入れれば出る
    expect(sswEffectiveStartOn({ ...row.worker, ssw_insurance_paid_on: "2026-09-07" })).toBe("2026-09-08");
  });

  it("完了にしたのに結果が未登録の人は、これから申込む人に出さない", () => {
    const noExpiry = build({}, "完了");
    expect(sswColumnOf(noExpiry)).toBe("inProgress");
    expect(needsNewSswJoinTodo(noExpiry)).toBe(false);
    const renewed = build({ ssw_insurance_expiry_date: "2026-09-20", ssw_insurance_start_on: "2026-09-21" }, "完了");
    expect(sswColumnOf(renewed)).toBe("inProgress");
  });

  it("申込の記録がないまま経過を進めるときは注意を出す", () => {
    const none = worker();
    expect(sswJoinStatusWarning(none, "申込手続中", TODAY)).toContain("受付番号");
    expect(sswJoinStatusWarning(none, "完了", TODAY)).toContain("有効期限");
    expect(sswJoinStatusWarning(none, "未着手", TODAY)).toBe("");
    expect(sswJoinStatusWarning(none, "キャンセル", TODAY)).toBe("");
    const applied = worker({ ssw_insurance_request_no: "R1", ssw_insurance_requested_on: "2026-09-05" });
    expect(sswJoinStatusWarning(applied, "申込手続中", TODAY)).toBe("");
    expect(sswJoinStatusWarning(worker({ ssw_insurance_expiry_date: "2027-09-07" }), "完了", TODAY)).toBe("");
    // 去年の申込の記録は、今回の申込に数えない
    const old = worker({ ssw_insurance_expiry_date: "2026-09-20", ssw_insurance_request_no: "R0", ssw_insurance_requested_on: "2025-09-18" });
    expect(hasSswRequestRecord(old)).toBe(false);
  });

  it("有効期限が無い人の、前に加入したらしい記録を拾う", () => {
    expect(sswPastJoinSigns(build({}, "未着手"), false)).toEqual([]);
    expect(sswPastJoinSigns(build({}, "キャンセル"), false)).toEqual([]);
    expect(sswPastJoinSigns(build({ ssw_insurance_no: "B1" }, "完了"), true, "2027-09-07")).toHaveLength(4);
  });

  it("申込から外すとき、前の加入の振込日は残す", () => {
    const now = sswWithdrawPatch({ ssw_insurance_paid_on: "2026-12-18", ssw_insurance_requested_on: "2026-12-18" });
    expect(now).toHaveProperty("ssw_insurance_paid_on", null);
    const old = sswWithdrawPatch({ ssw_insurance_paid_on: "2026-09-05", ssw_insurance_requested_on: "2026-12-18" });
    expect(old).not.toHaveProperty("ssw_insurance_paid_on");
  });
});

describe("buildSswInsuranceRows", () => {
  it("所属機関の負担区分で仕分けし、期限の早い順に並べる", () => {
    const rows = buildSswInsuranceRows(
      [
        worker({ id: "a", name: "A", ssw_insurance_expiry_date: "2026-10-01" }),
        worker({ id: "b", name: "B", ssw_insurance_expiry_date: "2026-09-01" }),
        worker({ id: "c", name: "C", current_organization_id: "o2" }),
        worker({ id: "d", name: "D", status: "退職" }),
      ],
      new Map([
        ["o1", { name: "株式会社ベース", burden: "会社負担" }],
        ["o2", { name: "株式会社さくら", burden: "外国人負担" }],
      ]),
      new Map(),
      TODAY,
    );
    // 退職・未加入の D は出さない
    expect(rows.map((r) => r.worker.id)).toEqual(["b", "a", "c"]);
    expect(rows.map((r) => r.state)).toEqual(["expired", "soon", "willCheck"]);
    expect(rows[2].orgName).toBe("株式会社さくら");
    expect(sswActionCount(rows)).toBe(2);
  });
});

describe("加入しない理由", () => {
  it("外国人負担のときは理由を選ばず自動で残す", () => {
    expect(sswAutoDeclineReason("外国人負担")).toBe("外国人負担だから");
    expect(sswAutoDeclineReason("会社負担")).toBeNull();
    expect(sswAutoDeclineReason("")).toBeNull();
  });

  it("選んだ理由をそのまま備考にする", () => {
    expect(sswDeclineNote("特定技能２号になったから", "")).toBe("特定技能２号になったから");
  });

  it("その他のときは入力した内容を備考にする", () => {
    expect(sswDeclineNote("その他", " 本人が希望しなかった ")).toBe("本人が希望しなかった");
  });
});

describe("加入しないの引き継ぎ（転職したらまた出す）", () => {
  it("判断したときの所属機関にいる間はTODOに出さない", () => {
    const w = worker({
      ssw_insurance_declined: true,
      ssw_insurance_declined_org_id: "o1",
      current_organization_id: "o1",
    });
    expect(sswInsuranceState(w, "外国人負担", TODAY)).toBe("declined");
  });

  it("別の所属機関に転職したら、また未加入として出す", () => {
    const w = worker({
      ssw_insurance_declined: true,
      ssw_insurance_declined_org_id: "o1",
      current_organization_id: "o2",
    });
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("notJoined");
  });

  it("期限切れでも、加入しないと決めた人はTODOに出さない", () => {
    const w = worker({
      ssw_insurance_declined: true,
      ssw_insurance_declined_org_id: "o1",
      ssw_insurance_expiry_date: "2026-09-01",
    });
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("declined");
  });

  it("有効期限に余裕がある間は加入中のまま", () => {
    const w = worker({
      ssw_insurance_declined: true,
      ssw_insurance_declined_org_id: "o1",
      ssw_insurance_expiry_date: "2027-04-07",
    });
    expect(sswInsuranceState(w, "会社負担", TODAY)).toBe("active");
  });
});

describe("加入月数の計算", () => {
  it("月末は日を丸めて月を足す", () => {
    expect(addMonthsDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsDate("2026-09-08", 7)).toBe("2027-04-08");
  });

  it("在留期限までをカバーする最小の月数を返す", () => {
    // 2026/09/08 から7ヶ月で 2027/04/08 → 在留期限 2027/04/07 をカバーできる
    expect(sswInsuranceMonths("2026-09-08", "2027-04-07")).toBe(7);
    expect(sswInsuranceMonths("2026-09-08", "2026-10-08")).toBe(1);
    expect(sswInsuranceMonths("2026-09-08", "2026-10-09")).toBe(2);
  });

  it("12ヶ月を超える在留期限でも、申込は12ヶ月まで", async () => {
    const { isSswMonthsCapped } = await import("./ssw-insurance");
    expect(sswInsuranceMonths("2026-12-02", "2028-02-01")).toBe(12);
    expect(isSswMonthsCapped("2026-12-02", "2028-02-01")).toBe(true);
    expect(sswInsuranceMonths("2026-12-02", "2027-12-02")).toBe(12);
    expect(isSswMonthsCapped("2026-12-02", "2027-12-02")).toBe(false);
  });

  it("在留期限が未登録・始期が期限より後のときは計算しない", () => {
    expect(sswInsuranceMonths("2026-09-08", null)).toBeNull();
    expect(sswInsuranceMonths("2027-05-01", "2027-04-07")).toBeNull();
  });

  it("保険始期希望日の初期値は着金日以降にするため翌日", () => {
    expect(tomorrowOf("2026-09-07")).toBe("2026-09-08");
    expect(tomorrowOf("2026-12-31")).toBe("2027-01-01");
  });
});

describe("sswApplyFields", () => {
  it("申込フォームの並びで外国人情報を出す", () => {
    const fields = sswApplyFields(worker(), "株式会社ベース", "2026-09-08");
    expect(fields.map((f) => f.value)).toEqual([
      "VU THI NHAN",
      "ベトナム",
      "女",
      "1988/09/30",
      "2026/09/08",
      "株式会社ベース",
    ]);
    expect(sswApplyCopyText(fields).split("\n")).toHaveLength(6);
  });

  it("未登録の項目には案内を出す", () => {
    const fields = sswApplyFields(worker({ birth: null, gender: "" }), "", "2026-09-08");
    expect(fields[2].hint).toBe("外国人詳細の性別が未登録です");
    expect(fields[3].value).toBe("");
    expect(fields[5].hint).toBe("現在の所属機関が未設定です");
  });
});

describe("未着手／申込手続中の2列", () => {
  const base = {
    worker: worker({ ssw_insurance_expiry_date: "2026-09-01" }),
    orgName: "株式会社ベース",
    burden: "会社負担",
    state: "expired" as const,
  };

  it("TODOが無い人は未着手の列に出す", () => {
    expect(sswColumnOf({ ...base, todos: {} })).toBe("notStarted");
  });

  it("経過が未着手のTODOも未着手の列", () => {
    const todos = sswTodosByWorker(
      [
        {
          id: "t1",
          todo_no: "TODO-2001",
          kind: "特定技能総合保険",
          worker_id: "w1",
          title: SSW_JOIN_TODO_TITLE,
          status: "未着手",
          deleted_at: null,
        },
      ],
      OPTIONS,
    );
    expect(sswColumnOf({ ...base, todos: todos.get("w1") ?? {} })).toBe("notStarted");
  });

  it("申込手続中のTODOは申込手続中の列", () => {
    const todos = sswTodosByWorker(
      [
        {
          id: "t1",
          todo_no: "TODO-2001",
          kind: "特定技能総合保険",
          worker_id: "w1",
          title: SSW_JOIN_TODO_TITLE,
          status: "申込手続中",
          deleted_at: null,
        },
      ],
      OPTIONS,
    );
    expect(sswColumnOf({ ...base, todos: todos.get("w1") ?? {} })).toBe("inProgress");
  });

  it("手続き中の判定: TODOが無い・未着手は手続き中でない。申込手続中だけ手続き中（完了は前の加入なのでアラートに出す）", () => {
    const todo = (status: string) =>
      sswTodosByWorker(
        [
          {
            id: "t1",
            todo_no: "TODO-2001",
            kind: "特定技能総合保険",
            worker_id: "w1",
            title: SSW_JOIN_TODO_TITLE,
            status,
            deleted_at: null,
          },
        ],
        OPTIONS,
      ).get("w1")?.join;
    expect(isSswTodoInProgress(undefined)).toBe(false);
    expect(isSswTodoInProgress(todo("未着手"))).toBe(false);
    expect(isSswTodoInProgress(todo("申込手続中"))).toBe(true);
    expect(isSswTodoInProgress(todo("完了"))).toBe(false);
  });

  it("退職の行は解約手続きのTODOで列を決める", () => {
    const todos = sswTodosByWorker(
      [
        {
          id: "t2",
          todo_no: "TODO-2002",
          kind: "特定技能総合保険",
          worker_id: "w1",
          title: SSW_CANCEL_TODO_TITLE,
          status: "申込手続中",
          deleted_at: null,
        },
      ],
      OPTIONS,
    );
    expect(
      sswColumnOf({ ...base, state: "cancel", todos: todos.get("w1") ?? {} }),
    ).toBe("inProgress");
  });

  it("加入中・加入しないは列に出さない", () => {
    expect(isSswActionRow({ ...base, todos: {} })).toBe(true);
    expect(isSswActionRow({ ...base, state: "active", todos: {} })).toBe(false);
    expect(isSswActionRow({ ...base, state: "declined", todos: {} })).toBe(false);
  });
});

describe("加入手続きと解約手続きの仕分け", () => {
  const row = (state: "expired" | "cancel" | "notJoined") => ({
    worker: worker(),
    orgName: "株式会社ベース",
    burden: "会社負担",
    state,
    todos: {},
  });

  it("退職の行だけ解約手続き、そのほかは加入手続き", () => {
    expect(sswTaskOf(row("cancel"))).toBe("cancel");
    expect(sswTaskOf(row("expired"))).toBe("join");
    expect(sswTaskOf(row("notJoined"))).toBe("join");
  });
});

describe("並び替え", () => {
  const row = (name: string, expiry: string | null, orgName: string) => ({
    worker: worker({ id: name, name, ssw_insurance_expiry_date: expiry }),
    orgName,
    burden: "会社負担",
    state: "expired" as const,
    todos: {},
  });
  const rows = [
    row("B", "2026-10-01", "さくら"),
    row("C", null, "あおば"),
    row("A", "2026-08-01", "みらい"),
  ];

  it("既定は有効期限が古い順（期限なしは最後）", () => {
    expect(sortSswRows(rows, "expiry").map((r) => r.worker.name)).toEqual(["A", "B", "C"]);
  });

  it("有効期限が新しい順でも、期限なしは最後にまとめる", () => {
    expect(sortSswRows(rows, "expiryDesc").map((r) => r.worker.name)).toEqual(["B", "A", "C"]);
  });

  it("氏名順・所属機関名順に並べ替えられる", () => {
    expect(sortSswRows(rows, "name").map((r) => r.worker.name)).toEqual(["A", "B", "C"]);
    expect(sortSswRows(rows, "org").map((r) => r.orgName)).toEqual(["あおば", "さくら", "みらい"]);
  });

  it("元の配列は変えない", () => {
    const before = rows.map((r) => r.worker.name);
    sortSswRows(rows, "name");
    expect(rows.map((r) => r.worker.name)).toEqual(before);
  });
});

describe("所属機関の負担区分の設定", () => {
  const orgs = [
    { id: "1", name: "みらい", intake: { ssw_insurance_burden: "会社負担" } },
    { id: "2", name: "さくら", intake: {} },
    { id: "3", name: "あおば", intake: { ssw_insurance_burden: "外国人負担" } },
    { id: "4", name: "かえで", intake: null },
  ];

  it("未設定の機関を先に、そのあと名前順に並べる", () => {
    expect(sswBurdenRows(orgs).map((r) => r.name)).toEqual([
      "かえで",
      "さくら",
      "あおば",
      "みらい",
    ]);
  });

  it("未設定の件数を数える", () => {
    expect(sswBurdenUnsetCount(sswBurdenRows(orgs))).toBe(2);
  });
});

describe("保険No.（売上）", () => {
  const sales = [
    { id: "s1", worker_id: "w1", freee_no: "S-0000004592", insurance_joined_on: null },
    { id: "s2", worker_id: "w1", freee_no: "S-0000004000", insurance_joined_on: "2026-03-01" },
    { id: "s3", worker_id: "w2", freee_no: "S-0000004601", insurance_joined_on: "2026-09-01" },
  ];

  it("外国人ごとにまとめる", () => {
    const map = sswSalesByWorker(sales);
    expect(map.get("w1")?.map((r) => r.id)).toEqual(["s1", "s2"]);
    expect(map.get("w2")).toHaveLength(1);
  });

  it("請求はあるのに加入の記録が無い売上があるか分かる", () => {
    const map = sswSalesByWorker(sales);
    expect(hasUnjoinedSales(map.get("w1"))).toBe(true);
    expect(hasUnjoinedSales(map.get("w2"))).toBe(false);
    expect(hasUnjoinedSales(undefined)).toBe(false);
  });
});

describe("解約金の金額入力", () => {
  it("数字だけを取り出し、3桁ごとのカンマと円で表示する", () => {
    expect(parseYenDigits("12,340")).toBe(12340);
    expect(parseYenDigits("１２３４０円")).toBe(12340);
    expect(parseYenDigits("abc")).toBeNull();
    expect(parseYenDigits("")).toBeNull();
    expect(formatYenInput(12340)).toBe("12,340");
    expect(formatYenInput(null)).toBe("");
    expect(formatYenLabel(12340)).toBe("12,340円");
    expect(formatYenLabel(undefined)).toBe("");
  });
});

describe("sswStartOnFromPaidOn（保険始期希望日）", () => {
  it("振込日の翌日", () => {
    expect(sswStartOnFromPaidOn("2026-09-29")).toBe("2026-09-30"); // 火 → 水
  });
  it("翌日が土曜日・日曜日なら翌週の月曜日", () => {
    expect(sswStartOnFromPaidOn("2026-10-02")).toBe("2026-10-05"); // 金 → 土 → 月
    expect(sswStartOnFromPaidOn("2026-10-03")).toBe("2026-10-05"); // 土 → 日 → 月
  });
  it("振込日が無い・形が違うときは空", () => {
    expect(sswStartOnFromPaidOn(null)).toBe("");
    expect(sswStartOnFromPaidOn("2026/10/02")).toBe("");
  });
});

describe("excelDateSerial", () => {
  it("Excel の日付（1900年方式）にする", () => {
    expect(excelDateSerial("2026-09-28")).toBe(46293);
    expect(excelDateSerial("")).toBeNull();
  });
});

describe("sswUploadRow・sswUploadCells（申込用のファイル）", () => {
  const row = (over: Partial<SswInsuranceWorker> = {}) =>
    sswUploadRow({ worker: worker({ name: "vu thi nhan", ssw_insurance_paid_on: "2026-10-02", ...over }), orgName: "株式会社ベース" });

  it("氏名は大文字・保険始期は振込日の翌営業日・保険期間は在留期限まで", () => {
    const r = row();
    expect(r.name).toBe("VU THI NHAN");
    expect(r.startOn).toBe("2026-10-05");
    // 2026-10-05 から 2027-04-07 まで → 7ヶ月（6ヶ月だと 2027-04-05 で足りない）
    expect(r.months).toBe(7);
    expect(r.problems).toEqual([]);
  });

  it("足りない項目を知らせる", () => {
    expect(row({ ssw_insurance_paid_on: null }).problems).toContain("振込日（または保険始期希望日）");
    expect(row({ birth: null }).problems).toContain("生年月日");
    expect(row({ gender: "" }).problems).toContain("性別");
  });

  it("テンプレートの2行目から、加入タイプA・100％補償期間なしで入れる", () => {
    const cells = sswUploadCells([row()]);
    expect(cells.B2).toBe("VU THI NHAN");
    expect(cells.C2).toBe("ベトナム");
    expect(cells.D2).toBe("女");
    expect(cells.E2).toBe(excelDateSerial("1988-09-30"));
    expect(cells.F2).toBe("7ヶ月");
    expect(cells.G2).toBe(excelDateSerial("2026-10-05"));
    expect(cells.H2).toBe("A");
    expect(cells.I2).toBe("なし");
    expect(cells.K2).toBe("株式会社ベース");
    expect(cells.J2).toBeUndefined();
  });
});

describe("sswInsuranceExpiryState（請求書作成の保険No.の下に出す有効期限の状態）", () => {
  it("未登録は none、期限切れは expired（日数は負）", () => {
    expect(sswInsuranceExpiryState(null, "2026-10-07")).toEqual({ kind: "none" });
    expect(sswInsuranceExpiryState("", "2026-10-07")).toEqual({ kind: "none" });
    expect(sswInsuranceExpiryState("2026-06-25", "2026-10-07")).toEqual({ kind: "expired", expiry: "2026-06-25", days: -104 });
    expect(sswInsuranceExpiryState("2026-10-06", "2026-10-07")).toEqual({ kind: "expired", expiry: "2026-10-06", days: -1 });
  });
  it("当日〜31日以内は soon、それより先は ok", () => {
    expect(sswInsuranceExpiryState("2026-10-07", "2026-10-07")).toEqual({ kind: "soon", expiry: "2026-10-07", days: 0 });
    expect(sswInsuranceExpiryState("2026-11-07", "2026-10-07")).toEqual({ kind: "soon", expiry: "2026-11-07", days: 31 });
    expect(sswInsuranceExpiryState("2026-11-08", "2026-10-07")).toEqual({ kind: "ok", expiry: "2026-11-08", days: 32 });
  });
});

describe("sswLeaverCancelState（当月退職者リストの解約TODO）", () => {
  const today = "2026-09-30";
  const todo = { id: "t1", todo_no: "12", title: SSW_CANCEL_TODO_TITLE, status: "未着手", stage: "未着手" as const, done: false };

  it("番号も期限も無い人は未加入", () => {
    expect(sswLeaverCancelState({ ssw_insurance_no: "", ssw_insurance_expiry_date: null }, undefined, today)).toEqual({ kind: "notInsured" });
  });

  it("番号か期限のどちらかしか無い人は記録が不完全", () => {
    expect(sswLeaverCancelState({ ssw_insurance_no: "A-1", ssw_insurance_expiry_date: null }, undefined, today).kind).toBe("incomplete");
    expect(sswLeaverCancelState({ ssw_insurance_no: "", ssw_insurance_expiry_date: "2027-01-01" }, undefined, today).kind).toBe("incomplete");
  });

  it("加入者で解約できる期間なら cancelable", () => {
    expect(sswLeaverCancelState({ ssw_insurance_no: "A-1", ssw_insurance_expiry_date: "2027-01-01" }, undefined, today)).toEqual({ kind: "cancelable", expiry: "2027-01-01" });
  });

  it("有効期限から4か月以上たっていると解約できない", () => {
    expect(sswLeaverCancelState({ ssw_insurance_no: "A-1", ssw_insurance_expiry_date: "2026-05-30" }, undefined, today)).toEqual({ kind: "tooLate", expiry: "2026-05-30" });
    // 有効期限＋4か月が今日より後ならまだできる（5/31 + 4か月 = 9/30 は今日なので不可、6/1 なら可）
    expect(sswLeaverCancelState({ ssw_insurance_no: "A-1", ssw_insurance_expiry_date: "2026-05-31" }, undefined, today).kind).toBe("tooLate");
    expect(sswLeaverCancelState({ ssw_insurance_no: "A-1", ssw_insurance_expiry_date: "2026-06-01" }, undefined, today).kind).toBe("cancelable");
  });

  it("解約TODOがあれば（記録が無くても）そのTODOを出す", () => {
    expect(sswLeaverCancelState({ ssw_insurance_no: "", ssw_insurance_expiry_date: null }, todo, today)).toEqual({ kind: "todo", todo });
  });

  it("加入者として数えるのは解約できる人・TODOがある人・期限超過の人", () => {
    expect(isSswLeaverInsured({ kind: "cancelable", expiry: "2027-01-01" })).toBe(true);
    expect(isSswLeaverInsured({ kind: "todo", todo })).toBe(true);
    expect(isSswLeaverInsured({ kind: "tooLate", expiry: "2026-01-01" })).toBe(true);
    expect(isSswLeaverInsured({ kind: "notInsured" })).toBe(false);
    expect(isSswLeaverInsured({ kind: "incomplete" })).toBe(false);
  });
});

describe("sswCancelFormRow・sswCancelFormCells（解約の届出書）", () => {
  const worker = (over: Partial<SswInsuranceWorker> = {}): SswInsuranceWorker =>
    ({
      id: "w1",
      name: "lam thi hue",
      kana: "",
      nationality: "ベトナム",
      gender: "女",
      birth: "1995-01-01",
      status: "退職",
      support: "支援中",
      residence_status: "特定技能1号",
      residence_expiry_date: "2027-09-07",
      residence_permit_date: null,
      leaving_on: "2026-09-30",
      current_organization_id: null,
      messenger_link: "",
      ssw_insurance_link: "",
      ssw_insurance_expiry_date: "2027-09-07",
      ssw_insurance_self_join: false,
      ssw_insurance_no: "B000258964",
      ssw_insurance_declined: false,
      ssw_insurance_declined_on: null,
      ssw_insurance_declined_org_id: null,
      ssw_insurance_note: "",
      ...over,
    }) as SswInsuranceWorker;

  it("氏名は大文字にし、番号・退職日をそのまま持つ", () => {
    const row = sswCancelFormRow({ worker: worker() });
    expect(row).toEqual({ workerId: "w1", name: "LAM THI HUE", certNo: "B000258964", leavingOn: "2026-09-30", problems: [] });
  });

  it("足りない項目を problems に入れる", () => {
    const row = sswCancelFormRow({ worker: worker({ ssw_insurance_no: "", leaving_on: null }) });
    expect(row.problems).toEqual(["被保険者番号", "退職日"]);
  });

  it("1人目は22行目、2人目は26行目に入り、変更日は2行目・○は3行目。合計は人数", () => {
    const rows = [
      sswCancelFormRow({ worker: worker() }),
      sswCancelFormRow({ worker: worker({ id: "w2", name: "VU THI HIEN", ssw_insurance_no: "B000258957", leaving_on: "2026-09-27" }) }),
    ];
    const cells = sswCancelFormCells(rows, "2026-10-22");
    expect(cells.E5).toBe(excelDateSerial("2026-10-22"));
    expect(cells.D22).toBe("B000258964");
    expect(cells.N22).toBe("LAM THI HUE");
    expect(cells.AE23).toBe(excelDateSerial("2026-09-30"));
    expect(cells.X24).toBe("○");
    expect(cells.D26).toBe("B000258957");
    expect(cells.N26).toBe("VU THI HIEN");
    expect(cells.AE27).toBe(excelDateSerial("2026-09-27"));
    expect(cells.X28).toBe("○");
    // 使わない3人目以降の枠は空
    expect(cells.D30).toBe("");
    expect(cells.N58).toBe("");
    expect(cells.AE59).toBe("");
    expect(cells.X60).toBe("");
    expect(cells.AE62).toBe(2);
  });

  it("10人を超えた分は入れず、合計も10", () => {
    const rows = Array.from({ length: 12 }, (_, i) => sswCancelFormRow({ worker: worker({ id: `w${i}`, name: `W${i}` }) }));
    const cells = sswCancelFormCells(rows, "2026-10-22");
    expect(cells.N58).toBe("W9");
    expect(cells.AE62).toBe(10);
    expect(Object.keys(cells).some((k) => k === "N62")).toBe(false);
  });
});

describe("sswStatusOptionsFor（加入と解約で進行中の言い方を分ける）", () => {
  const opt = (name: string, stage: "未着手" | "進行中" | "完了", id = name) => ({
    id,
    kind: "特定技能総合保険" as const,
    stage,
    name,
    sort_no: 1,
  });
  const all = [opt("未着手", "未着手"), opt("申込手続中", "進行中"), opt(SSW_CANCEL_MAILED_STATUS, "進行中"), opt("完了", "完了")];
  it("加入手続きの表には「解約書類郵送済み」を出さない", () => {
    expect(sswStatusOptionsFor("join", all).map((o) => o.name)).toEqual(["未着手", "申込手続中", "完了", "キャンセル"]);
  });
  it("解約手続きの表には「申込手続中」を出さない", () => {
    expect(sswStatusOptionsFor("cancel", all).map((o) => o.name)).toEqual(["未着手", SSW_CANCEL_MAILED_STATUS, "完了", "キャンセル"]);
  });
  it("0194 未適用で「解約書類郵送済み」が無くても、完了の前に足して選べるようにする", () => {
    const old = [opt("未着手", "未着手"), opt("申込手続中", "進行中"), opt("完了", "完了")];
    const list = sswStatusOptionsFor("cancel", old);
    expect(list.map((o) => o.name)).toEqual(["未着手", SSW_CANCEL_MAILED_STATUS, "完了", "キャンセル"]);
    expect(list[1].stage).toBe("進行中");
  });
  it("ほかの構成の選択肢は混ぜない", () => {
    const other = { id: "x", kind: "申請準備" as const, stage: "進行中" as const, name: "書類集め中", sort_no: 1 };
    expect(sswStatusOptionsFor("join", [...all, other]).some((o) => o.name === "書類集め中")).toBe(false);
  });
});

describe("sswCancelMailToText（解約書類の送付先の宛名）", () => {
  it("郵便番号・住所・会社名（御中）・電話を改行で並べる", () => {
    const lines = sswCancelMailToText().split("\n");
    expect(lines[0]).toBe(SSW_CANCEL_MAIL_TO.postal);
    expect(lines[1]).toBe(SSW_CANCEL_MAIL_TO.address);
    expect(lines[2]).toBe(`${SSW_CANCEL_MAIL_TO.company} 御中`);
    expect(lines[3]).toContain(SSW_CANCEL_MAIL_TO.tel);
  });
});

describe("sswPermitInfo（特定技能1号の許可が下りているか）", () => {
  const w = { residence_status: "特定技能1号", residence_permit_date: "2025-04-01" };
  const app = (p: Partial<SswPermitApplication>): SswPermitApplication => ({
    worker_id: "w1", content: "在留資格の変更許可", approved: false, approval_date: null, granted_permit_date: null, visa_at_grant: "", withdrawn_on: null, ...p,
  });
  it("特定技能1号への変更許可・1号の更新許可が下りていれば出す", () => {
    expect(sswPermitInfo(w, [app({ approved: true, granted_permit_date: "2026-11-01", visa_at_grant: "特定技能1号" })])).toMatchObject({ ok: true, kind: "変更許可", permitDate: "2026-11-01" });
    expect(sswPermitInfo(w, [app({ content: "在留期間の更新許可", granted_permit_date: "2026-10-01", visa_at_grant: "特定技能1号更新" })])).toMatchObject({ ok: true, kind: "更新許可" });
  });
  it("申請中で許可がまだなら出さない（在留資格の欄が先に特定技能1号になっていても）", () => {
    const r = sswPermitInfo(w, [app({})]);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("申請中");
  });
  it("最後の許可が特定活動なら出さない", () => {
    expect(sswPermitInfo(w, [app({ granted_permit_date: "2026-05-01", visa_at_grant: "特定活動（特定技能1号以降準備）" })]).ok).toBe(false);
  });
  it("取下げた申請は見ない。申請の記録が無い人は在留許可日と在留資格で判断", () => {
    expect(sswPermitInfo(w, [app({ withdrawn_on: "2026-01-01" })])).toMatchObject({ ok: true, kind: "許可（申請の記録なし）" });
    expect(sswPermitInfo({ residence_status: "特定技能1号", residence_permit_date: null }, []).ok).toBe(false);
  });  it("許可年月日は「許可」を押した日（approval_date）ではなく、在留許可日を使う", () => {
    // 更新許可を押したが、新しいカードの許可年月日はまだ入っていない → 未入力（null）
    const r = sswPermitInfo({ residence_status: "特定技能1号", residence_permit_date: "2025-11-27" }, [
      app({ content: "在留期間の更新許可", approved: true, approval_date: "2026-12-17", application_date: "2026-10-01" }),
    ]);
    expect(r).toMatchObject({ ok: true, kind: "更新許可", permitDate: null });
    // 外国人情報に新しいカードの許可年月日（申請より後）が入っていればそれを使う
    expect(
      sswPermitInfo({ residence_status: "特定技能1号", residence_permit_date: "2026-12-10" }, [
        app({ content: "在留期間の更新許可", approved: true, approval_date: "2026-12-17", application_date: "2026-10-01" }),
      ]).permitDate,
    ).toBe("2026-12-10");
  });
});

describe("キャンセル（TODOを作ったあとに加入しないことになった）", () => {
  it("キャンセルのTODOは完了の扱い", () => {
    const map = sswTodosByWorker(
      [{ id: "t1", todo_no: "TODO-1", kind: "特定技能総合保険", worker_id: "w1", title: "特定技能総合保険の加入手続き", status: "キャンセル" }],
      [],
    );
    expect(map.get("w1")?.join?.done).toBe(true);
  });
});

describe("採用がキャンセルになった人・帰国した人", () => {
  it("加入していなければ一覧に出さない（加入手続きの対象にしない）", () => {
    const base = { residence_status: "特定技能1号", ssw_insurance_expiry_date: null, ssw_insurance_no: "" };
    expect(sswInsuranceState(worker({ ...base, status: "キャンセル" }), "会社負担", "2026-11-08")).toBe("none");
    expect(sswInsuranceState(worker({ ...base, status: "帰国" }), "会社負担", "2026-11-08")).toBe("none");
  });
  it("加入したままなら解約手続きに出す", () => {
    expect(
      sswInsuranceState(worker({ status: "キャンセル", ssw_insurance_expiry_date: "2027-04-07", ssw_insurance_no: "B1" }), "会社負担", "2026-11-08"),
    ).toBe("cancel");
  });
});

describe("sswPermitInfo の所属機関・審査中", () => {
  const w = { residence_status: "特定技能1号", residence_permit_date: "2025-04-01" };
  const base: SswPermitApplication = { worker_id: "w1", content: "在留資格の変更許可", approved: false, approval_date: null, granted_permit_date: null, visa_at_grant: "", withdrawn_on: null };
  it("許可した申請の所属機関を返す", () => {
    expect(sswPermitInfo(w, [{ ...base, granted_permit_date: "2026-09-07", visa_at_grant: "特定技能1号", organization_id: "o1" }]).orgId).toBe("o1");
  });
  it("審査中の申請があれば、許可が下りていても審査中を返す（更新の審査中など）", () => {
    const r = sswPermitInfo(w, [
      { ...base, granted_permit_date: "2025-04-01", visa_at_grant: "特定技能1号", organization_id: "o1" },
      { ...base, content: "在留期間の更新許可", status: "申請済", application_date: "2026-10-30", organization_id: "o2" },
    ]);
    expect(r.ok).toBe(true);
    expect(r.reviewing).toEqual({ orgId: "o2", appliedOn: "2026-10-30", content: "在留期間の更新許可" });
  });
  it("申請前・取下げは審査中にしない", () => {
    expect(sswPermitInfo(w, [{ ...base, status: "申請前" }]).reviewing).toBeNull();
    expect(sswPermitInfo(w, [{ ...base, status: "申請済", withdrawn_on: "2026-10-01" }]).reviewing).toBeNull();
  });
});

describe("解約済み・返戻金の記録", () => {
  const rec = (name: string, amount: number | null, paidOn: string | null = null, salesNo = "") => ({
    name,
    ssw_insurance_refund_amount: amount,
    ssw_insurance_refund_paid_on: paidOn,
    ssw_insurance_refund_sales_no: salesNo,
  });

  it("解約手続きが完了した人と、返戻金・振込日を入れた人を出す", () => {
    expect(isSswRefundRecord(rec("A", null), true)).toBe(true);
    expect(isSswRefundRecord(rec("B", 1320), false)).toBe(true);
    expect(isSswRefundRecord(rec("C", 0), false)).toBe(true); // 返戻金 0円も記録として残す
    expect(isSswRefundRecord(rec("D", null, "2026-12-23"), false)).toBe(true);
    expect(isSswRefundRecord(rec("E", null), false)).toBe(false);
  });

  it("解約売上No.が要るのは返戻金が1円以上で売上No.が空の人", () => {
    expect(needsSswRefundSalesNo(rec("A", 1320))).toBe(true);
    expect(needsSswRefundSalesNo(rec("B", 1320, null, "SP-0000000300"))).toBe(false);
    expect(needsSswRefundSalesNo(rec("C", 0))).toBe(false);
    expect(needsSswRefundSalesNo(rec("D", null))).toBe(false);
  });

  it("振込日が無い人を先頭に、振込日の新しい順・氏名順に並べる", () => {
    const list = [
      rec("B", 1, "2026-12-23"),
      rec("A", 1, "2026-12-23"),
      rec("C", 1, "2027-01-20"),
      rec("D", 1, null),
    ];
    expect([...list].sort(compareSswRefundRecords).map((r) => r.name)).toEqual(["D", "C", "A", "B"]);
  });

  it("返戻金の合計（明細の合計 34,720円）", () => {
    const amounts = [0, 1320, 1320, 3990, 3990, 4100, 5320, 7340, 7340];
    expect(sumSswRefunds(amounts.map((a) => rec("x", a)))).toBe(34720);
    expect(sumSswRefunds([rec("x", null), rec("y", 100)])).toBe(100);
  });
});

describe("保険料（加入タイプA・100％補償期間なし）", () => {
  it("申込サイトの画面の金額。合計は分かる人だけ足し、分からない人数を返す", async () => {
    const { sswPremium, sswPremiumTotal } = await import("./ssw-insurance");
    expect(sswPremium(8)).toBe(6140);
    expect(sswPremium(11)).toBe(8180);
    expect(sswPremium(1)).toBe(1480);
    expect(sswPremium(12)).toBe(8820);
    expect(sswPremium(14)).toBe(9960);
    expect(sswPremium(24)).toBe(15400);
    expect(sswPremium(37)).toBe(22510);
    expect(sswPremium(60)).toBe(35200);
    expect(sswPremium(61)).toBeNull(); // 料金表に無い
    expect(sswPremium(null)).toBeNull();
    expect(sswPremiumTotal([8, 9, 10, 11, null])).toEqual({ total: 28660, counted: 4, unknown: 1 });
  });
});

describe("sswEffectiveStartOn（保険始期希望日をまとめて変更したとき）", () => {
  it("手で入れた保険始期希望日があればそれを使う", () => {
    expect(
      sswEffectiveStartOn({ ssw_insurance_paid_on: "2026-12-01", ssw_insurance_start_on: "2026-12-10", ssw_insurance_expiry_date: "2026-09-25" }),
    ).toBe("2026-12-10");
  });
  it("無ければ振込日から出す", () => {
    expect(
      sswEffectiveStartOn({ ssw_insurance_paid_on: "2026-12-01", ssw_insurance_start_on: null, ssw_insurance_expiry_date: null }),
    ).toBe("2026-12-02");
  });
  it("前の加入の保険始期（いまの保険の有効期限より前）は使わない", () => {
    expect(
      sswEffectiveStartOn({ ssw_insurance_paid_on: "2026-12-01", ssw_insurance_start_on: "2025-09-26", ssw_insurance_expiry_date: "2026-09-25" }),
    ).toBe("2026-12-02");
  });
});

describe("在留期間が2年以上の人は在留期限まで申し込む", () => {
  it("上限の月数は在留期間で変わる", () => {
    expect(sswApplyMaxMonths("1年")).toBe(12);
    expect(sswApplyMaxMonths("6月")).toBe(12);
    expect(sswApplyMaxMonths("")).toBe(12);
    expect(sswApplyMaxMonths("2年")).toBe(37);
    expect(sswApplyMaxMonths("３年")).toBe(37);
  });
  it("2年の人は在留期限までの月数になる（12ヶ月で止まらない）", () => {
    expect(sswInsuranceMonths("2026-12-20", "2028-12-09")).toBe(12);
    expect(sswInsuranceMonths("2026-12-20", "2028-12-09", sswApplyMaxMonths("2年"))).toBe(24);
    expect(isSswMonthsCapped("2026-12-20", "2028-12-09", sswApplyMaxMonths("2年"))).toBe(false);
    expect(isSswMonthsCapped("2026-12-20", "2028-12-09")).toBe(true);
  });
});

describe("sswResidenceStatusLabel（在留資格の表示）", () => {
  it("特定技能1号かどうか", () => {
    expect(sswResidenceStatusLabel("特定技能1号")).toEqual({ text: "特定技能1号", is1go: true });
    expect(sswResidenceStatusLabel("特定技能１号")).toMatchObject({ is1go: true });
    expect(sswResidenceStatusLabel("特定技能2号")).toMatchObject({ is1go: false });
    expect(sswResidenceStatusLabel("特定活動（特定技能1号以降準備）")).toMatchObject({ is1go: false });
    expect(sswResidenceStatusLabel("")).toEqual({ text: "在留資格 未登録", is1go: false });
  });
});

describe("sswBilledPremium（請求書作成の保険No.の下の保険料）", () => {
  const base = { residence_permit_date: "2026-12-04", residence_expiry_date: "2027-12-04", residence_period: "1年" };
  it("振込日から保険始期・月数・保険料を出す", () => {
    expect(sswBilledPremium({ ...base, ssw_insurance_paid_on: "2026-12-18" })).toEqual({ startOn: "2026-12-21", months: 12, yen: 8820 });
  });
  it("振込日より後の保険始期希望日を入れていればそれを使う", () => {
    expect(sswBilledPremium({ ...base, ssw_insurance_paid_on: "2026-12-18", ssw_insurance_start_on: "2027-03-01" })).toMatchObject({ startOn: "2027-03-01", months: 10, yen: 7500 });
  });
  it("在留期間2年の人は在留期限まで", () => {
    expect(sswBilledPremium({ residence_permit_date: "2026-12-09", residence_expiry_date: "2028-12-09", residence_period: "2年", ssw_insurance_paid_on: "2026-12-18" })).toMatchObject({ months: 24, yen: 15400 });
  });
  it("振込日が無ければ出さない", () => {
    expect(sswBilledPremium(base)).toBeNull();
  });
});

describe("保険期間を手で直す（0249）", () => {
  const w = { residence_permit_date: "2026-12-04", residence_expiry_date: "2027-12-04", residence_period: "1年" };
  it("直したときと同じ保険始期なら手入力の月数を使う", () => {
    const m = { ...w, ssw_insurance_months: 6, ssw_insurance_months_start: "2026-12-21" };
    expect(sswManualMonths(m, "2026-12-21")).toBe(6);
    expect(sswWorkerMonths(m, "2026-12-21")).toBe(6);
  });
  it("保険始期が変わったら自動の計算に戻る", () => {
    const m = { ...w, ssw_insurance_months: 6, ssw_insurance_months_start: "2026-12-21" };
    expect(sswManualMonths(m, "2027-01-05")).toBeNull();
    expect(sswWorkerMonths(m, "2027-01-05")).toBe(11);
  });
  it("請求書作成の保険料にも手入力の月数を使う", () => {
    expect(
      sswBilledPremium({ ...w, ssw_insurance_paid_on: "2026-12-18", ssw_insurance_months: 6, ssw_insurance_months_start: "2026-12-21" }),
    ).toEqual({ startOn: "2026-12-21", months: 6, yen: 4830 });
  });
});

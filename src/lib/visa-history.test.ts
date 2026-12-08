import { describe, expect, it } from "vitest";
import {
  dropHiddenPermits,
  attachVisaHistoryDocs,
  buildVisaHistory,
  groupVisaHistoryByOrg,
  NO_ORG_GROUP,
  orgAtDate,
  visaHistoryInPeriod,
  visaHistoryForCurrentOrg,
  grantLabel,
  statusFromContent,
  type VisaHistoryApplication,
  hiddenVisaHistory,
  visaStatusKey,
} from "./visa-history";

const app = (over: Partial<VisaHistoryApplication>): VisaHistoryApplication => ({
  content: "",
  approved: true,
  approval_date: null,
  granted_permit_date: null,
  granted_expiry_date: null,
  granted_card_no: "",
  visa_at_grant: "",
  ...over,
});

describe("grantLabel", () => {
  it("申請の内容で言い方を変える", () => {
    expect(grantLabel("特定技能1号", "在留期間更新許可")).toBe("特定技能1号 更新許可");
    expect(grantLabel("特定技能1号", "在留資格変更許可（特定技能）")).toBe("特定技能1号 ビザ許可");
    expect(grantLabel("特定技能1号", "在留資格認定証明書交付")).toBe("特定技能1号 認定");
    expect(grantLabel("", "在留期間更新許可")).toBe("在留資格 更新許可");
  });
});

describe("statusFromContent", () => {
  it("許可時の在留資格が入っていないときは申請の内容から読む", () => {
    expect(statusFromContent("在留資格変更許可（特定技能）")).toBe("特定技能");
    expect(statusFromContent("特定活動ビザ更新の申請")).toBe("特定活動");
    expect(statusFromContent("在留期間更新許可")).toBe("");
  });
});

describe("buildVisaHistory", () => {
  it("申請一覧・在留カードの記録・今の在留カードを、許可日の古い順に並べる", () => {
    const rows = buildVisaHistory({
      apps: [
        app({
          content: "在留資格変更許可（特定活動）",
          granted_permit_date: "2023-10-05",
          granted_expiry_date: "2024-04-05",
          granted_card_no: "AA11111111AA",
          visa_at_grant: "特定活動",
        }),
        app({
          content: "在留資格変更許可（特定技能）",
          granted_permit_date: "2024-04-23",
          granted_expiry_date: "2025-04-23",
          granted_card_no: "BB22222222BB",
          visa_at_grant: "特定技能1号",
        }),
      ],
      cards: [
        {
          residence_card_no: "CC33333333CC",
          residence_status: "特定技能1号",
          residence_permit_date: "2025-04-23",
          residence_expiry_date: "2026-04-23",
        },
      ],
      current: {
        residence_card_no: "LJ8268506RD",
        residence_status: "特定技能1号",
        residence_permit_date: "2026-04-23",
        residence_expiry_date: "2027-04-23",
        residence_period: "1年",
      },
    });

    expect(rows.map((r) => [r.permitDate, r.label])).toEqual([
      ["2023-10-05", "特定活動 ビザ許可"],
      ["2024-04-23", "特定技能1号 ビザ許可"],
      ["2025-04-23", "特定技能1号 ビザ許可"],
      ["2026-04-23", "特定技能1号 ビザ許可"],
    ]);
    // いちばん新しい行が今の在留カード
    expect(rows[3]).toMatchObject({ cardNo: "LJ8268506RD", isCurrent: true });
    expect(rows[0].expiryDate).toBe("2024-04-05");
  });

  it("同じ許可が申請一覧とカードの記録の両方にあってもまとめる（更新の言い方を残す）", () => {
    const rows = buildVisaHistory({
      apps: [
        app({
          content: "在留期間更新許可",
          granted_permit_date: "2026-04-23",
          visa_at_grant: "特定技能1号",
        }),
      ],
      cards: [
        {
          residence_card_no: "LJ8268506RD",
          residence_status: "特定技能1号",
          residence_permit_date: "2026-04-23",
          residence_expiry_date: "2027-04-23",
        },
      ],
      current: null,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      label: "特定技能1号 更新許可",
      expiryDate: "2027-04-23",
      cardNo: "LJ8268506RD",
    });
  });

  it("在留資格に「更新」まで書かれた申請も、同じ日の今の在留カードとまとめる", () => {
    const rows = buildVisaHistory({
      apps: [
        app({ content: "在留期間の更新許可", granted_permit_date: "2026-08-05", granted_expiry_date: "2028-08-29", visa_at_grant: "特定技能1号更新" }),
      ],
      cards: [],
      current: {
        residence_card_no: "LJ33737229RG",
        residence_status: "特定技能1号",
        residence_permit_date: "2026-08-05",
        residence_expiry_date: "2028-08-29",
        residence_period: "2年",
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "特定技能1号", label: "特定技能1号 更新許可", cardNo: "LJ33737229RG", isCurrent: true });
    expect(visaStatusKey("特定技能１号 更新許可")).toBe("特定技能1号");
    expect(visaStatusKey("特定技能1号")).toBe("特定技能1号");
  });

  it("許可日が無い申請・許可されていない申請は出さない", () => {
    const rows = buildVisaHistory({
      apps: [
        app({ content: "在留期間更新許可", approved: false, visa_at_grant: "特定技能1号" }),
        app({ content: "在留期間更新許可", approved: false, approval_date: "2026-01-05" }),
      ],
      cards: [],
      current: null,
    });
    expect(rows).toEqual([]);
  });

  it("手で入れた分は、自動で出る分より優先して出る", () => {
    const rows = buildVisaHistory({
      apps: [
        app({
          content: "在留期間更新許可",
          granted_permit_date: "2026-04-23",
          granted_expiry_date: "2027-04-23",
          visa_at_grant: "特定技能1号",
        }),
      ],
      cards: [],
      current: null,
      manual: [
        {
          id: "m1",
          permit_date: "2022-06-01",
          status: "特定活動",
          kind: "ビザ許可",
          expiry_date: "2023-06-01",
          card_no: "ZZ00000000ZZ",
          note: "紙の記録から入力",
        },
        // 自動で出る分と同じ許可日・在留資格。手で入れたほうに差し替わる
        {
          id: "m2",
          permit_date: "2026-04-23",
          status: "特定技能1号",
          kind: "更新許可",
          expiry_date: "2027-04-23",
          card_no: "LJ8268506RD",
          note: "",
        },
      ],
    });
    expect(rows.map((r) => [r.permitDate, r.label, r.manualId])).toEqual([
      ["2022-06-01", "特定活動 ビザ許可", "m1"],
      ["2026-04-23", "特定技能1号 更新許可", "m2"],
    ]);
    expect(rows[1].cardNo).toBe("LJ8268506RD");
  });

  it("在留許可日が無い申請は許可日で並べる", () => {
    const rows = buildVisaHistory({
      apps: [app({ content: "在留期間更新許可", approved: true, approval_date: "2022-06-01" })],
      cards: [],
      current: null,
    });
    expect(rows[0].permitDate).toBe("2022-06-01");
  });
});

describe("attachVisaHistoryDocs", () => {
  const docs = [
    { kind: "在留カード", url: "card-2024", date: "2024-04-25" },
    { kind: "指定書", url: "shitei-2024", date: "2024-04-26" },
    { kind: "在留カード", url: "card-2026", date: "2026-04-24" },
    { kind: "在留カード", url: "card-2026-new", date: "2026-05-01" },
    // 最初の許可より前に登録した画像は、どの許可にも付けない
    { kind: "在留カード", url: "card-old", date: "2023-01-01" },
  ];

  it("その許可の日から次の許可の前日までに登録した画像を結び付ける", () => {
    const rows = attachVisaHistoryDocs(
      [{ permitDate: "2024-04-23" }, { permitDate: "2026-04-23" }],
      docs,
    );
    expect(rows[0]).toMatchObject({
      residenceCardUrl: "card-2024",
      designationUrl: "shitei-2024",
    });
    // いちばん新しい許可は、それ以降でいちばん新しい画像
    expect(rows[1]).toMatchObject({ residenceCardUrl: "card-2026-new", designationUrl: "" });
  });

  it("許可の日より前の画像しか無ければ空のまま", () => {
    const rows = attachVisaHistoryDocs([{ permitDate: "2026-04-23" }], [
      { kind: "在留カード", url: "card-old", date: "2023-01-01" },
    ]);
    expect(rows[0].residenceCardUrl).toBe("");
  });
});

describe("orgAtDate / groupVisaHistoryByOrg", () => {
  const histories = [
    { org_name: "有限会社 國崎青果", start_date: "2024-04-01", end_date: "2026-08-09", visa: "特定技能1号" },
    { org_name: "西田 博幸", start_date: "2026-08-12", end_date: null, visa: "特定技能1号" },
    // 本国での職歴は所属機関として使わない
    { org_name: "ベトナムの会社", start_date: "2020-01-01", end_date: "2023-12-31", visa: "本国での職歴" },
  ];

  it("その許可の日に在籍していた会社を返す", () => {
    expect(orgAtDate(histories, "2025-04-23")).toBe("有限会社 國崎青果");
    expect(orgAtDate(histories, "2026-09-01")).toBe("西田 博幸");
    // どの在籍期間にも入らない日（入社前・在籍の切れ目）は空
    expect(orgAtDate(histories, "2026-08-10")).toBe("");
    expect(orgAtDate(histories, "2021-05-05")).toBe("");
  });

  it("所属機関ごとにまとめ、いちばん古い許可の順に並べる", () => {
    const groups = groupVisaHistoryByOrg(
      [
        { permitDate: "2026-09-15" },
        { permitDate: "2024-04-23" },
        { permitDate: "2025-04-23" },
        { permitDate: "2021-05-05" }, // 在籍期間に当てはまらない
      ],
      histories,
    );
    expect(groups.map((g) => [g.org, g.rows.map((r) => r.permitDate)])).toEqual([
      ["有限会社 國崎青果", ["2024-04-23", "2025-04-23"]],
      ["西田 博幸", ["2026-09-15"]],
      [NO_ORG_GROUP, ["2021-05-05"]],
    ]);
  });
});

describe("visaHistoryInPeriod", () => {
  const rows = [
    { permitDate: "2026-04-23" }, // 入社の前に受けた許可。在籍中もこれを使っていた
    { permitDate: "2026-08-10" }, // 転職後に受けた許可
  ];

  it("在籍期間の前に受けた許可でも、期間中に使っていれば含める", () => {
    expect(visaHistoryInPeriod(rows, "2026-05-01", "2026-08-09")).toEqual([
      { permitDate: "2026-04-23" },
    ]);
  });

  it("今の在籍（終わりなし）は、その時点で使っている許可を含める", () => {
    expect(visaHistoryInPeriod(rows, "2026-08-12", "")).toEqual([{ permitDate: "2026-08-10" }]);
  });

  it("在籍中に更新した場合は、どちらの許可も含める", () => {
    const many = [{ permitDate: "2024-04-23" }, { permitDate: "2025-04-23" }, { permitDate: "2026-08-10" }];
    expect(visaHistoryInPeriod(many, "2024-05-01", "2026-08-09")).toEqual([
      { permitDate: "2024-04-23" },
      { permitDate: "2025-04-23" },
    ]);
  });
});

describe("visaHistoryForCurrentOrg", () => {
  const rows = [{ permitDate: "2025-11-21" }, { permitDate: "2026-05-28" }];
  const histories = [
    { org_name: "井上 洋介", start_date: "2025-11-21", end_date: "2026-05-27", visa: "特定活動（特定技能1号移行準備）" },
    { org_name: "井上 洋介", start_date: "2026-05-28", end_date: null, visa: "特定技能1号" },
  ];
  const same = (a: string, b: string) => a.replace(/[\s　]/g, "") === b.replace(/[\s　]/g, "");
  it("在籍の始まりが遅く取れても、職歴の上でその機関にいた日の許可は載せる", () => {
    expect(visaHistoryForCurrentOrg(rows, histories, "井上　洋介", "2026-05-28", same).map((r) => r.permitDate)).toEqual([
      "2025-11-21",
      "2026-05-28",
    ]);
  });
  it("別の会社にいた日の許可は、在籍の始まりより前なら載せない", () => {
    const other = [{ org_name: "前の農園", start_date: "2025-01-01", end_date: "2026-05-27", visa: "特定技能1号" }, histories[1]];
    expect(visaHistoryForCurrentOrg(rows, other, "井上　洋介", "2026-05-28", same).map((r) => r.permitDate)).toEqual(["2026-05-28"]);
  });
});

describe("削除（非表示）した自動の行", () => {
  it("hidden の手入力があれば、同じ許可日＋在留資格の自動の行を履歴から外す", () => {
    const rows = buildVisaHistory({
      apps: [],
      cards: [{ residence_permit_date: "2024-05-01", residence_status: "特定技能1号", residence_expiry_date: "2025-05-01", residence_card_no: "AB1" }],
      current: null,
      manual: [{ id: "h1", permit_date: "2024-05-01", status: "特定技能1号", kind: "", expiry_date: null, card_no: "", note: "", hidden: true }],
    });
    expect(rows).toEqual([]);
    expect(hiddenVisaHistory([{ id: "h1", permit_date: "2024-05-01", status: "特定技能1号", kind: "", expiry_date: null, card_no: "", note: "", hidden: true }, { id: "m1", permit_date: "2023-01-01", status: "特定活動", kind: "ビザ許可", expiry_date: null, card_no: "", note: "" }]).map((m) => m.id)).toEqual(["h1"]);
  });
});

describe("在留資格が空の許可（申請一覧の許可欄）", () => {
  it("同じ許可日の在留カードの行とまとめ、2行にしない", async () => {
    const { buildVisaHistory } = await import("./visa-history");
    const rows = buildVisaHistory({
      apps: [
        {
          content: "在留資格変更許可",
          approved: true,
          approval_date: "2026-12-01",
          granted_permit_date: "2026-12-01",
          granted_expiry_date: "2027-12-01",
          granted_card_no: "LJ46874893RG",
          visa_at_grant: "",
        },
      ],
      cards: [],
      current: {
        residence_card_no: "LJ46874893RG",
        residence_status: "特定技能2号",
        residence_permit_date: "2026-12-01",
        residence_expiry_date: "2027-12-01",
        residence_period: "",
      },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "特定技能2号", label: "特定技能2号 ビザ許可", isCurrent: true });
  });

  it("在留カード番号が違えば別の許可として残す", async () => {
    const { buildVisaHistory } = await import("./visa-history");
    const rows = buildVisaHistory({
      apps: [
        { content: "", approved: true, approval_date: "2026-12-01", granted_permit_date: "2026-12-01", granted_expiry_date: null, granted_card_no: "AA00000000AA", visa_at_grant: "" },
      ],
      cards: [],
      current: { residence_card_no: "LJ46874893RG", residence_status: "特定技能2号", residence_permit_date: "2026-12-01", residence_expiry_date: null, residence_period: "" },
    });
    expect(rows).toHaveLength(2);
  });
});

describe("dropHiddenPermits（在留資格の履歴で削除した許可を外す）", () => {
  const p = (workerId: string, permitDate: string, visa: string) => ({ workerId, permitDate, visa, content: "" });
  it("同じ人・同じ許可日・同じ在留資格の許可を外す（更新・全角の書き方の違いは同じとみなす）", () => {
    const permits = [p("A", "2026-11-11", "特定技能１号"), p("A", "2026-12-07", "特定技能1号"), p("B", "2026-11-11", "特定技能1号")];
    expect(dropHiddenPermits(permits, [p("A", "2026-11-11", "特定技能1号更新")])).toEqual([permits[1], permits[2]]);
  });
  it("在留資格が空の許可は、同じ許可日に削除の印があれば外す。在留資格が違う許可は残す", () => {
    const permits = [p("A", "2026-11-11", ""), p("A", "2026-11-11", "特定活動")];
    expect(dropHiddenPermits(permits, [p("A", "2026-11-11", "特定技能1号")])).toEqual([permits[1]]);
  });
  it("削除の印が無ければそのまま", () => {
    const permits = [p("A", "2026-11-11", "特定技能1号")];
    expect(dropHiddenPermits(permits, [])).toBe(permits);
  });
});

import { describe, expect, it } from "vitest";
import {
  rosterOrderRows,
  summarizeMonthlyBilling,
  type BillingOrg,
  type BillingWorker,
} from "./monthly-billing";
import { checkInvoiceLines } from "./invoice-pdf-check";
import {
  ROSTER_HEADERS,
  billingFileName,
  leftThisMonthSheet,
  monthlyBillingSheets,
  orgBillingSheets,
  permittedThisMonthSheet,
  summarySheet,
} from "./monthly-billing-sheets";

const MONTH = "2026-07";

function worker(over: Partial<BillingWorker> & { name: string }): BillingWorker {
  return {
    id: over.name,
    kana: "",
    nationality: "ベトナム",
    gender: "男",
    birth: "1995-09-13",
    residence_status: "特定技能1号",
    residence_card_no: "LJ20522488RG",
    residence_permit_date: "2025-01-01",
    residence_expiry_date: "2027-01-01",
    employment_start_on: "2025-01-01",
    assigned_office: "熊本",
    residence_note: "社宅",
    recurring_sales_no: "SP-0000000225",
    current_organization_id: "org-1",
    support: "支援対象",
    status: "在籍中",
    residence_renewal_status: "",
    leaving_on: null,
    org_employment_starts: [],
    leaving_org_name: "",
    past_recurring_sales: [],
    ...over,
  };
}

const orgs: BillingOrg[] = [
  { id: "org-1", name: "有限会社　國崎青果", intake: { support_fee: "15000" } } as BillingOrg,
  { id: "org-2", name: "（通貨💰）髙濱　伸吉", intake: { support_fee: "10000" } } as BillingOrg,
];

const billing = summarizeMonthlyBilling(
  [
    worker({ name: "BOEURN DANY" }),
    worker({ name: "LONH SOULIM", leaving_on: "2026-07-10" }),
    worker({ name: "NGUYEN QUANG LAN", current_organization_id: "org-2" }),
  ],
  orgs,
  MONTH,
);

describe("summarySheet", () => {
  it("サマリーは機関ごとの人数・当月退職・請求額合計に合計行がつく", () => {
    const sheet = summarySheet(billing);
    expect(sheet.name).toBe("サマリー");
    expect(sheet.rows[0]).toEqual(["在籍名簿サマリー"]);
    expect(sheet.rows[1]).toEqual(["基準日", "2026-07-31"]);
    expect(sheet.rows[3]).toEqual(["所属機関", "掲載人数", "うち当月退職", "支援費請求額合計"]);
    // 15000 + 4830（483円×10日）
    expect(sheet.rows[4]).toEqual(["（通貨💰）髙濱　伸吉", 1, 0, 10000]);
    expect(sheet.rows[5]).toEqual(["有限会社　國崎青果", 2, 1, 19830]);
    expect(sheet.rows[6]).toEqual(["合計", 3, 1, 29830]);
  });
});

describe("orgBillingSheets（収入印紙代シート）", () => {
  it("当月許可者の印紙代があれば別シートで一覧と合計を付ける", () => {
    const b = { month: "2026-11", monthEndOn: "2026-11-30", orgs: [], unpriced: [] } as never;
    const org = { organizationId: "o1", organizationName: "テスト農園", rows: [] } as never;
    expect(orgBillingSheets(org, b)).toHaveLength(1);
    const sheets = orgBillingSheets(org, b, [
      { permitDate: "2026-11-05", workerName: "A", content: "在留期間の更新許可", amount: 6000, payer: "本人負担", billed: false, note: "印紙代は本人負担です。" },
      { permitDate: "2026-11-10", workerName: "B", content: "在留資格の変更許可", amount: 6000, payer: "会社負担", billed: true, note: "" },
    ]);
    expect(sheets).toHaveLength(2);
    expect(sheets[1].name).toBe("収入印紙代");
    const rows = sheets[1].rows;
    expect(rows[3]).toEqual([1, "2026-11-05", "A", "在留期間の更新許可", 6000, "本人負担", "請求しない", "印紙代は本人負担です。"]);
    expect(rows.at(-2)?.[4]).toBe(12000);
    expect(rows.at(-1)?.[4]).toBe(6000);
  });
});

describe("orgBillingSheets", () => {
  it("機関ごとの在籍名簿は見出しと1人1行", () => {
    const kunisaki = billing.orgs.find((o) => o.organizationId === "org-1")!;
    const [sheet] = orgBillingSheets(kunisaki, billing);
    expect(sheet.name).toBe("有限会社　國崎青果");
    expect(sheet.rows[0]).toEqual(["在籍名簿（有限会社　國崎青果）"]);
    expect(sheet.rows[1]).toEqual(["基準日", "2026-07-31", "掲載人数", "2名（うち当月退職 1名）"]);
    expect(sheet.rows[3]).toEqual([...ROSTER_HEADERS]);

    const [first, second] = sheet.rows.slice(4, 6);
    expect(first[1]).toBe("BOEURN DANY");
    expect(sheet.rows[3][3]).toBe("社員コード"); // フリガナのすぐ後ろ
    expect(first[3]).toBe(""); // 社員コードが未登録なら空
    expect(first[15]).toBe("SP-0000000225"); // 定期売上No.
    expect(first[16]).toBe(15000); // 支援代（月額）
    expect(first[17]).toBe("2026-07-01〜2026-07-31");
    expect(first[18]).toBe("31/31");
    expect(first[19]).toBe("満額");
    expect(first[20]).toBe(15000);
    expect(first[21]).toBe("在籍中");

    expect(second[1]).toBe("LONH SOULIM");
    expect(second[19]).toBe("退職日まで日割");
    expect(second[20]).toBe(4830);
    expect(second[21]).toBe("退職");
    expect(second[22]).toBe("2026-07-10");

    // 末尾に合計行
    expect(sheet.rows[sheet.rows.length - 1][20]).toBe(19830);
  });

  it("その月に許可が下りた人は当月許可に印がつく", () => {
    const b = summarizeMonthlyBilling(
      [
        worker({
          name: "CHU THI SAM",
          residence_permit_date: "2026-07-17",
          employment_start_on: "2026-07-18",
        }),
      ],
      orgs,
      MONTH,
    );
    const [sheet] = orgBillingSheets(b.orgs[0], b);
    const row = sheet.rows[4];
    expect(row[9]).toBe("2026-07-18"); // 雇用開始（許可日の前の列）
    expect(row[10]).toBe("2026-07-17"); // 在留許可日
    expect(row[11]).toBe("⭕"); // 当月許可
    expect(row[19]).toBe("許可日から日割");
    expect(row[20]).toBe(7245); // 1日あたり 15000÷31 = 483（切り捨て）× 15日
  });

  it("在籍名簿は雇用開始日の古い順に並ぶ（未登録は最後）", () => {
    const b = summarizeMonthlyBilling(
      [
        worker({ name: "AAA", employment_start_on: "2026-05-01" }),
        worker({ name: "BBB", employment_start_on: "" }),
        worker({ name: "CCC", employment_start_on: "2025-04-01" }),
      ],
      orgs,
      MONTH,
    );
    const [sheet] = orgBillingSheets(b.orgs[0], b);
    expect(sheet.rows.slice(4, 7).map((r) => r[1])).toEqual(["CCC", "AAA", "BBB"]);
    // No. は並べ替えたあとの順番で振る
    expect(sheet.rows.slice(4, 7).map((r) => r[0])).toEqual([1, 2, 3]);
  });

  it("エクセルのNo.と、請求書と照合で押すNo.が一致する", () => {
    // 名簿のNo.は rosterOrderRows の並びで振る。エクセルと照合で違う並びを使うと
    // PDFに押すNo.がずれるため、同じ番号になることをここで固定する
    const b = summarizeMonthlyBilling(
      [
        worker({ name: "AAA", employment_start_on: "2026-05-01" }),
        worker({ name: "BBB", employment_start_on: "" }),
        worker({ name: "CCC", employment_start_on: "2025-04-01" }),
      ],
      orgs,
      MONTH,
    );
    const org = b.orgs[0];
    const [sheet] = orgBillingSheets(org, b);
    // エクセルの「No. → 氏名」
    const excel = new Map(
      sheet.rows.slice(4, 7).map((r) => [r[0] as number, r[1] as string]),
    );

    // 照合（PDFに押すNo.）。摘要は「◯◯さん　特定技能　7月分の支援代」の形
    const line = (name: string) => ({
      page: 0,
      x: 60,
      y: 700,
      text: `${name}さん　特定技能　7月分の支援代 1人 15,000 15,000`,
    });
    const checked = checkInvoiceLines(rosterOrderRows(org), [
      line("AAA"),
      line("BBB"),
      line("CCC"),
    ]);
    for (const m of checked.matched) {
      expect(excel.get(m.no)).toBe(m.name);
    }
    expect(checked.matched).toHaveLength(3);
    expect(checked.missing).toEqual([]);
  });
});

describe("monthlyBillingSheets / billingFileName", () => {
  it("サマリー・当月許可者・当月退職者のあとに機関ごとの名簿が並ぶ", () => {
    const sheets = monthlyBillingSheets(billing);
    expect(sheets.map((s) => s.name)).toEqual([
      "サマリー",
      "当月許可者",
      "当月退職者",
      "（通貨💰）髙濱　伸吉",
      "有限会社　國崎青果",
    ]);
  });

  it("ファイル名に年月（と機関名）が入る", () => {
    expect(billingFileName(billing)).toBe("在籍名簿_2026年7月.xlsx");
    expect(billingFileName(billing, "有限会社　國崎青果")).toBe(
      "在籍名簿_2026年7月_有限会社　國崎青果.xlsx",
    );
  });
});

describe("当月許可者・当月退職者のシート", () => {
  // 新規（許可日から日割）・更新（満額（更新月））・前月以前の許可・当月退職を混ぜる
  const mixed = summarizeMonthlyBilling(
    [
      worker({ name: "以前から在籍" }), // 許可日2025-01-01。許可者リストには載らない
      worker({
        name: "新規のひと",
        residence_permit_date: "2026-07-24",
        employment_start_on: "2026-08-01",
      }),
      worker({
        name: "更新のひと",
        residence_permit_date: "2026-07-08",
        employment_start_on: "2025-07-28",
      }),
      worker({ name: "退職のひと", leaving_on: "2026-07-10" }),
    ],
    orgs,
    MONTH,
  );

  it("当月許可者は許可日が対象月の人だけ・許可日の古い順", () => {
    const sheet = permittedThisMonthSheet(mixed);
    expect(sheet.name).toBe("当月許可者");
    const names = sheet.rows.slice(4).map((r) => r[2]);
    expect(names).toEqual(["更新のひと", "新規のひと"]); // 7/8 → 7/24
    // 新規と更新は区分で見分けられる
    const kinds = sheet.rows.slice(4).map((r) => r[11]);
    expect(kinds).toEqual(["満額（更新月）", "許可日から日割"]);
    expect(sheet.rows[1]).toContain("2名");
  });

  it("当月退職者は退職日が対象月の人だけ", () => {
    const sheet = leftThisMonthSheet(mixed);
    expect(sheet.name).toBe("当月退職者");
    const rows = sheet.rows.slice(4);
    expect(rows.map((r) => r[2])).toEqual(["退職のひと"]);
    expect(rows[0][6]).toBe("2026-07-10"); // 退職日
    expect(sheet.rows[1]).toContain("1名");
  });

  it("該当者がいなければその旨を書く", () => {
    const none = summarizeMonthlyBilling([worker({ name: "以前から在籍" })], orgs, MONTH);
    expect(permittedThisMonthSheet(none).rows.at(-1)).toEqual([
      "当月に在留許可が下りた方はいません。",
    ]);
    expect(leftThisMonthSheet(none).rows.at(-1)).toEqual(["当月に退職された方はいません。"]);
  });

  it("ブックはサマリー・当月許可者・当月退職者・機関ごとの名簿の順に並ぶ", () => {
    const sheets = monthlyBillingSheets(mixed);
    expect(sheets.slice(0, 3).map((s) => s.name)).toEqual([
      "サマリー",
      "当月許可者",
      "当月退職者",
    ]);
  });
});

import { describe, expect, it } from "vitest";
import {
  sortedFinancialIndices,
  councilSubmissionsLine,
  FINANCIAL_DEFAULT_ROWS,
  digitsOnly,
  emptyLodging,
  emptyOrganizationIntake,
  financialAmountText,
  financialSalesText,
  financialTermLabel,
  formatYen,
  isOrgStaff,
  lodgingContractKind,
  normalizeOrganizationIntake,
  orgStaffLabel,
  flexDocsAlert,
  flexDocsValidUntil,
  formatHoursDecimal,
  ownedMonthlyRent,
  parseAmount,
  parseHoursMinutes,
  weeklyHoursText,
  perResidentCost,
  reverseLodgingCost,
  suggestedUsefulYears,
} from "./organization-intake";

describe("parseHoursMinutes", () => {
  it("「173時間20分」を小数の時間に直す", () => {
    expect(parseHoursMinutes("173時間20分")).toBeCloseTo(173.333, 2);
    expect(parseHoursMinutes("173:20")).toBeCloseTo(173.333, 2);
    expect(parseHoursMinutes("１７３：２０")).toBeCloseTo(173.333, 2);
    expect(parseHoursMinutes("173時間")).toBe(173);
  });

  it("小数のままの入力もそのまま読む", () => {
    expect(parseHoursMinutes("173.3")).toBe(173.3);
    expect(parseHoursMinutes("2080")).toBe(2080);
  });

  it("時間と読めなければ null", () => {
    expect(parseHoursMinutes("")).toBeNull();
    expect(parseHoursMinutes("173時間70分")).toBeNull();
    expect(parseHoursMinutes("約173時間")).toBeNull();
  });

  it("表示は小数1桁に丸める", () => {
    expect(formatHoursDecimal(173 + 20 / 60)).toBe("173.3");
    expect(formatHoursDecimal(173)).toBe("173");
  });
});

describe("suggestedUsefulYears", () => {
  it("新品は木造住宅の法定耐用年数22年", () => {
    expect(suggestedUsefulYears("新品", "")).toBe(22);
  });

  it("中古は簡便法（築年数から計算・年未満切捨て）", () => {
    // 一部経過: (22−10)＋10×0.2 = 14
    expect(suggestedUsefulYears("中古", "10")).toBe(14);
    // 全部経過: 22×0.2 = 4.4 → 4
    expect(suggestedUsefulYears("中古", "25")).toBe(4);
  });

  it("中古で築年数が未入力なら出さない・未選択も出さない", () => {
    expect(suggestedUsefulYears("中古", "")).toBeNull();
    expect(suggestedUsefulYears("", "10")).toBeNull();
  });
});

describe("reverseLodgingCost", () => {
  it("1人あたり家賃×最大入居人数×耐用年数×12でかかった費用の想定額を逆算する", () => {
    expect(reverseLodgingCost("13000", "6", "15")).toBe(14_040_000);
    expect(reverseLodgingCost("10,000円", "3", "22")).toBe(7_920_000);
  });

  it("家賃・入居人数・耐用年数のどれかが無ければ出さない", () => {
    expect(reverseLodgingCost("", "6", "15")).toBeNull();
    expect(reverseLodgingCost("13000", "", "15")).toBeNull();
    expect(reverseLodgingCost("13000", "6", "")).toBeNull();
  });
});

describe("flexDocsValidUntil", () => {
  it("開始日から1年間（開始日＋1年−1日）", () => {
    expect(flexDocsValidUntil("2026-04-01")).toBe("2027-03-31");
    expect(flexDocsValidUntil("2026-01-01")).toBe("2026-12-31");
  });

  it("うるう日も正しく扱う", () => {
    expect(flexDocsValidUntil("2028-02-29")).toBe("2029-02-28");
  });

  it("日付と読めなければ空", () => {
    expect(flexDocsValidUntil("")).toBe("");
    expect(flexDocsValidUntil("2026/04/01")).toBe("");
  });
});

describe("normalizeOrganizationIntake", () => {
  it("空のjsonb（{}）から全キーを補完する", () => {
    const intake = normalizeOrganizationIntake({});
    expect(intake).toEqual(emptyOrganizationIntake());
    expect(intake.financials).toHaveLength(FINANCIAL_DEFAULT_ROWS);
    expect(intake.japanese_staff).toHaveLength(1);
    expect(intake.officers).toHaveLength(1);
  });

  it("null や不正値でも初期値になる", () => {
    expect(normalizeOrganizationIntake(null)).toEqual(emptyOrganizationIntake());
    expect(normalizeOrganizationIntake("x")).toEqual(emptyOrganizationIntake());
  });

  it("保存済みの値は保持し、欠けたキーだけ補完する", () => {
    const intake = normalizeOrganizationIntake({
      phone: "096-000-0000",
      financials: [{ year: "6", sales: "1000万円" }],
      officers: [{ name: "山田 太郎", not_involved: true }],
    });
    expect(intake.phone).toBe("096-000-0000");
    expect(intake.kana).toBe("");
    // 決算情報は保存済みの行数を維持し（行の追加に対応）、欠けたキーは補完される
    expect(intake.financials).toHaveLength(1);
    expect(intake.financials[0]).toEqual({
      year: "6",
      term: "",
      period_from: "",
      period_to: "",
      sales: "1000万円",
      ordinary: "",
      net: "",
      assets: "",
    });
    // 役員行は欠けたキーが補完される
    expect(intake.officers).toEqual([
      { kana: "", name: "山田 太郎", title: "", not_involved: true },
    ]);
  });

  it("旧形式のフラットな lodging_* 項目は寮1件目として移行され、フラット項目は残らない", () => {
    const intake = normalizeOrganizationIntake({
      lodging_address: "熊本県八代市1-2-3",
      lodging_kind: "賃貸物件",
      lodging_rent: "50,000",
      lodging_max_residents: "3",
    });
    expect(intake.lodgings).toEqual([
      {
        ...emptyLodging("lodging-1"),
        address: "熊本県八代市1-2-3",
        kind: "賃貸物件",
        rent: "50,000",
        max_residents: "3",
      },
    ]);
    expect("lodging_address" in intake).toBe(false);
    expect("lodging_rent" in intake).toBe(false);
  });

  it("lodgings 配列は行数を維持し、欠けたキーと id を補完する", () => {
    const intake = normalizeOrganizationIntake({
      lodgings: [
        { name: "女子寮", kind: "賃貸物件", rent: "50,000" },
        { id: "abc-123", name: "男子寮" },
      ],
    });
    expect(intake.lodgings).toHaveLength(2);
    expect(intake.lodgings[0]).toEqual({
      ...emptyLodging("lodging-1"),
      name: "女子寮",
      kind: "賃貸物件",
      rent: "50,000",
    });
    // 保存済みの id は維持される
    expect(intake.lodgings[1].id).toBe("abc-123");
    expect(intake.lodgings[1].name).toBe("男子寮");
    expect(intake.lodgings[1].address).toBe("");
  });

  it("寮が未登録なら空の1件が用意される", () => {
    expect(normalizeOrganizationIntake({}).lodgings).toEqual([emptyLodging("lodging-1")]);
  });
});

describe("lodgingContractKind", () => {
  it("1件目の寮は旧データ互換のため従来の「賃貸契約書」を使う", () => {
    expect(lodgingContractKind(emptyLodging("lodging-1"))).toBe("賃貸契約書");
  });
  it("2件目以降は id 付きの種別で区別する", () => {
    expect(lodgingContractKind(emptyLodging("abc-123"))).toBe("賃貸契約書:abc-123");
  });
});

describe("digitsOnly", () => {
  it("数字だけを残す（全角は半角に。円・カンマ・単位は取り除く）", () => {
    expect(digitsOnly("10000円")).toBe("10000");
    expect(digitsOnly("20,000円/人")).toBe("20000");
    expect(digitsOnly("１５０，０００")).toBe("150000");
    expect(digitsOnly("")).toBe("");
    expect(digitsOnly("未定")).toBe("");
  });
});

describe("宿泊物件の費用計算", () => {
  it("金額文字列からカンマ・円・全角数字を除いて数値化する", () => {
    expect(parseAmount("15,000,000円")).toBe(15000000);
    expect(parseAmount("６０，０００")).toBe(60000);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("なし")).toBeNull();
  });
  it("自己所有物件の1ヶ月分の家賃代 = （総費用＋備品代）÷（耐用年数×12）", () => {
    // (15,000,000 + 500,000) ÷ (22年×12) = 58,712円
    expect(ownedMonthlyRent("15,000,000", "500,000", "22")).toBe(58712);
    // 備品代なしでも計算できる
    expect(ownedMonthlyRent("13,200,000", "", "22")).toBe(50000);
    // 総費用か耐用年数が無ければ null
    expect(ownedMonthlyRent("", "500,000", "22")).toBeNull();
    expect(ownedMonthlyRent("15,000,000", "", "")).toBeNull();
  });
  it("1人あたりの居住費用 = 家賃 ÷ 最大入居人数", () => {
    expect(perResidentCost("60,000", "3")).toBe(20000);
    expect(perResidentCost("50,000", "3")).toBe(16667);
    expect(perResidentCost("", "3")).toBeNull();
    expect(perResidentCost("60,000", "")).toBeNull();
  });
  it("金額表示はカンマ区切り＋円", () => {
    expect(formatYen(58712)).toBe("58,712円");
  });
});

describe("orgStaffLabel / isOrgStaff", () => {
  it("支援責任者・支援担当者をまとめて表示する", () => {
    expect(
      orgStaffLabel({ support_managers: ["市原　彩奈"], support_staff: ["田上　夏季"] }),
    ).toBe("市原　彩奈（責）・田上　夏季（担）");
  });

  it("兼任している人は（責・担）で1回だけ表示する", () => {
    expect(
      orgStaffLabel({
        support_managers: ["市原　彩奈"],
        support_staff: ["市原　彩奈", "田上　夏季"],
      }),
    ).toBe("市原　彩奈（責・担）・田上　夏季（担）");
  });

  it("未移行データ（主担当・副担当）も表示できる", () => {
    expect(orgStaffLabel({ staff_primary: "市原　彩奈", staff_secondary: "田上　夏季" })).toBe(
      "市原　彩奈（責）・田上　夏季（担）",
    );
    expect(orgStaffLabel({ staff_primary: "市原　彩奈" })).toBe("市原　彩奈（責）");
    expect(orgStaffLabel({ staff_secondary: "田上　夏季" })).toBe("田上　夏季（担）");
  });

  it("未設定・intakeなしは空文字", () => {
    expect(orgStaffLabel({})).toBe("");
    expect(orgStaffLabel(undefined)).toBe("");
    expect(orgStaffLabel(null)).toBe("");
  });

  it("支援責任者・支援担当者のどちらかに一致すれば担当者", () => {
    const intake = { support_managers: ["市原　彩奈"], support_staff: ["田上　夏季"] };
    expect(isOrgStaff(intake, "市原　彩奈")).toBe(true);
    expect(isOrgStaff(intake, "田上　夏季")).toBe(true);
    expect(isOrgStaff(intake, "大元　麗奈")).toBe(false);
    expect(isOrgStaff(intake, "")).toBe(false);
    expect(isOrgStaff(undefined, "市原　彩奈")).toBe(false);
  });
});

describe("flexDocsAlert", () => {
  it("期限の2か月前から「そろそろ切れる」", () => {
    // 開始 2025-10-01 → 期限 2026-09-30。2か月前は 2026-07-30
    expect(flexDocsAlert("2025-10-01", "2026-07-29")).toBe(null);
    expect(flexDocsAlert("2025-10-01", "2026-07-30")).toEqual({
      kind: "expiring",
      until: "2026-09-30",
    });
    expect(flexDocsAlert("2025-10-01", "2026-09-30")).toEqual({
      kind: "expiring",
      until: "2026-09-30",
    });
  });

  it("期限を過ぎたら「期限切れ」", () => {
    expect(flexDocsAlert("2025-10-01", "2026-10-01")).toEqual({
      kind: "expired",
      until: "2026-09-30",
    });
  });

  it("開始日が無い・読めないときは出さない", () => {
    expect(flexDocsAlert("", "2026-08-30")).toBe(null);
    expect(flexDocsAlert("未定", "2026-08-30")).toBe(null);
  });
});

describe("weeklyHoursText（週平均所定労働時間の自動計算）", () => {
  it("登録があればそれ、無ければ年間 ÷ 52、年間も無ければ月平均×12 ÷ 52", () => {
    const base = emptyOrganizationIntake();
    expect(weeklyHoursText({ ...base, posting_weekly_hours: "40" })).toEqual({ value: "40", auto: false });
    expect(weeklyHoursText({ ...base, posting_annual_hours: "2080" })).toEqual({ value: "40", auto: true });
    expect(weeklyHoursText({ ...base, posting_annual_hours: "2,000時間" })).toEqual({ value: "38.5", auto: true });
    expect(weeklyHoursText({ ...base, posting_monthly_hours: "173時間20分" })).toEqual({ value: "40", auto: true });
    expect(weeklyHoursText(base)).toEqual({ value: "", auto: false });
    expect(weeklyHoursText(null)).toEqual({ value: "", auto: false });
  });
});

describe("決算情報の売上高の表示", () => {
  const row = { year: "", term: "", period_from: "", period_to: "", sales: "", ordinary: "", net: "", assets: "" };

  it("個人事業主は「令和◯年分」、法人は「第◯期（期間）」で出す", () => {
    expect(financialTermLabel({ ...row, year: "7" }, "個人事業主")).toBe("令和7年分");
    expect(financialTermLabel({ ...row, year: "" }, "個人事業主")).toBe("年度未記入");
    expect(financialTermLabel({ ...row, term: "12", period_from: "7年4月", period_to: "8年3月" }, "法人")).toBe(
      "第12期（令和7年4月〜令和8年3月）",
    );
    expect(financialTermLabel({ ...row, term: "12" }, "法人")).toBe("第12期");
    expect(financialTermLabel({ ...row, term: "", period_from: "7年4月" }, "法人")).toBe(
      "期未記入（令和7年4月〜令和未記入）",
    );
  });

  it("区分が未選択でも、期や期間が入っていれば法人の形で出す", () => {
    expect(financialTermLabel({ ...row, term: "3" }, "")).toBe("第3期");
    expect(financialTermLabel({ ...row, year: "6" }, "")).toBe("令和6年分");
  });

  it("金額は数字だけなら3桁区切りと円を付け、文字が混じるものはそのまま", () => {
    expect(financialAmountText("13903547")).toBe("13,903,547円");
    expect(financialAmountText("13,903,547")).toBe("13,903,547円");
    expect(financialAmountText("１３９０３５４７円")).toBe("13,903,547円");
    expect(financialAmountText("約1億円")).toBe("約1億円");
  });

  it("年度と金額が「7 13903547」のように連結せず、読める形になる", () => {
    expect(financialSalesText({ ...row, year: "7", sales: "13903547" }, "個人事業主")).toBe(
      "令和7年分 13,903,547円",
    );
  });
});

describe("staffCountText / staffCountUpdatedNote", () => {
  it("常勤職員数を1行にまとめ合計を添える", async () => {
    const { staffCountText } = await import("./organization-intake");
    expect(
      staffCountText({ staff_japanese: "5", staff_trainee: "0", staff_ssw1: "12", staff_ssw2: "0", staff_katsudo: "0" }),
    ).toBe("日本人 5・技能実習生 0・特定技能1号 12・特定技能2号 0・特定活動 0（合計 17）");
    expect(
      staffCountText({ staff_japanese: "", staff_trainee: "", staff_ssw1: "3", staff_ssw2: "", staff_katsudo: "" }),
    ).toBe("特定技能1号 3（合計 3）");
  });
  it("どれも未入力なら空（未登録あつかい）", async () => {
    const { staffCountText } = await import("./organization-intake");
    expect(
      staffCountText({ staff_japanese: "", staff_trainee: "", staff_ssw1: "", staff_ssw2: "", staff_katsudo: "" }),
    ).toBe("");
  });
  it("最終更新から1年以上たっていれば更新を促す", async () => {
    const { staffCountUpdatedNote } = await import("./organization-intake");
    expect(staffCountUpdatedNote("2026-09-15", "2026-09-15")).toBe("最終更新 2026-09-15");
    expect(staffCountUpdatedNote("2025-09-15", "2026-09-15")).toContain("1年以上");
    expect(staffCountUpdatedNote("", "2026-09-15")).toBe("最終更新日が未記録");
  });
});

describe("ownedRentPerPerson / lodgingCalcText", () => {
  const base = {
    id: "l1",
    name: "大家方面",
    address: "",
    kind: "自己所有物件",
    purchase_state: "新品",
    elapsed_years: "",
    total_cost: "10,000,000",
    equipment_cost: "",
    useful_years: "10",
    rent: "",
    max_residents: "16",
  };
  it("自己所有物件は取得費用を耐用年数で月割りし、入居人数で按分する", async () => {
    const { ownedRentPerPerson, lodgingCalcText } = await import("./organization-intake");
    expect(ownedRentPerPerson(base)).toBe(5208);
    expect(lodgingCalcText(base)).toBe(
      "大家方面: 自己所有物件・新品。かかった総費用 10,000,000円 ＋ 備品代 0円 ＝ 10,000,000円 を耐用年数 10年（120ヶ月）で月割り ＝ 物件全体の家賃 月額 83,333円。最大入居人数 16名で按分 ＝ 1人あたり 月額 5,208円",
    );
    expect(ownedRentPerPerson({ ...base, max_residents: "" })).toBeNull();
    expect(lodgingCalcText({ ...base, total_cost: "" })).toBe("");
  });
  it("自己所有物件で総費用・耐用年数が無くても、家賃・人数・上限だけで文を作る", async () => {
    const { lodgingCalcText } = await import("./organization-intake");
    const old = { ...base, purchase_state: "中古", total_cost: "", useful_years: "" };
    expect(lodgingCalcText({ ...old, rent: "20,000", max_residents: "5", rent_cap: "15,000" })).toBe(
      "大家方面: 自己所有物件・中古。家賃 1人あたり 月額 20,000円 × 最大入居人数 5名 ＝ 物件全体の家賃 月額 100,000円。本人からの徴収は上限 月額 15,000円とし、差額 5,000円は会社負担",
    );
    expect(lodgingCalcText({ ...old, max_residents: "5", rent_cap: "15,000" })).toBe(
      "大家方面: 自己所有物件・中古。本人から徴収する額 1人あたり 月額 15,000円（上限）、最大入居人数 5名",
    );
  });
  it("本人から徴収する上限があれば、上限と会社負担を説明に足す", async () => {
    const { lodgingCalcText, lodgingCharge } = await import("./organization-intake");
    expect(lodgingCharge({ rent_cap: "15,000" }, 20000)).toEqual({ charge: 15000, employer: 5000, capped: true });
    expect(lodgingCharge({ rent_cap: "15,000" }, 12000)).toEqual({ charge: 12000, employer: 0, capped: false });
    expect(lodgingCharge({ rent_cap: "" }, 20000)).toEqual({ charge: 20000, employer: 0, capped: false });
    expect(lodgingCalcText({ ...base, max_residents: "4", rent_cap: "15,000" })).toBe(
      "大家方面: 自己所有物件・新品。かかった総費用 10,000,000円 ＋ 備品代 0円 ＝ 10,000,000円 を耐用年数 10年（120ヶ月）で月割り ＝ 物件全体の家賃 月額 83,333円。最大入居人数 4名で按分 ＝ 1人あたり 月額 20,833円。本人からの徴収は上限 月額 15,000円とし、差額 5,833円は会社負担",
    );
    expect(lodgingCalcText({ ...base, kind: "賃貸物件", rent: "20,000", max_residents: "3", rent_cap: "15,000" })).toBe(
      "大家方面: 賃貸物件。家賃 1人あたり 月額 20,000円 × 最大入居人数 3名 ＝ 物件全体の家賃 月額 60,000円。本人からの徴収は上限 月額 15,000円とし、差額 5,000円は会社負担",
    );
  });
  it("賃貸物件は1人あたり家賃 × 人数 ＝ 物件全体", async () => {
    const { lodgingCalcText } = await import("./organization-intake");
    expect(lodgingCalcText({ ...base, kind: "賃貸物件", rent: "13,000", max_residents: "3" })).toBe(
      "大家方面: 賃貸物件。家賃 1人あたり 月額 13,000円 × 最大入居人数 3名 ＝ 物件全体の家賃 月額 39,000円",
    );
  });
});

describe("weeklyHoursText", () => {
  it("登録が「45時間08分」でも小数の時間で出す", async () => {
    const { weeklyHoursText } = await import("./organization-intake");
    expect(weeklyHoursText({ posting_weekly_hours: "45時間08分", posting_monthly_hours: "", posting_annual_hours: "" })).toEqual({ value: "45.1", auto: false });
    expect(weeklyHoursText({ posting_weekly_hours: "40", posting_monthly_hours: "", posting_annual_hours: "" })).toEqual({ value: "40", auto: false });
    expect(weeklyHoursText({ posting_weekly_hours: "", posting_monthly_hours: "", posting_annual_hours: "2080" })).toEqual({ value: "40", auto: true });
  });
});

describe("councilSubmissionsLine", () => {
  it("提出先・提出日・確認方法を1行にする（確認方法が無ければ省く）", () => {
    expect(
      councilSubmissionsLine([
        { to: "（本社）長崎県雲仙市", on: "2025-04-22", method: "提出した書面の控え" },
        { to: "（愛野営業所）長崎県雲仙市", on: "2025-04-22" },
        { to: "（住居地）長崎県雲仙市", on: "2025-04-23", method: "その他", method_note: "電話で確認" },
        { to: "", on: "", method: "" },
      ]),
    ).toBe(
      "（本社）長崎県雲仙市（2025-04-22・提出した書面の控え）、（愛野営業所）長崎県雲仙市（2025-04-22）、（住居地）長崎県雲仙市（2025-04-23・電話で確認）",
    );
    expect(councilSubmissionsLine([{ to: "", on: "" }])).toBe("");
  });
});

describe("協力確認書の確認方法の読み込み", () => {
  it("確認方法を読み、無い古いデータは空、選択肢に無い値は「その他」にする", () => {
    const i = normalizeOrganizationIntake({
      council_office_submissions: [
        { to: "雲仙市", on: "2025-04-22", method: "メール" },
        { to: "旧", on: "2024-01-01" },
        { to: "自由入力", on: "2024-02-01", method: "郵送" },
      ],
    });
    expect(i.council_office_submissions).toEqual([
      { to: "雲仙市", on: "2025-04-22", method: "メール", method_note: "" },
      { to: "旧", on: "2024-01-01", method: "", method_note: "" },
      { to: "自由入力", on: "2024-02-01", method: "その他", method_note: "郵送" },
    ]);
  });
});

describe("求人票に記載する内容（雇用条件書の順番）の読み込み", () => {
  it("未登録の会社は就業の場所1行・控除は有で始め、配列は安全に読む", () => {
    const i = normalizeOrganizationIntake({ job_insurances: ["健康保険", 3], job_shifts: [{ start: "8:00" }] });
    expect(i.job_workplaces).toEqual([{ name: "", address: "", contact: "" }]);
    expect(i.job_workplace_changes).toEqual([]);
    expect(i.job_wage_deduction).toBe("有");
    expect(i.job_insurances).toEqual(["健康保険"]);
    expect(i.job_shifts).toEqual([{ start: "8:00", end: "", break_minutes: "" }]);
    expect(i.job_shift).toBe(false);
  });
});

describe("就業の場所の初期値", () => {
  it("未入力なら作業する住所・TEL/FAXを1行目に入れる", () => {
    const i = normalizeOrganizationIntake({ work_address: "長崎県雲仙市1", work_contact: "TEL 1" });
    expect(i.job_workplaces).toEqual([{ name: "", address: "長崎県雲仙市1", contact: "TEL 1" }]);
    const j = normalizeOrganizationIntake({
      work_address: "長崎県雲仙市1",
      job_workplaces: [{ name: "本社", address: "別", contact: "" }],
    });
    expect(j.job_workplaces[0].address).toBe("別");
  });
});

describe("退職（自己都合）の届け出", () => {
  it("以前の数字だけの値は日数として読み、それ以外はそのまま", () => {
    expect(normalizeOrganizationIntake({ job_resign_notice_days: "30" }).job_resign_notice_days).toBe("30日");
    expect(normalizeOrganizationIntake({ job_resign_notice_days: "3ヶ月" }).job_resign_notice_days).toBe("3ヶ月");
    expect(normalizeOrganizationIntake({}).job_resign_notice_days).toBe("");
  });
});

describe("lodgingCalcNote（寮の計算内容の説明）", () => {
  it("手で直した文があればそれを、無ければ自動の文を使う", async () => {
    const { emptyLodging, lodgingCalcNote, lodgingCalcText } = await import("./organization-intake");
    const base = { ...emptyLodging("lodging-1"), name: "第1寮", kind: "賃貸物件", rent: "16,000", max_residents: "3" };
    expect(lodgingCalcNote(base)).toBe(lodgingCalcText(base));
    expect(lodgingCalcNote({ ...base, calc_note: "  " })).toBe(lodgingCalcText(base));
    expect(lodgingCalcNote({ ...base, calc_note: "会社が借り上げた社宅の家賃を3名で按分" })).toBe(
      "会社が借り上げた社宅の家賃を3名で按分",
    );
  });
});

describe("sortedFinancialIndices（決算情報の期の並び）", () => {
  const row = (p: Partial<import("@/types/db").OrgFinancialYear>) => ({
    year: "", term: "", period_from: "", period_to: "", sales: "", ordinary: "", net: "", assets: "", ...p,
  });
  it("法人は期の数字で並べ、空の行は最後のまま", () => {
    const rows = [row({ term: "10" }), row({ term: "12" }), row({}), row({ term: "11" })];
    expect(sortedFinancialIndices(rows, "法人", "desc")).toEqual([1, 3, 0, 2]);
    expect(sortedFinancialIndices(rows, "法人", "asc")).toEqual([0, 3, 1, 2]);
  });
  it("期が無ければ期間の終了、個人事業主は令和の年で並べる", () => {
    expect(sortedFinancialIndices([row({ period_to: "7年3月" }), row({ period_to: "８年３月" })], "法人", "desc")).toEqual([1, 0]);
    expect(sortedFinancialIndices([row({ year: "5" }), row({ year: "7" }), row({ year: "6" })], "個人事業主", "desc")).toEqual([1, 2, 0]);
  });
});

describe("financialsWithSalesNewestFirst", () => {
  it("あとから足した新しい年の行を先頭にする（入れた順ではなく期の順）", async () => {
    const { financialsWithSalesNewestFirst, emptyFinancialYear } = await import("./organization-intake");
    const row = (year: string, sales: string) => ({ ...emptyFinancialYear(), year, sales });
    const rows = [row("6", "89176595"), row("5", "90081045"), row("4", "53161240"), row("7", "98905429"), row("", "")];
    expect(financialsWithSalesNewestFirst(rows, "個人事業主").map((f) => f.year)).toEqual(["7", "6", "5", "4"]);
    expect(financialsWithSalesNewestFirst(rows, "個人事業主")[0].sales).toBe("98905429");
    expect(financialsWithSalesNewestFirst(null, "")).toEqual([]);
  });
});

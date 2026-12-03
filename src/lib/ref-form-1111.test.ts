import { describe, expect, it } from "vitest";
import { isP1111Form, p1111DefaultLayout, p1111Values, toHiragana } from "./ref-form-1111";
import { normalizeRefFormLayout, refFormValue, REF_FORM_SAMPLE_DATA } from "./ref-form";

describe("参考様式第1-11-1号（特定技能所属機関概要書）", () => {
  const intake = {
    fiscal_kind: "法人",
    missing_ssw: "",
    missing_trainee: "1名",
    officers: Array.from({ length: 6 }, (_, i) => ({ kana: `かな${i}`, name: `役員${i}`, title: "取締役", not_involved: false })),
    financials: [
      { year: "", term: "11", period_from: "6年4月", period_to: "7年3月", sales: "98000000", ordinary: "", net: "-300000", assets: "" },
      { year: "", term: "12", period_from: "7年4月", period_to: "8年3月", sales: "123,456,789", ordinary: "", net: "", assets: "" },
    ],
  };

  it("決算は新しい順に前年度・前々年度へ入れ、金額は3桁区切り。役員は5人まで、6人以上は「別紙のとおり」", () => {
    const v = p1111Values(intake as never);
    expect(v["p1111:fin0_label"]).toBe("第12期（7年4月〜8年3月）");
    expect(v["p1111:fin0_sales"]).toBe("123,456,789");
    expect(v["p1111:fin1_sales"]).toBe("98,000,000");
    expect(v["p1111:fin1_net"]).toBe("-300,000");
    expect(v["p1111:officer5_name"]).toBe("役員4");
    expect(v["p1111:officer_more"]).toBe("別紙のとおり");
    expect(v["p1111:missing_ssw"]).toBe("0");
    expect(v["p1111:missing_trainee"]).toBe("1");
  });

  it("既定の記入位置は、そのままひな形の項目として読め、値が入る", () => {
    const layout = normalizeRefFormLayout(p1111DefaultLayout().map((d, i) => ({ ...d, id: `d${i}` })));
    expect(layout).toHaveLength(p1111DefaultLayout().length);
    const sales = layout.find((i) => i.kind === "p1111:fin0_sales")!;
    expect(sales.align).toBe("right");
    expect(refFormValue(sales, { ...REF_FORM_SAMPLE_DATA, p1111: p1111Values(intake as never) })).toBe("123,456,789");
  });
});

describe("1-11-1号の様式か", () => {
  it("定期報告書の 1-11-1号と、名前に 1-11-1 が入った追加の様式", () => {
    expect(isP1111Form("teiki-1-11-1")).toBe(true);
    expect(isP1111Form("custom-abcd1234", "参考様式1-11-1号")).toBe(true);
    expect(isP1111Form("custom-abcd1234", "参考様式第１－１１－１号")).toBe(true);
    expect(isP1111Form("custom-abcd1234", "参考様式1-11-2号")).toBe(false);
    expect(isP1111Form("custom-abcd1234", "参考様式1-11-10号")).toBe(false);
  });
});

describe("個人事業主の決算", () => {
  const intake = {
    fiscal_kind: "個人事業主",
    missing_ssw: "",
    missing_trainee: "",
    officers: [],
    financials: [
      { year: "6", term: "", period_from: "", period_to: "", sales: "18000000", ordinary: "", net: "", assets: "3000000" },
      { year: "7", term: "", period_from: "", period_to: "", sales: "21000000", ordinary: "", net: "", assets: "", no_bs: true },
    ],
  };
  it("令和の年の大きい順に前年度・前々年度。純損益は斜線、貸借対照表なしの年の純資産も斜線", () => {
    const v = p1111Values(intake as never);
    expect(v["p1111:fin0_label"]).toBe("令和7年分");
    expect(v["p1111:fin0_sales"]).toBe("21,000,000");
    expect(v["p1111:fin0_net"]).toBe("／");
    expect(v["p1111:fin0_assets"]).toBe("／");
    expect(v["p1111:fin1_assets"]).toBe("3,000,000");
  });
  it("直近の年に貸借対照表が無ければ、定期報告書の証明書リストに企業評価の書面を足す", async () => {
    const { defaultCertificateItems, needsValuationCertificate } = await import("./payroll-request");
    expect(needsValuationCertificate(intake as never)).toBe(true);
    expect(needsValuationCertificate({ ...intake, financials: intake.financials.map((f) => ({ ...f, no_bs: false })) } as never)).toBe(false);
    expect(needsValuationCertificate({ ...intake, fiscal_kind: "法人" } as never)).toBe(false);
    const names = defaultCertificateItems(false, { needsValuation: true }).map((c) => c.name);
    expect(names).toContain("公的資格を有する第三者による企業評価の書面");
    expect(defaultCertificateItems(false).map((c) => c.name)).not.toContain("公的資格を有する第三者による企業評価の書面");
  });
});

describe("個人事業主の所属役員", () => {
  it("①に事業主（代表者）の氏名・ふりがな、役職は「代表」。②以降は空", () => {
    const v = p1111Values(
      { fiscal_kind: "個人事業主", rep_name: "和田 忍", rep_kana: "わだ しのぶ", officers: [{ kana: "x", name: "古い役員", title: "取締役", not_involved: false }], financials: [], missing_ssw: "", missing_trainee: "" } as never,
      "和田 忍",
    );
    expect([v["p1111:officer1_kana"], v["p1111:officer1_name"], v["p1111:officer1_title"]]).toEqual(["わだ しのぶ", "和田 忍", "代表"]);
    expect(v["p1111:officer2_name"]).toBeUndefined();
    // 代表者が未登録なら所属機関の名称（個人事業主は本人の名前）
    const w = p1111Values({ fiscal_kind: "個人事業主", officers: [], financials: [], missing_ssw: "", missing_trainee: "" } as never, "藤吉 淳");
    expect(w["p1111:officer1_name"]).toBe("藤吉 淳");
  });

  it("離職状況は、定期報告書の画面で確定した人数が入る", async () => {
    const { resignationsInFiscalYear } = await import("./resign-counts");
    const s = resignationsInFiscalYear(
      [
        { id: "1", worker_id: "a", kind: "自己都合", leaving_on: "2025-11-15" },
        { id: "2", worker_id: "b", kind: "会社都合", leaving_on: "2026-02-01" },
        { id: "3", worker_id: "c", kind: "自己都合", leaving_on: "2026-04-01" },
      ],
      2025,
    );
    expect([s.vol, s.invol, s.rows.length]).toEqual([1, 1, 2]);
    const v = p1111Values({ fiscal_kind: "法人", officers: [], financials: [], missing_ssw: "", missing_trainee: "", resign_counts: { fy: 2025, jp_vol: "2", jp_invol: "", fr_vol: "1", fr_invol: "1", checked_on: "2026-12-03" } } as never);
    expect([v["p1111:resign_jp_vol"], v["p1111:resign_jp_invol"], v["p1111:resign_fr_vol"], v["p1111:resign_fr_invol"]]).toEqual(["2", "0", "1", "1"]);
  });
});

describe("ふりがなはひらがな", () => {
  it("カタカナ・半角カナで登録されていてもひらがなで書く", () => {
    expect(toHiragana("ワダ シノブ")).toBe("わだ しのぶ");
    expect(toHiragana("ﾔﾏﾀﾞ ﾀﾛｳ")).toBe("やまだ たろう");
    expect(toHiragana("ヴォー・リー")).toBe("ゔぉー・りー");
    const v = p1111Values({ fiscal_kind: "個人事業主", rep_name: "和田 忍", rep_kana: "ワダ シノブ", officers: [], financials: [], missing_ssw: "", missing_trainee: "" } as never);
    expect(v["p1111:officer1_kana"]).toBe("わだ しのぶ");
  });
});

import { describe, expect, it } from "vitest";
import { copyFieldsOf, isCopyCellKind, refFormCopyFieldDefs, refFormCopySampleValues, stripMunicipalSuffix } from "./ref-form-copy";

describe("申請書のひな形に置ける項目（申請書に貼る情報・紙の申請書の順）", () => {
  it("見本で組み立てた一覧から、項目と年・月・日の部品を作る", () => {
    const defs = refFormCopyFieldDefs();
    const v = refFormCopySampleValues();
    const k = "copy:申請人等作成用 1|2 生年月日";
    expect(defs.find((d) => d.kind === k)?.label).toBe("2 生年月日");
    expect(v[k]).toBe("1995年3月8日");
    expect(v[`${k}|p0`]).toBe("1995");
    expect(defs.find((d) => d.kind === `${k}|p3`)?.label).toBe("2 生年月日（8桁（19940108））");
    expect(v["copy:申請人等作成用 1|10 旅券 (1)番号"]).toBe("C1234567");
    expect(v["copy:申請人等作成用 3|28 職歴#10"]).toContain("株式会社サンプル農園");
    // 雇用契約期間は開始と終了の年・月・日（終了日も置ける）
    const kk = "copy:所属機関等作成用 1|2 (1)雇用契約期間";
    expect(defs.find((d) => d.kind === `${kk}|p2`)?.label).toBe("2 (1)雇用契約期間（開始日）");
    expect(defs.find((d) => d.kind === `${kk}|p5`)?.label).toBe("2 (1)雇用契約期間（終了日）");
    expect(v[`${kk}|p3`]).toBe("2028");
    expect(v[`${kk}|p5`]).toBe("26");
    expect(defs.some((d) => d.label.includes("undefined"))).toBe(false);
    // 職歴は10件目まで置ける
    expect(defs.find((d) => d.kind === "copy:申請人等作成用 3|28 職歴#10|p4")?.label).toBe("28 職歴（10件目）（会社名）");
    expect(defs.find((d) => d.kind === "copy:申請人等作成用 3|28 職歴#2|p4")?.label).toBe("28 職歴（2件目）（会社名）");
  });

  it("「（1件目）」は外してそろえる（1件だけの人と2件以上の人で同じ項目になる）", () => {
    const { values } = copyFieldsOf([
      { title: "所属機関等作成用 3（労災）", items: [{ label: "提出先（1件目）", value: "八代市" }, { label: "提出先（2件目）", value: "熊本市" }] },
    ]);
    expect(values["copy:所属機関等作成用 3|提出先"]).toBe("八代市");
    expect(values["copy:所属機関等作成用 3|提出先（2件目）"]).toBe("熊本市");
  });
});

describe("マスに書く番号・協力確認書の提出先", () => {
  it("労働保険番号・雇用保険適用事業所番号・法人番号は数字だけにして、区切りごとにも分ける", () => {
    const { values } = copyFieldsOf([
      {
        title: "所属機関等作成用 2（特定技能所属機関）",
        items: [
          { label: "3 (10)労働保険番号", value: "43-1-01-123456-000" },
          { label: "3 (3)雇用保険適用事業所番号（11桁）", value: "４３０１－１２３４５６－７" },
          { label: "3 (2)法人番号（13桁）", value: "1234567890123" },
        ],
      },
    ]);
    const r = "copy:所属機関等作成用 2|3 (10)労働保険番号";
    expect(values[`${r}|digits`]).toBe("43101123456000");
    expect([0, 1, 2, 3, 4].map((i) => values[`${r}|seg${i}`])).toEqual(["43", "1", "01", "123456", "000"]);
    const k = "copy:所属機関等作成用 2|3 (3)雇用保険適用事業所番号（11桁）";
    expect([0, 1, 2].map((i) => values[`${k}|seg${i}`])).toEqual(["4301", "123456", "7"]);
    expect(values["copy:所属機関等作成用 2|3 (2)法人番号（13桁）|digits"]).toBe("1234567890123");
    expect(isCopyCellKind(`${r}|seg3`)).toBe(true);
    expect(isCopyCellKind(r)).toBe(false);
  });

  it("提出先は「市・区・町・村」を外した名前も置ける", () => {
    expect(stripMunicipalSuffix("八代市")).toBe("八代");
    expect(stripMunicipalSuffix("芦北町")).toBe("芦北");
    expect(stripMunicipalSuffix("熊本県八代市")).toBe("八代");
    expect(stripMunicipalSuffix("熊本県葦北郡芦北町")).toBe("芦北");
    expect(stripMunicipalSuffix("鹿児島県出水市")).toBe("出水");
    const v = refFormCopySampleValues();
    expect(v["copy:所属機関等作成用 3|協力確認書（外国人に活動させる事業所） 提出先の市町村名|city"]).toBe("八代");
    expect(v["copy:所属機関等作成用 3|協力確認書（外国人に活動させる事業所） 提出年月日|p0"]).toBe("2026");
  });
});

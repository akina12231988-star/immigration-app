import { describe, expect, it } from "vitest";
import { copyFieldsOf, refFormCopyFieldDefs, refFormCopySampleValues } from "./ref-form-copy";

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
    expect(v["copy:申請人等作成用 3|28 職歴#2"]).toContain("株式会社サンプル農園");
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

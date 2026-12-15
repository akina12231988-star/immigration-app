import { describe, expect, it } from "vitest";
import { P132_SAMPLE_INPUT, refForm132FieldDefs, refForm132SampleValues, refForm132Values } from "./ref-form-132";
import { normalizeRefFormLayout, refFormValue, REF_FORM_SAMPLE_DATA } from "./ref-form";

describe("1-32号のひな形に置ける項目（今の画面の「２号の誓約書に貼る文章」と同じ）", () => {
  it("冒頭の氏名・業務内容①〜④・対象者①〜⑤・作成年月日（年・月・日）・所属機関・作成責任者", () => {
    const defs = refForm132FieldDefs();
    const v = refForm132SampleValues();
    expect(v["p132:冒頭|２号特定技能外国人の氏名（冒頭の空欄）"]).toBe("NGUYEN VAN A");
    expect(v["p132:１|①　所属部署名"]).toBe("栽培部");
    expect(v["p132:２|5行目 対象者の氏名（外国人は在留カード番号も）|在留カード番号"]).toBe("AB12345674CD");
    expect(v["p132:署名欄|作成年月日|年"]).toBe("2026");
    expect(v["p132:署名欄|作成責任者の氏名及び役職"]).toBe("代表取締役 山田太郎");
    expect(v["p132:２|1行目 事業所及び所属部署名"]).toBe("本社農場 栽培部");
    expect(v["p132:２|5行目 事業所及び所属部署名"]).toBe("本社農場 栽培部");
    // 本人が自分で書く署名欄は置かない
    expect(defs.some((d) => d.label.includes("２号特定技能外国人の署名"))).toBe(false);
  });

  it("対象者の在留カード番号はマスに1文字ずつ書く", async () => {
    const { isRefFormCellKind } = await import("./ref-form");
    expect(isRefFormCellKind("p132:２|1行目 対象者の氏名（外国人は在留カード番号も）|在留カード番号")).toBe(true);
    expect(isRefFormCellKind("p132:２|1行目 対象者の氏名（外国人は在留カード番号も）|氏名")).toBe(false);
  });

  it("記入位置に置いた項目に、その人の文章が入る", () => {
    const [item] = normalizeRefFormLayout([{ id: "a", kind: "p132:１|③　当該外国人が従事する具体的な職務内容", page: 0, x: 0, y: 0, size: 9 }]);
    const p132 = refForm132Values({ ...P132_SAMPLE_INPUT, duties: { ...P132_SAMPLE_INPUT.duties, duties: "いちごの収穫" } });
    expect(refFormValue(item, { ...REF_FORM_SAMPLE_DATA, p132 })).toBe("いちごの収穫");
  });
});

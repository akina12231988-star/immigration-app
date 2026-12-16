import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  buildFuyoFieldValues,
  fillFuyoForm,
  fuyoOverflow,
  type FuyoFormData,
} from "./fuyo-form";
import { FUYO_FORM_YEARS, defaultFuyoFormYear, fuyoFormYear, resolveFuyoFormYear } from "./fuyo-form-years";

const TODAY = "2026-07-30";

// 扶養親族証明書の例（カンボジア）: 父49歳・母46歳・妹21歳
const DATA: FuyoFormData = {
  worker: {
    name: "BOY SAMNANG",
    kana: "ボン　サムナン",
    birth: "1999-12-12",
    address: "熊本県八代市新浜町1番1号",
    myNumber: "058796259394",
    hasSpouse: "",
  },
  householdHead: "BOY SAMNANG",
  headRelation: "本人",
  dependents: [
    {
      name: "PORY PHANNA",
      kana: "ポーイ　パンナー",
      relation: "父",
      birth: "1977-05-05",
      address: "POR SANGKAE VILLAGE, KOMNOB COMMUNE, KIRI VONG DISTRICT, TAKEO PROVINCE.",
      occupation: "FARMER",
      my_number: "",
      income: "0円",
      remittances: [],
    },
    {
      name: "BAN KIMHOEURN",
      kana: "バン　キムホウン",
      relation: "母",
      birth: "1979-11-12",
      address: "POR SANGKAE VILLAGE, KOMNOB COMMUNE, KIRI VONG DISTRICT, TAKEO PROVINCE.",
      occupation: "FARMER",
      my_number: "",
      income: "0円",
      remittances: [],
    },
    {
      name: "BORY REATREY",
      kana: "ポーイ　レアトレイ",
      relation: "妹",
      birth: "2005-06-01",
      address: "POR SANGKAE VILLAGE, KOMNOB COMMUNE, KIRI VONG DISTRICT, TAKEO PROVINCE.",
      occupation: "BURDEN",
      my_number: "",
      income: "0円",
      remittances: [],
    },
  ],
};

describe("buildFuyoFieldValues", () => {
  const v = buildFuyoFieldValues(DATA, TODAY);

  it("本人情報を対応するフィールドに入れ、給与の支払者の欄は記入しない", () => {
    expect(v.texts["Text3"]).toBeUndefined(); // 名称
    expect(v.texts["Text4"]).toBeUndefined(); // 法人番号
    expect(v.texts["Text5"]).toBeUndefined(); // 所在地
    expect(v.texts["Text7"]).toBe("BOY SAMNANG");
    expect(v.texts["Text8"]).toBe("058796259394");
    // 本人の生年月日は平成11年12月12日
    expect(v.dropdowns["Dropdown1"]).toBe("平");
    expect(v.texts["Text11"]).toBe("11");
    expect(v.texts["Text12"]).toBe("12");
    expect(v.texts["Text13"]).toBe("12");
    expect(v.texts["Text14"]).toBe("BOY SAMNANG");
    expect(v.texts["Text15"]).toBe("本人");
  });

  it("配偶者がいなければ配偶者の有無は無・A欄は空", () => {
    expect(v.dropdowns["Dropdown2"]).toBe("無");
    expect(v.texts["Text17"]).toBeUndefined();
  });

  it("16歳以上の扶養親族をB欄1〜3行目に入れる", () => {
    expect(v.texts["Text26"]).toBe("PORY PHANNA"); // 1行目: 父
    expect(v.texts["Text28"]).toBe("父");
    expect(v.dropdowns["Dropdown5"]).toBe("昭"); // 1977年 → 昭和52年
    expect(v.texts["Text29"]).toBe("52");
    expect(v.texts["Text36"]).toBe("BAN KIMHOEURN"); // 2行目: 母
    expect(v.texts["Text46"]).toBe("BORY REATREY"); // 3行目: 妹
    expect(v.texts["Text56"]).toBeUndefined(); // 4行目は空
  });

  it("控除区分のチェック: 父母(30-70歳)は38万円以上の支払、妹(21歳)は特定扶養と16-30歳", () => {
    expect(v.checks).toContain("Check Box3-4"); // 父: 38万円以上の支払
    expect(v.checks).toContain("Check Box6-4"); // 母: 38万円以上の支払
    expect(v.checks).toContain("Check Box8-1"); // 妹: 特定扶養親族
    expect(v.checks).toContain("Check Box9-1"); // 妹: 16歳以上30歳未満又は70歳以上
    expect(v.checks).not.toContain("Check Box3-1"); // 父は16-30歳ではない
  });

  it("配偶者はA欄に入り、配偶者の有無が有になる", () => {
    const withSpouse = buildFuyoFieldValues(
      {
        ...DATA,
        dependents: [
          {
            name: "SOK SREYPICH",
            kana: "ソク　スレイピッチ",
            relation: "配偶者",
            birth: "2000-03-15",
            address: "TAKEO PROVINCE.",
            occupation: "",
            my_number: "",
            income: "0円",
            remittances: [],
          },
        ],
      },
      TODAY,
    );
    expect(withSpouse.dropdowns["Dropdown2"]).toBe("有");
    expect(withSpouse.texts["Text17"]).toBe("SOK SREYPICH");
    expect(withSpouse.dropdowns["Dropdown4"]).toBe("平");
    expect(withSpouse.dropdowns["Dropdown50"]).toBe("○");
    // B欄には入らない
    expect(withSpouse.texts["Text26"]).toBeUndefined();
  });

  it("入社時（既定）は「生計を一にする事実」欄を記載しない", () => {
    const withMoney = buildFuyoFieldValues(
      {
        ...DATA,
        dependents: [
          {
            ...DATA.dependents[0],
            remittances: [
              { year: "2026", amount: "200,000" },
              { year: "2026", amount: "180,000" },
            ],
          },
        ],
      },
      TODAY,
    );
    expect(withMoney.texts["Text120"]).toBeUndefined();
  });

  it("年末調整時はB欄の「生計を一にする事実」に対象年の送金合計額を入れる", () => {
    const v2 = buildFuyoFieldValues(
      {
        ...DATA,
        kind: "年末調整時",
        year: "2026",
        dependents: [
          {
            ...DATA.dependents[0], // 父: 2026年は38万円、2025年の分は含めない
            remittances: [
              { year: "2026", amount: "200,000" },
              { year: "2026", amount: "180,000" },
              { year: "2025", amount: "500,000" },
            ],
          },
          {
            ...DATA.dependents[2], // 妹: 2026年は1万円
            remittances: [{ year: "2026", amount: "10,000" }],
          },
        ],
      },
      TODAY,
    );
    expect(v2.texts["Text120"]).toBe("送金額 380,000円"); // B欄1行目
    expect(v2.texts["Text121"]).toBe("送金額 10,000円"); // B欄2行目
    expect(v2.texts["Text122"]).toBeUndefined(); // 3行目は空
  });

  it("配偶者（A欄）の「生計を一にする事実」は斜線で記載不要なので、年末調整時でも送金額を書かない", () => {
    const spouse = {
      ...DATA.dependents[0],
      name: "SPOUSE",
      relation: "妻",
      birth: "1996-01-01",
      remittances: [{ year: "2026", amount: "120,000" }],
    };
    const v = buildFuyoFieldValues({ ...DATA, kind: "年末調整時", year: "2026", dependents: [spouse] }, TODAY);
    expect(Object.values(v.texts)).not.toContain("送金額 120,000円");
  });

  it("対象年に送金の記録がなければ「生計を一にする事実」欄は空のまま", () => {
    const v3 = buildFuyoFieldValues({ ...DATA, kind: "年末調整時", year: "2026" }, TODAY);
    expect(v3.texts["Text120"]).toBeUndefined();
    const v4 = buildFuyoFieldValues(
      {
        ...DATA,
        kind: "年末調整時",
        year: "2026",
        dependents: [
          { ...DATA.dependents[0], remittances: [{ year: "2025", amount: "500,000" }] },
        ],
      },
      TODAY,
    );
    expect(v4.texts["Text120"]).toBeUndefined();
  });

  it("16歳未満は住民税欄に入り、控除対象外国外扶養親族に○が付く", () => {
    const withChild = buildFuyoFieldValues(
      {
        ...DATA,
        dependents: [
          {
            name: "BOY DARA",
            kana: "ボン　ダラ",
            relation: "子",
            birth: "2015-02-01",
            address: "TAKEO PROVINCE.",
            occupation: "",
            my_number: "",
            income: "",
            remittances: [],
          },
        ],
      },
      TODAY,
    );
    expect(withChild.texts["Text91"]).toBe("BOY DARA");
    expect(withChild.texts["Text93"]).toBe("子");
    expect(withChild.dropdowns["Dropdown20"]).toBe("○");
    expect(withChild.texts["Text26"]).toBeUndefined(); // B欄には入らない
  });
});

describe("fuyoOverflow", () => {
  it("B欄4行・住民税欄2行を超えた人数を返す", () => {
    expect(fuyoOverflow(DATA, TODAY)).toEqual({ over16Overflow: 0, under16Overflow: 0 });
    const many = {
      ...DATA,
      dependents: Array.from({ length: 6 }, (_, i) => ({
        ...DATA.dependents[0],
        name: `DEP ${i}`,
      })),
    };
    expect(fuyoOverflow(many, TODAY).over16Overflow).toBe(2);
  });
});

describe("fillFuyoForm", () => {
  it("テンプレートPDFに値が書き込まれる（flattenなしで検証）", async () => {
    const template = await readFile(path.join(process.cwd(), "public", "forms", "fuyo-r8.pdf"));
    const font = await readFile(
      path.join(process.cwd(), "public", "fonts", "NotoSansJP-Regular.ttf"),
    );
    const bytes = await fillFuyoForm(template, font, DATA, TODAY, { flatten: false });

    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(form.getTextField("Text7").getText()).toBe("BOY SAMNANG");
    expect(form.getTextField("Text26").getText()).toBe("PORY PHANNA");
    expect(form.getDropdown("Dropdown1").getSelected()).toEqual(["平"]);
    expect(form.getCheckBox("Check Box3-4").isChecked()).toBe(true);
    expect(form.getCheckBox("Check Box3-1").isChecked()).toBe(false);
    // 個人番号（コーム欄・12桁）が桁数制限内で入っている
    expect(form.getTextField("Text8").getText()).toBe("058796259394");
  }, 30000);

  it("全角の空白入りの個人番号も詰めて12桁で書き込まれる", async () => {
    const template = await readFile(path.join(process.cwd(), "public", "forms", "fuyo-r8.pdf"));
    const font = await readFile(path.join(process.cwd(), "public", "fonts", "NotoSansJP-Regular.ttf"));
    const bytes = await fillFuyoForm(
      template,
      font,
      { ...DATA, worker: { ...DATA.worker, myNumber: "6975　0036　3372" } },
      TODAY,
      { flatten: false },
    );
    const form = (await PDFDocument.load(bytes)).getForm();
    expect(form.getTextField("Text8").getText()).toBe("697500363372");
  }, 30000);

  it("flattenすると編集不可の確定版になる", async () => {
    const template = await readFile(path.join(process.cwd(), "public", "forms", "fuyo-r8.pdf"));
    const font = await readFile(
      path.join(process.cwd(), "public", "fonts", "NotoSansJP-Regular.ttf"),
    );
    const bytes = await fillFuyoForm(template, font, DATA, TODAY);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getForm().getFields()).toHaveLength(0);
  }, 30000);
});

// 日本語フォントの形式が崩れると、生成したPDFをスマホなどで開いたときに
// 文字が表示されなくなる（pdf-lib は OpenType/CFF でも TrueType 用の入れ物で
// 埋め込んでしまうため）。差し替え事故を防ぐためにここで見張る
describe("日本語フォントの埋め込み形式", () => {
  const fontPath = path.join(process.cwd(), "public", "fonts", "NotoSansJP-Regular.ttf");

  it("同梱フォントは TrueType（glyf）である（OpenType/CFF は使えない）", async () => {
    const font = await readFile(fontPath);
    const signature = font.subarray(0, 4).toString("hex");
    expect(signature).not.toBe("4f54544f"); // OTTO = CFF形式。これだと文字が出ない
    expect(["00010000", "74727565"]).toContain(signature); // TrueType
  });

  it("生成したPDFにも CFF 形式のフォントが入らない", async () => {
    const [template, font] = await Promise.all([
      readFile(path.join(process.cwd(), "public", "forms", "fuyo-r8.pdf")),
      readFile(fontPath),
    ]);
    const bytes = await fillFuyoForm(template, font, DATA, TODAY);
    const raw = Buffer.from(bytes);

    // 埋め込まれたフォント本体が CFF 形式（先頭 OTTO）でないこと。
    // pdf-lib は .otf でも TrueType 用の入れ物で埋め込むため、
    // これが入っているとスマホなどのビューアで文字が消える
    expect(raw.includes(Buffer.from("OTTO", "latin1"))).toBe(false);
    // 本文が読み取れる（フォント埋め込みが壊れていない）こと
    expect(raw.includes(Buffer.from("NotoSansJP", "latin1"))).toBe(true);
  }, 60000);
});

describe("compactMyNumber（個人番号の空白・ハイフンを詰める）", () => {
  it("半角・全角の空白やハイフンを詰め、全角数字は半角にする", async () => {
    const { compactMyNumber } = await import("./fuyo-form");
    expect(compactMyNumber("1234 5678 9012")).toBe("123456789012");
    expect(compactMyNumber("１２３４　５６７８　９０１２")).toBe("123456789012");
    expect(compactMyNumber(" 1234-5678-9012 ")).toBe("123456789012");
    expect(compactMyNumber(null)).toBe("");
  });
  it("本人・扶養親族の個人番号欄に詰めて入る", async () => {
    const { buildFuyoFieldValues } = await import("./fuyo-form");
    const v = buildFuyoFieldValues(
      {
        kind: "入社時",
        worker: { name: "A", kana: "", birth: null, address: "", myNumber: "1234 5678 9012", hasSpouse: "" },
        householdHead: "A",
        headRelation: "本人",
        dependents: [],
      },
      "2026-11-09",
    );
    expect(v.texts["Text8"]).toBe("123456789012");
  });
});

describe("myNumberIssue（個人番号が空欄・12桁でないか）", () => {
  it("空欄・桁違いを見分ける（空白入りでも12桁なら問題なし）", async () => {
    const { myNumberIssue } = await import("./fuyo-form");
    expect(myNumberIssue("")).toBe("空欄");
    expect(myNumberIssue(null)).toBe("空欄");
    expect(myNumberIssue("  ")).toBe("空欄");
    expect(myNumberIssue("1234 5678 901")).toBe("12桁ではない");
    expect(myNumberIssue("1234 5678 9012")).toBeNull();
  });
});

describe("何年分の様式で作るか", () => {
  it("既定は今年の分。今年の様式が無ければ今年より前でいちばん新しい様式", () => {
    expect(defaultFuyoFormYear("2026-12-16").label).toBe("令和8年分");
    expect(defaultFuyoFormYear("2027-01-05").label).toBe("令和9年分");
    expect(defaultFuyoFormYear("2030-01-05").label).toBe("令和9年分");
    expect(defaultFuyoFormYear("2020-01-05").label).toBe("令和8年分");
    expect(resolveFuyoFormYear(2027, "2026-12-16").file).toBe("fuyo-r9.pdf");
    expect(resolveFuyoFormYear("2027", "2026-12-16").file).toBe("fuyo-r9.pdf");
    expect(resolveFuyoFormYear(undefined, "2026-12-16").file).toBe("fuyo-r8.pdf");
    expect(resolveFuyoFormYear(2099, "2026-12-16").file).toBe("fuyo-r8.pdf");
  });

  it("どの年の様式も、令和8年分の欄の名前（読み替え後）がすべてそろっている", async () => {
    const r8 = await PDFDocument.load(await readFile(path.join(process.cwd(), "public", "forms", "fuyo-r8.pdf")));
    const r8Names = r8.getForm().getFields().map((f) => f.getName());
    for (const fy of FUYO_FORM_YEARS) {
      const doc = await PDFDocument.load(await readFile(path.join(process.cwd(), "public", "forms", fy.file)));
      const names = new Set(doc.getForm().getFields().map((f) => f.getName()));
      const missing = r8Names.filter((n) => !names.has(fy.rename?.[n] ?? n));
      expect(missing, fy.label).toEqual([]);
    }
  }, 30000);

  it("令和9年分の様式に書き込める（16歳未満の生年月日は名前の変わった欄に入る）", async () => {
    const formYear = fuyoFormYear(2027)!;
    const template = await readFile(path.join(process.cwd(), "public", "forms", formYear.file));
    const font = await readFile(path.join(process.cwd(), "public", "fonts", "NotoSansJP-Regular.ttf"));
    const data: FuyoFormData = {
      ...DATA,
      dependents: [
        ...DATA.dependents,
        { ...DATA.dependents[2], name: "CHILD ONE", relation: "子", birth: "2018-03-04" },
        { ...DATA.dependents[2], name: "CHILD TWO", relation: "子", birth: "2020-10-11" },
      ],
    };
    const bytes = await fillFuyoForm(template, font, data, TODAY, { flatten: false, formYear });
    const form = (await PDFDocument.load(bytes)).getForm();
    expect(form.getTextField("Text7").getText()).toBe("BOY SAMNANG");
    expect(form.getTextField("Text26").getText()).toBe("PORY PHANNA");
    expect(form.getTextField("Text91").getText()).toBe("CHILD ONE");
    expect(form.getTextField("テキスト2").getText()).toBe("30"); // 平成30年
    expect(form.getTextField("テキスト3").getText()).toBe("3");
    expect(form.getTextField("テキスト4").getText()).toBe("4");
    expect(form.getTextField("Text101").getText()).toBe("CHILD TWO");
    expect(form.getTextField("テキスト5").getText()).toBe("2"); // 令和2年
    expect(form.getTextField("テキスト6").getText()).toBe("10");
    expect(form.getTextField("テキスト7").getText()).toBe("11");
    // flatten した確定版も作れる
    const flat = await fillFuyoForm(template, font, data, TODAY, { formYear });
    expect((await PDFDocument.load(flat)).getForm().getFields()).toHaveLength(0);
  }, 30000);
});

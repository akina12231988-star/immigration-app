import { describe, expect, it } from "vitest";
import {
  moveListItem,
  defaultQuoteItems,
  latestOnlineFee,
  newQuoteItemRow,
  newQuoteTextRow,
  onlineFeeWithCharge,
  printedQuoteItems,
  nextQuoteNumber,
  normalizeQuoteEvents,
  normalizeQuoteItems,
  normalizeQuoteRow,
  quoteAddressee,
  quoteMatches,
  quotePriceText,
  quoteItemFromProduct,
  quoteProductLabel,
  sortQuoteProducts,
  type QuoteProduct,
  productCandidatesFromQuotes,
  type QuoteItem,
  productsForQuote,
  isRegisteredQuoteItem,
  noteChoicesForItem,
} from "./quote";

describe("見積書（新規のお客様）", () => {
  it("既定の項目に変更申請・事前ガイダンス・生活オリエン・毎月の支援代・更新・印紙代・保険・紹介手数料が入る", () => {
    const names = defaultQuoteItems().map((i) => i.name).join("／");
    for (const w of ["在留資格変更許可申請", "事前ガイダンス", "生活オリエンテーション", "毎月の支援代", "更新許可申請", "収入印紙代", "特定技能総合保険", "人材紹介手数料"]) {
      expect(names).toContain(w);
    }
    const stamp = defaultQuoteItems().find((i) => i.name.includes("収入印紙代"));
    expect(stamp?.price).toBeNull();
    expect(stamp?.taxFree).toBe(true);
  });

  it("金額は税抜で、空欄は「—」", () => {
    expect(quotePriceText(78500)).toBe("78,500円");
    expect(quotePriceText(null)).toBe("—");
  });

  it("項目をそろえる（文字の金額も読む・壊れた行は捨てる）", () => {
    expect(normalizeQuoteItems([{ name: "A", price: "１２,０００円", unit: "毎月" }, null, 3])).toEqual([
      { kind: "item", on: true, name: "A", price: 12000, unit: "毎月", taxFree: false, note: "" },
    ]);
    expect(normalizeQuoteItems("x")).toEqual([]);
  });

  it("やりとりは新しい日付が上", () => {
    const ev = normalizeQuoteEvents([
      { id: "a", on: "2026-11-01", kind: "送付", body: "" },
      { id: "b", on: "2026-11-20", kind: "電話", body: "" },
    ]);
    expect(ev.map((e) => e.id)).toEqual(["b", "a"]);
  });

  it("宛先: 会社は御中＋担当者 様、個人は様だけ", () => {
    expect(quoteAddressee("株式会社テスト", "代表取締役 山田太郎")).toEqual({
      orgLine: "株式会社テスト 御中",
      personLine: "代表取締役 山田太郎 様",
    });
    expect(quoteAddressee("西田祐一", "西田祐一")).toEqual({ orgLine: "西田祐一 様", personLine: "" });
  });

  it("敬称を選べる（御中・様・なし）", () => {
    expect(quoteAddressee("和田", "", "御中")).toEqual({ orgLine: "和田 御中", personLine: "" });
    expect(quoteAddressee("株式会社テスト", "", "様")).toEqual({ orgLine: "株式会社テスト 様", personLine: "" });
    expect(quoteAddressee("株式会社テスト", "山田太郎", "様")).toEqual({ orgLine: "株式会社テスト", personLine: "山田太郎 様" });
    expect(quoteAddressee("株式会社テスト", "山田太郎", "なし")).toEqual({ orgLine: "株式会社テスト", personLine: "山田太郎" });
  });

  it("チェックを外した行と空の文字の行は印字しない", () => {
    const items = [
      { ...newQuoteItemRow(), name: "A" },
      { ...newQuoteItemRow(), name: "B", on: false },
      newQuoteTextRow("■ 見出し"),
      newQuoteTextRow(""),
    ];
    expect(printedQuoteItems(items).map((i) => i.name)).toEqual(["A", "■ 見出し"]);
    expect(normalizeQuoteItems([{ kind: "text", name: "x", on: false }])[0]).toMatchObject({ kind: "text", on: false });
  });

  it("印紙代の表のオンラインは決済手数料込み・次の見積書に引き継ぐ", () => {
    expect(onlineFeeWithCharge(27000, 330)).toBe(27330);
    expect(onlineFeeWithCharge(27000, null)).toBe(27000);
    const a = normalizeQuoteRow({ id: "a", online_fee: null });
    const b = normalizeQuoteRow({ id: "b", online_fee: 330, honorific: "様", attachment_ids: ["x", 1] });
    expect(latestOnlineFee([a, b])).toBe(330);
    expect(b.honorific).toBe("様");
    expect(b.attachment_ids).toEqual(["x"]);
  });

  it("見積書番号は同じ日の続き番号", () => {
    expect(nextQuoteNumber("2026-11-23", [])).toBe("M-20261123-1");
    expect(nextQuoteNumber("2026-11-23", ["M-20261123-1", "M-20261123-3", "M-20261122-9"])).toBe("M-20261123-4");
  });

  it("検索は会社名・やりとりの中身も見る", () => {
    const q = normalizeQuoteRow({ id: "1", addressee_name: "株式会社A", events: [{ id: "e", on: "2026-11-01", kind: "電話", body: "2名検討中" }] });
    expect(quoteMatches(q, "検討")).toBe(true);
    expect(quoteMatches(q, "株式会社B")).toBe(false);
    expect(q.status).toBe("作成中");
    expect(q.show_stamp_table).toBe(true);
  });
});

describe("moveListItem（ドラッグで並べ替え）", () => {
  it("下へ・上へ動かせる。範囲外や同じ位置はそのまま", () => {
    expect(moveListItem(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveListItem(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveListItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
    expect(moveListItem(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });
});

describe("商品項目（quote_products）", () => {
  const p = (o: Partial<QuoteProduct>): QuoteProduct => ({
    id: "x",
    name: "項目",
    price: 1000,
    unit: "1人あたり",
    taxFree: false,
    note: "",
    field: "",
    customer: "",
    noteOptions: [],
    sortOrder: 0,
    ...o,
  });
  it("見積書の項目の行にする", () => {
    expect(quoteItemFromProduct(p({ name: "特定技能総合保険", price: 8820, unit: "1人・1年", taxFree: true, note: "会社負担のとき" }))).toEqual({
      kind: "item",
      on: true,
      name: "特定技能総合保険",
      price: 8820,
      unit: "1人・1年",
      taxFree: true,
      note: "会社負担のとき",
    });
  });
  it("分野が合うものを先に、分野なし、ほかの分野の順。中は並び順", () => {
    const list = [p({ id: "a", field: "建設", sortOrder: 1 }), p({ id: "b", sortOrder: 2 }), p({ id: "c", field: "農業", sortOrder: 3 }), p({ id: "d", sortOrder: 1 })];
    expect(sortQuoteProducts(list, "農業").map((x) => x.id)).toEqual(["c", "d", "b", "a"]);
  });
  it("備考のパターンが見分けられる見出し", () => {
    expect(quoteProductLabel(p({ name: "保険", price: null, unit: "実費", taxFree: true, note: "本人負担のとき", field: "農業" }))).toBe(
      "保険・—・実費・非課税・備考: 本人負担のとき・【農業】",
    );
  });
  it("見積書の分野を読む（列が無ければ空）", () => {
    expect(normalizeQuoteRow({ id: "1", field: "農業" }).field).toBe("農業");
    expect(normalizeQuoteRow({ id: "1" }).field).toBe("");
  });
});

describe("商品項目に登録した項目だけを見積書に出す", () => {
  const item = (name: string, note = ""): QuoteItem => ({ kind: "item", on: true, name, price: 1000, unit: "1人あたり", taxFree: false, note });
  const prod = (name: string, note = ""): QuoteProduct => ({ id: name + note, name, price: 1000, unit: "1人あたり", taxFree: false, note, field: "", customer: "", noteOptions: [], sortOrder: 0 });
  it("登録していない項目の行は外し、文字の行は残す。商品項目が読めないときは外さない", () => {
    const items: QuoteItem[] = [newQuoteTextRow("見出し"), item("A"), item("B"), item("A", "別の備考")];
    expect(printedQuoteItems(items, [prod("A")]).map((i) => i.name + i.note)).toEqual(["見出し", "A"]);
    expect(printedQuoteItems(items, null)).toHaveLength(4);
  });
  it("保存済みの見積書から、未登録の項目を重ねずに集める", () => {
    const quotes = [
      { items: [item("A"), item("B"), newQuoteTextRow("見出し")], field: "農業" },
      { items: [item("B"), item("C", "更新のとき")], field: "" },
    ];
    expect(productCandidatesFromQuotes(quotes, [prod("A")]).map((c) => `${c.name}|${c.note}|${c.field}`)).toEqual([
      "B||農業",
      "C|更新のとき|",
    ]);
  });
});

describe("会社ごとの商品項目（0244）", () => {
  const prod = (id: string, price: number, customer = ""): QuoteProduct => ({
    id,
    name: "更新の取次費",
    price,
    unit: "1人あたり",
    taxFree: false,
    note: "",
    field: "",
    customer,
    noteOptions: [],
    sortOrder: 0,
  });
  const list = [prod("all", 18000), prod("a", 15000, "株式会社Ａ"), prod("b", 12000, "株式会社B")];
  it("その会社向けとすべての会社向けだけを使える（全角半角・空白の違いは同じ会社）", () => {
    expect(productsForQuote(list, "株式会社A").map((p) => p.id)).toEqual(["all", "a"]);
    expect(productsForQuote(list, "").map((p) => p.id)).toEqual(["all"]);
  });
  it("その会社向けの金額の行は、その会社の見積書でだけ印字される", () => {
    const items: QuoteItem[] = [{ kind: "item", on: true, name: "更新の取次費", price: 15000, unit: "1人あたり", taxFree: false, note: "" }];
    expect(printedQuoteItems(items, productsForQuote(list, "株式会社A"))).toHaveLength(1);
    expect(printedQuoteItems(items, productsForQuote(list, "株式会社B"))).toHaveLength(0);
  });
  it("その会社向けを先に並べる", () => {
    expect(sortQuoteProducts(productsForQuote(list, "株式会社A"), "", "株式会社A").map((p) => p.id)).toEqual(["a", "all"]);
  });
});

describe("備考のパターン（0244 note_options）", () => {
  const p: QuoteProduct = { id: "a", name: "申請取次", price: 50000, unit: "1件", taxFree: false, note: "会社負担のとき", noteOptions: ["本人負担のとき"], field: "", customer: "", sortOrder: 0 };
  const row = (note: string): QuoteItem => ({ ...newQuoteItemRow(), name: "申請取次", price: 50000, unit: "1件", taxFree: false, note });
  it("パターンのどれか・備考なしなら登録済み", () => {
    expect(isRegisteredQuoteItem(row("会社負担のとき"), [p])).toBe(true);
    expect(isRegisteredQuoteItem(row("本人負担のとき"), [p])).toBe(true);
    expect(isRegisteredQuoteItem(row(""), [p])).toBe(true);
    expect(isRegisteredQuoteItem(row("別の備考"), [p])).toBe(false);
  });
  it("トグルの選択肢を出す", () => {
    expect(noteChoicesForItem(row(""), [p])).toEqual(["会社負担のとき", "本人負担のとき"]);
  });
  it("保存済み見積書の別々の備考は1つの商品項目のパターンにまとめる", () => {
    const quotes = [{ field: "", items: [row("A")] }, { field: "", items: [row("B")] }];
    const c = productCandidatesFromQuotes(quotes, []);
    expect(c).toHaveLength(1);
    expect([c[0].note, ...c[0].noteOptions]).toEqual(["A", "B"]);
  });
});

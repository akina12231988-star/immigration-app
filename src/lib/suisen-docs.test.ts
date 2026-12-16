import { describe, expect, it } from "vitest";
import {
  SUISEN_DOC_LISTS,
  suisenAutoFiles,
  suisenCaseOf,
  suisenDocKey,
  suisenDocsAvailable,
  suisenDocsHref,
  suisenItemState,
  suisenOwnFiles,
  suisenPageKey,
  suisenProgress,
  type SuisenDocRow,
} from "./suisen-docs";

const row = (doc_key: string, over: Partial<SuisenDocRow> = {}): SuisenDocRow => ({
  id: doc_key,
  doc_key,
  note: "",
  storage_path: `p/${doc_key}`,
  ...over,
});
const def = (id: string) => SUISEN_DOC_LISTS.技能実習.find((d) => d.id === id)!;

describe("推薦状の書類の一覧", () => {
  it("技能実習・留学とも7件で、（1）〜（7）の順", () => {
    expect(SUISEN_DOC_LISTS.技能実習.map((d) => d.no)).toEqual(["（1）", "（2）", "（3）", "（4）", "（5）", "（6）", "（7）"]);
    expect(SUISEN_DOC_LISTS.留学.map((d) => d.no)).toEqual(["（1）", "（2）", "（3）", "（4）", "（5）", "（6）", "（7）"]);
    expect(SUISEN_DOC_LISTS.留学.find((d) => d.no === "（4）")?.label).toContain("卒業証明書");
  });

  it("在留資格が留学なら留学、それ以外は技能実習。ベトナムだけ使える", () => {
    expect(suisenCaseOf("留学")).toBe("留学");
    expect(suisenCaseOf("技能実習（2号ロ）")).toBe("技能実習");
    expect(suisenCaseOf("")).toBe("技能実習");
    expect(suisenDocsAvailable("ベトナム")).toBe(true);
    expect(suisenDocsAvailable("カンボジア")).toBe(false);
    expect(suisenDocsAvailable("")).toBe(false);
  });

  it("保存キーは prep_suisen_<id>、2枚目から _p2", () => {
    expect(suisenDocKey("moc")).toBe("prep_suisen_moc");
    expect(suisenPageKey("moc", 1)).toBe("prep_suisen_moc");
    expect(suisenPageKey("moc", 2)).toBe("prep_suisen_moc_p2");
  });

  it("このページの添付・ほかの所の添付・用意した／不要で状態が決まる", () => {
    expect(suisenItemState(def("moc"), [])).toBe("まだ");
    expect(suisenItemState(def("moc"), [row("prep_suisen_moc_p2")])).toBe("添付済み");
    // ファイルの無い行（用意した・不要だけ）
    expect(suisenItemState(def("envelope"), [row("prep_suisen_envelope", { storage_path: "", note: "用意した" })])).toBe("用意した");
    expect(suisenItemState(def("exam"), [row("prep_suisen_exam", { storage_path: "", note: "不要" })])).toBe("不要");
    // 基本情報の合格証（別のキー）も添付済みに数える。ほかの書類のキーは数えない
    expect(suisenItemState(def("exam"), [row("cert_senmongai_a1b2c3")])).toBe("添付済み");
    expect(suisenItemState(def("exam"), [row("cert_senmonkyu")])).toBe("まだ");
    expect(suisenItemState(def("kenshu"), [row("cert_senmonkyu")])).toBe("添付済み");
    // パスポートは出入国の記録のファイルでもよい
    expect(suisenItemState(def("passport"), [], 1)).toBe("添付済み");
    expect(suisenItemState(def("passport"), [row("cert_passport")])).toBe("添付済み");
  });

  it("ファイルの無い行は添付に数えない。並びは1枚目から", () => {
    const docs = [row("prep_suisen_app_p2"), row("prep_suisen_app"), row("prep_suisen_app_p10"), row("prep_suisen_app_p3", { storage_path: "" })];
    expect(suisenOwnFiles(def("app"), docs).map((d) => d.doc_key)).toEqual(["prep_suisen_app", "prep_suisen_app_p2", "prep_suisen_app_p10"]);
    expect(suisenAutoFiles(def("app"), docs)).toEqual([]);
  });

  it("そろった数と、まだの書類", () => {
    const p = suisenProgress(SUISEN_DOC_LISTS.技能実習, [row("prep_suisen_app"), row("prep_suisen_juminhyo")], 1);
    // （1）に添付すると（3）MOC の表も添付済み（ひな形に両方のページが入っている）
    expect(p).toMatchObject({ done: 4, total: 7 });
    expect(p.missing[0]).toMatch(/^（4）/);
  });

  it("（3）MOC に基づく特定技能外国人表は、（1）の添付（2枚目以降も）でも添付済みになる", () => {
    expect(suisenItemState(def("moc"), [])).toBe("まだ");
    expect(suisenItemState(def("moc"), [row("prep_suisen_app")])).toBe("添付済み");
    expect(suisenItemState(def("moc"), [row("prep_suisen_app_p2")])).toBe("添付済み");
    expect(suisenItemState(def("moc"), [row("prep_suisen_moc")])).toBe("添付済み");
    // 「用意した」などの印だけでファイルが無い（1）は数えない
    expect(suisenItemState(def("moc"), [row("prep_suisen_app", { storage_path: "", note: "用意した" })])).toBe("まだ");
    // 留学の一覧でも同じ
    const moc = SUISEN_DOC_LISTS.留学.find((d) => d.id === "moc")!;
    expect(suisenItemState(moc, [row("prep_suisen_app")])).toBe("添付済み");
  });

  it("ページのリンク", () => {
    expect(suisenDocsHref("w1")).toBe("/workers/w1/application-prep/suisen");
    expect(suisenDocsHref("w1", "No 12")).toBe("/workers/w1/application-prep/suisen?todo=No%2012");
  });
});

describe("返信用封筒の宛名", () => {
  it("（7）返信用封筒に、コピーできる宛名がある", () => {
    for (const c of ["技能実習", "留学"] as const) {
      const env = SUISEN_DOC_LISTS[c].find((d) => d.id === "envelope")!;
      expect(env.copyText?.text).toBe(
        "住所：〒861-8045 熊本県熊本市東区小山2-13-20 日産共同住宅201\n登録支援機関VUONG VAN THANH\ntel:050-8890-4000",
      );
    }
  });
});

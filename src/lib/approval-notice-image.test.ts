import { describe, expect, it } from "vitest";
import {
  approvalNoticeCountLabel,
  approvalNoticeFileName,
  approvalNoticeHeadline,
  fieldRowsOf,
  addMonthsYmd,
  receiveByText,
  buildApprovalNoticeItems,
  chunkApprovalNoticeItems,
  defaultNoticeDate,
  formatJpDate,
  nowLabel,
  wrapByWidth,
} from "./approval-notice-image";

const app = {
  id: "a1",
  name: "NGUYEN THI HONG",
  organizationName: "有限会社國崎青果",
  assignee: "木村",
  applicationDate: "2026-09-02",
  applicationNumber: "EC2109130",
  applicationContent: "在留期間の更新許可" as const,
  approvalDate: "2026-10-17",
  residenceExpiryAtApply: "2026-11-15",
  stampFeeAmount: 33000,
};

describe("許可のお知らせ画像のデータ", () => {
  it("申請から1枠ぶんの項目を作る（空は — や未登録にする）", () => {
    const items = buildApprovalNoticeItems(
      [app, { ...app, id: "a2", stampFeeAmount: undefined, organizationName: null, assignee: "", applicationNumber: "", applicationContent: "", approvalDate: undefined, residenceExpiryAtApply: undefined }],
      { today: "2026-10-18", via: "はがき", custodyNoLabel: (a) => (a.id === "a1" ? "012" : "—"), tantouLabel: (a) => (a.id === "a1" ? "野口" : ""), todoNoLabel: (a) => (a.id === "a1" ? "T-245" : ""), stampPayerOf: (a) => (a.id === "a1" ? "会社立替" : "") },
    );
    expect(items[0]).toEqual({
      id: "a1",
      name: "NGUYEN THI HONG",
      org: "有限会社國崎青果",
      todoNo: "T-245",
      tantou: "野口",
      assignee: "木村",
      custodyNo: "012",
      applicationDate: "2026-09-02",
      applicationNo: "EC2109130",
      content: "在留期間の更新許可",
      noticeDate: "2026-10-17",
      via: "はがき",
      visaExpiry: "2026-11-15",
      receiveBy: "2027-01-15",
      stampFee: "33,000円（オンラインは 27,000円）",
      stampPayer: "会社立替（実質本人負担）",
    });
    expect(items[1]).toMatchObject({ org: "所属機関未設定", todoNo: "—", tantou: "—", assignee: "—", custodyNo: "—", applicationNo: "未登録", content: "未登録", noticeDate: "2026-10-18", visaExpiry: "未登録", receiveBy: "", stampPayer: "未設定" });
    // 枠の項目: 1行目に連絡が来た日・TODO番号・担当者、2行目に申請日・申請番号・申請内容、3行目に取次士（薄い赤）・預り番号
    const rows = fieldRowsOf(items[0]);
    expect(rows.map((r) => r.map((f) => f.label))).toEqual([
      ["許可の連絡が来た日", "TODO番号", "担当者"],
      ["申請日", "申請番号", "申請内容"],
      ["取次士", "預り番号", "現在のビザ期限日"],
      ["収入印紙代", "印紙代の負担"],
    ]);
    expect(rows[2][2].value).toBe("2026-11-15");
    // 受け取り期限（ビザ期限日の2か月後）を赤字で出す。期限日が無ければ出さない
    expect(receiveByText(items[0])).toBe("※ ビザ期限日から2か月後の 2027-01-15 までに在留カードを受け取ってください");
    expect(receiveByText(items[1])).toBe("");
    expect(rows[0][1].value).toBe("T-245");
    expect(rows[0][2].value).toBe("野口");
    expect(rows[2][0]).toMatchObject({ value: "木村", tone: "alert" });
    expect(rows[0][0].tone).toBe("ok");
  });

  it("右上の人数は許可人数（全体）と何枚目か", () => {
    expect(approvalNoticeCountLabel(5)).toEqual({ count: "許可人数 5名", page: "" });
    expect(approvalNoticeCountLabel(10, 1, 2, 1, 5)).toEqual({ count: "許可人数 10名", page: "1枚目／2枚（1〜5番）" });
    expect(approvalNoticeCountLabel(10, 2, 2, 6, 10)).toEqual({ count: "許可人数 10名", page: "2枚目／2枚（6〜10番）" });
  });

  it("人ごとに連絡が来た日・手段を直せる", () => {
    const [i] = buildApprovalNoticeItems([app], {
      today: "2026-10-18",
      via: "はがき",
      custodyNoLabel: () => "—",
      overrides: { a1: { noticeDate: "2026-10-16", via: "メール" } },
    });
    expect(i.noticeDate).toBe("2026-10-16");
    expect(i.via).toBe("メール");
  });

  it("連絡が来た日の初期値は許可日、無ければ今日", () => {
    expect(defaultNoticeDate({ approvalDate: "2026-10-01" }, "2026-10-18")).toBe("2026-10-01");
    expect(defaultNoticeDate({ approvalDate: undefined }, "2026-10-18")).toBe("2026-10-18");
  });

  it("1枚の人数で分ける", () => {
    expect(chunkApprovalNoticeItems([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
    expect(chunkApprovalNoticeItems([1, 2], 0)).toEqual([[1, 2]]);
    expect(chunkApprovalNoticeItems([], 5)).toEqual([]);
  });

  it("見出しの日付", () => {
    expect(formatJpDate("2026-10-07")).toBe("2026年10月7日");
    expect(formatJpDate("")).toBe("");
    expect(approvalNoticeHeadline([{ noticeDate: "2026-10-17" }, { noticeDate: "2026-10-17" }])).toBe("許可のお知らせ　2026年10月17日");
    expect(approvalNoticeHeadline([{ noticeDate: "2026-10-17" }, { noticeDate: "2026-10-16" }])).toBe(
      "許可のお知らせ　2026年10月16日〜2026年10月17日",
    );
    expect(approvalNoticeHeadline([])).toBe("許可のお知らせ");
  });

  it("ファイル名と作成日時", () => {
    expect(approvalNoticeFileName("2026-10-17", 3)).toBe("許可のお知らせ_2026-10-17_3名.png");
    expect(approvalNoticeFileName("2026-10-17", 5, 1, 2)).toBe("許可のお知らせ_2026-10-17_5名_1of2.png");
    expect(nowLabel(new Date(2026, 9, 17, 15, 7))).toBe("2026-10-17 15:07");
  });

  it("文字幅で1文字ずつ折り返す", () => {
    const measure = (s: string) => Array.from(s).length * 10;
    expect(wrapByWidth(measure, "あいうえおかきくけこ", 45)).toEqual(["あいうえ", "おかきく", "けこ"]);
    expect(wrapByWidth(measure, "", 45)).toEqual([""]);
    expect(wrapByWidth(measure, "あ\nい", 45)).toEqual(["あ", "い"]);
  });
});

describe("addMonthsYmd（ビザ期限日の2か月後）", () => {
  it("同じ日。その日が無い月は月末", () => {
    expect(addMonthsYmd("2026-11-15", 2)).toBe("2027-01-15");
    expect(addMonthsYmd("2026-12-31", 2)).toBe("2027-02-28");
    expect(addMonthsYmd("2027-12-31", 2)).toBe("2028-02-29");
    expect(addMonthsYmd("2026-08-31", 2)).toBe("2026-10-31");
    expect(addMonthsYmd("", 2)).toBe("");
  });
});

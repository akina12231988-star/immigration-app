import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { SUBMISSION_ITEMS, buildSubmissionRows } from "./submission-list";
import { SUBMISSION_PDF_TEMPLATES, canFillSubmissionPdf, fillSubmissionPdf } from "./submission-pdf";

const pub = (p: string) => readFileSync(path.join(process.cwd(), "public", p));
const base = { jointKind: "単独", hasKokuho: false, hasNenkin: true, flexYear: false, assen: "なし", nationality: "カンボジア", certPattern: "専門級" };

describe("提出書類一覧表を入管の様式の PDF で作る", () => {
  it("様式の行の数が一覧表の書類の数と同じ", () => {
    expect(SUBMISSION_PDF_TEMPLATES["1"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "1").length);
    expect(SUBMISSION_PDF_TEMPLATES["3agri"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "3agri").length);
    expect(SUBMISSION_PDF_TEMPLATES["2-3agri"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "2-3agri").length);
  });

  it("1号も2号も様式の PDF で作れる", () => {
    expect(canFillSubmissionPdf(buildSubmissionRows({}, base, { agri: true }))).toBe(true);
    expect(canFillSubmissionPdf(buildSubmissionRows({}, base, { agri: true, ssw2: true }))).toBe(true);
    expect(SUBMISSION_PDF_TEMPLATES["2-1"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "2-1").length);
  });

  it("2号: 表紙＋第1表（4ページ）と農業の第3表の8の1（1ページ）", async () => {
    const rows = buildSubmissionRows({}, base, { agri: true, ssw2: true });
    const bytes = await fillSubmissionPdf({
      templates: { "2-1": pub("forms/submission-ssw2.pdf"), "2-3agri": pub("forms/submission-ssw2-agri.pdf") },
      fontBytes: pub("fonts/NotoSansJP-Regular.ttf"),
      rows,
      workerName: "A",
      orgName: "B",
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(5);
  }, 30000);

  it("1号の更新: 表紙＋第1表（3ページ）と農業の第3表の2の1（1ページ）。過去の申請情報も書ける", async () => {
    const rows = buildSubmissionRows({}, base, { agri: true, renewal: true });
    expect(canFillSubmissionPdf(rows)).toBe(true);
    expect(SUBMISSION_PDF_TEMPLATES.r1?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "r1").length);
    expect(SUBMISSION_PDF_TEMPLATES.r3agri?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "r3agri").length);
    const bytes = await fillSubmissionPdf({
      templates: { r1: pub("forms/submission-ssw1-renewal.pdf"), r3agri: pub("forms/submission-ssw1-renewal-agri.pdf") },
      fontBytes: pub("fonts/NotoSansJP-Regular.ttf"),
      rows,
      workerName: "NGUYEN VAN A",
      orgName: "株式会社サンプル農園",
      past: { "u1-6": { on: "2026-05-01", no: "福オンCV26009566" }, "u3a-2": { on: "2025-11-01", no: "福オンCV25000001" } },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
  }, 30000);

  it("2号の更新: 表紙＋第1表（3ページ）と農業の第3表の2の1（1ページ）。過去の申請情報も書ける", async () => {
    const rows = buildSubmissionRows({}, base, { agri: true, ssw2: true, renewal: true });
    expect(canFillSubmissionPdf(rows)).toBe(true);
    expect(SUBMISSION_PDF_TEMPLATES["2r1"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "2r1").length);
    expect(SUBMISSION_PDF_TEMPLATES["2r3agri"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "2r3agri").length);
    const bytes = await fillSubmissionPdf({
      templates: { "2r1": pub("forms/submission-ssw2-renewal.pdf"), "2r3agri": pub("forms/submission-ssw2-renewal-agri.pdf") },
      fontBytes: pub("fonts/NotoSansJP-Regular.ttf"),
      rows,
      workerName: "NGUYEN VAN A",
      orgName: "株式会社サンプル農園",
      past: { "v2-7": { on: "2026-05-01", no: "福オンCV26009566" } },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
  }, 30000);

  it("2号の建設: 表紙＋第1表（4ページ）と建設の第3表の3（1ページ）。過去の申請情報も書ける", async () => {
    const rows = buildSubmissionRows({ "s2c-2-1-1": "有", "s2c-2-1-2": "有", "s2c-2-2-1": "無" }, base, { agri: false, construction: true, ssw2: true });
    expect(canFillSubmissionPdf(rows)).toBe(true);
    expect(SUBMISSION_PDF_TEMPLATES["2-3const"]?.rows).toHaveLength(SUBMISSION_ITEMS.filter((i) => i.table === "2-3const").length);
    const bytes = await fillSubmissionPdf({
      templates: { "2-1": pub("forms/submission-ssw2.pdf"), "2-3const": pub("forms/submission-ssw2-construction.pdf") },
      fontBytes: pub("fonts/NotoSansJP-Regular.ttf"),
      rows,
      workerName: "NGUYEN VAN A",
      orgName: "株式会社サンプル建設",
      past: { "s2c-1": { on: "2026-05-01", no: "福オンCV26009566" } },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(5);
  }, 30000);

  it("表紙＋第1表（4ページ）と農業の第3表（1ページ）を1つの PDF にする", async () => {
    const rows = buildSubmissionRows({ "t1-4-1": "無" }, base, { agri: true });
    const bytes = await fillSubmissionPdf({
      templates: { "1": pub("forms/submission-ssw1.pdf"), "3agri": pub("forms/submission-ssw1-agri.pdf") },
      fontBytes: pub("fonts/NotoSansJP-Regular.ttf"),
      rows,
      workerName: "NGUYEN VAN A",
      orgName: "株式会社サンプル農園",
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(5);
  }, 30000);
});

describe("過去に提出した申請情報の欄", () => {
  it("様式ごとに、欄の数が「過去1年以内なら省略可」の書類の数と同じ", async () => {
    const { SUBMISSION_PDF_TEMPLATES } = await import("./submission-pdf");
    const { SUBMISSION_ITEMS, normalizeSubmissionPast, submissionPastDateText } = await import("./submission-list");
    for (const [table, tpl] of Object.entries(SUBMISSION_PDF_TEMPLATES)) {
      const n = SUBMISSION_ITEMS.filter((i) => i.table === table && i.pastInfo).length;
      expect(tpl?.past?.length ?? 0).toBe(n);
    }
    expect(normalizeSubmissionPast({ "t1-9": { on: "2026-05-01", no: " R08-1 " }, x: { on: "", no: "" }, y: 1 })).toEqual({
      "t1-9": { on: "2026-05-01", no: "R08-1" },
      x: { on: "", no: "" }, // 転用するが、まだ空
    });
    expect(submissionPastDateText("2026-05-01")).toBe("2026年5月1日");
  });
});

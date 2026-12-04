import { categoriesFor } from "@/lib/industries";
import { normalizeOrgSearchText } from "@/lib/org-search";
import { visaHistoryForCurrentOrg, type VisaHistoryEmployment } from "@/lib/visa-history";
import type { RosterHistoryEntry } from "@/types/db";

// ---- 労働者名簿（worker_rosters）のロジック ----

// 分野名をそのまま使うと不自然になるものの言い換え
const INDUSTRY_BASE: Record<string, string> = {
  宿泊: "宿泊業",
};

// 職種単位の言い換え（アルゴリズムでは不自然になるもの）
const JOB_BASE: Record<string, string> = {
  "漁業／養殖業": "養殖業",
};

// 「分野／職種」から労働者名簿の「業務の種類」欄の記載文を作る。
// 例: 農業／耕種農業全般 → 耕種農業の一般社員（役員なし）
//     建設／土木 → 建設（土木）の一般社員（役員なし）
//     介護（職種が1つの分野） → 介護の一般社員（役員なし）
export function rosterWorkKind(field: string): string {
  const [industry = "", job = ""] = field.split("／");
  if (!industry.trim()) return "";
  const base = workKindBase(industry.trim(), job.trim());
  return `${base}の一般社員（役員なし）`;
}

function workKindBase(industry: string, job: string): string {
  const override = JOB_BASE[`${industry}／${job}`];
  if (override) return override;

  const industryBase = INDUSTRY_BASE[industry] ?? industry;
  if (!job) return industryBase;

  // 「全般」と付記の（）を外す: 飲食料品製造業全般（酒類を除く） → 飲食料品製造業
  const stripped = job.replace(/（[^）]*）/g, "").replace(/全般$/, "").trim();
  if (!stripped || stripped === industry) return industryBase;

  // 職種が1つしかない分野は分野名で言い表せる（例: 介護・ビルクリーニング・自動車整備）
  if (categoriesFor(industry).length <= 1) return industryBase;

  // 「◯◯全般」は職種名がそのまま業務を表す（例: 耕種農業全般 → 耕種農業）
  if (/全般/.test(job)) return stripped;

  // 細分化された区分は「分野（区分）」で表す（例: 建設（土木））
  return `${industryBase}（${stripped}）`;
}

// YYYY-MM-DD → 「1999年12月12日」（それ以外の文字列はそのまま返す）
export function rosterJpDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr;
  return `${Number(m[1])}年${Number(m[2])}月${Number(m[3])}日`;
}

// 履歴の年月日文字列を並び替え用のキー（YYYY-MM-DD）にする。
// 「2026年8月1日」「2026-08-01」「2026/8/1」「令和8年8月1日」などを解釈。読めなければ null
export function rosterDateKey(s: string): string | null {
  const pad = (v: string) => v.padStart(2, "0");
  const t = s.trim();
  let m = t.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = t.match(/^(明治|大正|昭和|平成|令和)(元|\d{1,2})年(\d{1,2})月(\d{1,2})日$/);
  if (m) {
    const base = { 明治: 1867, 大正: 1911, 昭和: 1925, 平成: 1988, 令和: 2018 }[
      m[1] as "明治" | "大正" | "昭和" | "平成" | "令和"
    ];
    const y = base + (m[2] === "元" ? 1 : Number(m[2]));
    return `${y}-${pad(m[3])}-${pad(m[4])}`;
  }
  return null;
}

// 履歴を年月日の昇順（上から下へ時系列順）に並び替える。
// 日付が読めない行（未入力・自由記述）は順序を保ったまま末尾に置く
export function sortRosterHistory<T extends { on: string }>(rows: T[]): T[] {
  const dated = rows.filter((r) => rosterDateKey(r.on) !== null);
  const undated = rows.filter((r) => rosterDateKey(r.on) === null);
  dated.sort((a, b) =>
    (rosterDateKey(a.on) as string).localeCompare(rosterDateKey(b.on) as string),
  );
  return [...dated, ...undated];
}

// 労働者名簿の保存期間の満了日。労働基準法第109条・施行規則第56条で、数え始めは
// 「労働者の死亡、退職又は解雇の日」。期間は5年（経過措置で当分は3年だが、長いほうの5年で守る）
export function rosterRetentionEnd(baseOn: string): string {
  const d = new Date(`${baseOn}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  d.setUTCFullYear(d.getUTCFullYear() + 5);
  return d.toISOString().slice(0, 10);
}

// 名簿の「解雇・退職または死亡」の年月日（「2026年7月31日」など）から保存期間の満了日を出す。
// まだ在職中（年月日が空・読めない）なら ""（在職中はずっと保存）
export function rosterRetentionEndFromLeaving(leavingOn: string | null | undefined): string {
  const key = leavingOn ? rosterDateKey(leavingOn) : null;
  return key ? rosterRetentionEnd(key) : "";
}

// 保存期間内か（today は YYYY-MM-DD）。在職中（退職などの年月日が無い）は期間内扱いにして保護する
export function isWithinRosterRetention(leavingOn: string | null | undefined, today: string): boolean {
  const end = rosterRetentionEndFromLeaving(leavingOn);
  return !end || today <= end;
}

// ---- 在留資格の許可を履歴に残す ----

// 在留資格の許可を履歴の1行にする（例: 2026年8月19日「特定技能1号ビザの許可」）。
// 許可年月日が無ければ null
export function residencePermitHistory(
  residenceStatus: string,
  permitOn: string | null,
): RosterHistoryEntry | null {
  if (!permitOn) return null;
  const status = (residenceStatus ?? "").trim();
  return {
    on: rosterJpDate(permitOn),
    content: status ? `${status}ビザの許可` : "在留資格の許可",
  };
}

// 履歴に在留資格の許可の行を足す（同じ年月日の行が既にあるときは足さない）。
// 並び順は年月日の古い順にそろえる
export function withResidencePermitHistory(
  history: RosterHistoryEntry[],
  residenceStatus: string,
  permitOn: string | null,
): RosterHistoryEntry[] {
  const row = residencePermitHistory(residenceStatus, permitOn);
  if (!row) return sortRosterHistory(history);
  const key = rosterDateKey(row.on);
  const already = history.some((h) => rosterDateKey(h.on) === key);
  return sortRosterHistory(already ? history : [...history, row]);
}

// ---- 在留資格の履歴（許可ごと）を労働者名簿の履歴にする ----

// 名簿に載せる許可1件（在留資格の履歴の行から、名簿に要る項目だけ）
export interface RosterPermit {
  permitDate: string; // 許可日（YYYY-MM-DD）
  status: string; // 在留資格（特定技能1号 など）
  label: string; // 「特定技能1号 更新許可」などの言い方（更新／認定を見分ける）
}

// 許可1件を履歴の1行にする（例: 2026年10月22日「特定技能1号ビザの更新許可」）
export function visaPermitHistory(p: RosterPermit): RosterHistoryEntry {
  const status = (p.status ?? "").trim() || "在留資格";
  const kind = p.label.includes("更新") ? "更新許可" : p.label.includes("認定") ? "認定" : "許可";
  return { on: rosterJpDate(p.permitDate), content: `${status}ビザの${kind}` };
}

// 履歴に、その会社にいる間の許可を全部足す（同じ年月日の行が既にあるときは足さない）。
// 並び順は年月日の古い順にそろえる。許可が1件も無ければ履歴はそのまま
export function withVisaPermitHistory(
  history: RosterHistoryEntry[],
  permits: RosterPermit[],
): RosterHistoryEntry[] {
  const out = [...history];
  for (const p of permits) {
    if (!p.permitDate) continue;
    const row = visaPermitHistory(p);
    const key = rosterDateKey(row.on);
    if (out.some((h) => rosterDateKey(h.on) === key)) continue;
    out.push(row);
  }
  return sortRosterHistory(out);
}

// 保存した名簿に足す許可は、保存したあとに受けた許可だけにする。
// 保存した名簿の履歴は人が直した内容なので、消した許可の行を足し直さないため（新しい更新許可などは足す）
export function permitsAfterSaved<T extends RosterPermit>(permits: T[], savedAt: string | null | undefined): T[] {
  const day = (savedAt ?? "").slice(0, 10);
  if (!day) return permits;
  return permits.filter((p) => p.permitDate > day);
}

// その会社の名簿に載せる許可。在籍の始まり（start）から今までに使っていた許可と、
// 職歴の上でその会社にいた日に受けた許可（機関名は全角・半角・空白の違いを無視して比べる）。
// 在籍の始まりが分からなければ、職歴でその会社にいた日の許可だけ（職歴も無ければ全部）
export function rosterPermitsForOrg<T extends RosterPermit>(
  rows: T[],
  histories: VisaHistoryEmployment[],
  orgName: string,
  start: string | null | undefined,
): T[] {
  const sameOrg = (a: string, b: string) => normalizeOrgSearchText(a) === normalizeOrgSearchText(b);
  if (start) return visaHistoryForCurrentOrg(rows, histories, orgName, start, sameOrg);
  const atOrg = orgName
    ? histories.filter((h) => h.visa !== "本国での職歴" && sameOrg(h.org_name, orgName))
    : [];
  if (atOrg.length === 0) return [...rows].sort((a, b) => a.permitDate.localeCompare(b.permitDate));
  return [...rows]
    .filter((r) => atOrg.some((h) => h.start_date <= r.permitDate && (h.end_date === null || r.permitDate <= h.end_date)))
    .sort((a, b) => a.permitDate.localeCompare(b.permitDate));
}

// ---- 印刷（PDF保存）のファイル名 ----

// 「労働者名簿_氏名_会社名」。ファイル名に使えない記号は「-」にする
export function rosterFileName(workerName: string, companyName: string): string {
  const safe = (v: string) => (v ?? "").replace(/[\\/:*?"<>|]/g, "-").trim();
  return ["労働者名簿", safe(workerName), safe(companyName)].filter(Boolean).join("_");
}

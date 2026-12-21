// 当社が支援していない特定技能２号の方（ご自分で行政書士に頼んだ方など）が、
// 当社で支援している外国人を「指導を受ける対象者」にしているときの記録（0250）と、
// 所属機関の「２号の指導体制」から出す在籍名簿（２号の指導担当つき）のエクセル。

import type { CellValue, SheetSpec } from "@/lib/xlsx-export";
import { calcSsw } from "@/lib/ssw/calc";
import type { WorkHistory } from "@/types/ssw";

export interface Ssw2ExternalInstructor {
  id: string;
  organization_id: string;
  name: string; // ２号の方の氏名
  birth: string | null; // 生年月日
  nationality: string; // 国籍
  target_worker_ids: string[]; // 指導対象者（当社で支援している外国人）
  note: string; // いつ・誰から聞いたか
  created_at: string;
  updated_at: string;
}

export type Ssw2ExternalInstructorInput = Pick<
  Ssw2ExternalInstructor,
  "organization_id" | "name" | "birth" | "nationality" | "target_worker_ids" | "note"
>;

// 指導する２号の方の区分（エクセルの「区分」「その方の区分」）。
// 特定技能２号の人は支援の対象外なので「当社で支援」とは書かない。
//   applicant … まだ１号で、２号の申請準備をしている人
//   holder    … すでに特定技能２号で、アプリに登録のある人
//   external  … アプリに登録の無い２号の方（所属機関から聞き取り）
export const SSW2_INSTRUCTOR_KIND = {
  applicant: "２号の申請準備中",
  holder: "特定技能２号（アプリに登録あり）",
  external: "特定技能２号（アプリに登録なし・所属機関から聞き取り）",
} as const;

// 画面やエクセルに出す「○○さん（支援対象外）」
export function externalInstructorLabel(name: string): string {
  return `${name.trim() || "（氏名未入力）"}（支援対象外）`;
}

// 指導対象者 → その人を指導している支援対象外の２号の方
export function externalTakenMap(
  list: Ssw2ExternalInstructor[],
): Map<string, Ssw2ExternalInstructor> {
  const m = new Map<string, Ssw2ExternalInstructor>();
  for (const e of list) for (const id of e.target_worker_ids ?? []) if (!m.has(id)) m.set(id, e);
  return m;
}

// 入力のチェック。足りないものを返す（空なら保存できる）
export function externalInstructorMissing(input: Ssw2ExternalInstructorInput): string[] {
  const missing: string[] = [];
  if (!input.name.trim()) missing.push("２号の方の氏名");
  if ((input.target_worker_ids ?? []).length === 0) missing.push("指導対象者");
  return missing;
}

// ---- 在籍名簿（２号の指導担当つき） ----

export interface Ssw2RosterWorker {
  id: string;
  name: string;
  kana: string;
  employee_code: string;
  nationality: string;
  gender: string;
  birth: string;
  residence_status: string;
  residence_card_no: string;
  employment_start: string; // この機関での雇用開始日
  residence_expiry_date: string;
  assigned_office: string;
  special_extension?: boolean; // 特例延長者
}

// 在籍者ごとの２号の指導の状況
export type Ssw2MemberState =
  | { kind: "holder" } // すでに特定技能２号（指導する側）
  | { kind: "applicant"; elsewhere: boolean } // ２号の申請準備中
  | { kind: "instructee"; by: string; byKind: "applicant" | "holder" } // アプリに登録のある２号の方（申請準備中の人を含む）の指導対象者
  | { kind: "external"; by: string; birth: string; nationality: string } // 支援対象外の２号の方の指導対象者
  | { kind: "blocked"; reason: string } // 対象者にできない（特例延長者など）
  | { kind: "free" }; // 空き

export function ssw2StateLabel(s: Ssw2MemberState): string {
  switch (s.kind) {
    case "holder":
      return "特定技能２号（指導する側）";
    case "applicant":
      return s.elsewhere ? "２号の申請準備中（転職先で申請）" : "２号の申請準備中";
    case "instructee":
    case "external":
      return "指導対象者";
    case "blocked":
      return `${s.reason}のため対象者にできません`;
    default:
      return "空き（対象者にできます）";
  }
}

export const SSW2_ROSTER_HEADERS = [
  "No.",
  "氏名",
  "フリガナ",
  "社員コード",
  "国籍",
  "性別",
  "生年月日",
  "在留資格",
  "在留カード番号",
  "雇用開始",
  "在留期限日",
  "特例延長",
  "配属先",
  "２号の指導の状況",
  "指導する２号の方",
  "その方の区分",
  "その方の生年月日・国籍",
  "備考",
] as const;

const SSW2_ROSTER_WIDTHS = [5, 26, 22, 10, 12, 6, 12, 22, 16, 12, 12, 12, 12, 26, 26, 30, 24, 60];

// 在籍名簿と同じく、雇用開始日の古い順（未登録は最後、同じ日は氏名順）
export function sortSsw2RosterRows<T extends { worker: Ssw2RosterWorker }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const av = a.worker.employment_start;
    const bv = b.worker.employment_start;
    const byName = a.worker.name.localeCompare(b.worker.name, "ja");
    if (!av && !bv) return byName;
    if (!av) return 1;
    if (!bv) return -1;
    return av === bv ? byName : av.localeCompare(bv);
  });
}

function rosterCells(w: Ssw2RosterWorker, s: Ssw2MemberState, index: number, note: string): CellValue[] {
  const by = s.kind === "instructee" || s.kind === "external" ? s.by : "";
  const kindText =
    s.kind === "instructee"
      ? SSW2_INSTRUCTOR_KIND[s.byKind]
      : s.kind === "external"
        ? SSW2_INSTRUCTOR_KIND.external
        : "";
  const extra =
    s.kind === "external" ? [s.birth, s.nationality].filter((x) => x.trim()).join("・") : "";
  return [
    index + 1,
    w.name,
    w.kana,
    w.employee_code,
    w.nationality,
    w.gender,
    w.birth,
    w.residence_status,
    w.residence_card_no,
    w.employment_start,
    w.residence_expiry_date,
    w.special_extension ? "特例延長者" : "",
    w.assigned_office,
    ssw2StateLabel(s),
    by,
    kindText,
    extra,
    note,
  ];
}

// ２号の方ごとの指導対象者（２枚目のシート）
export interface Ssw2InstructorGroup {
  name: string;
  employee_code: string; // 社員コード（アプリに登録のある人）
  kind: string; // SSW2_INSTRUCTOR_KIND のどれか
  birth: string;
  nationality: string;
  targets: { name: string; employee_code: string }[]; // 指導対象者
  note: string;
}

export function ssw2RosterSheets(input: {
  orgName: string;
  baseDate: string;
  rows: { worker: Ssw2RosterWorker; state: Ssw2MemberState; note?: string }[];
  groups: Ssw2InstructorGroup[];
}): SheetSpec[] {
  const sorted = sortSsw2RosterRows(input.rows);
  const roster: SheetSpec = {
    name: "在籍名簿（２号の指導体制つき）",
    headerRows: 1,
    columnWidths: SSW2_ROSTER_WIDTHS,
    rows: [
      [`在籍名簿（${input.orgName}）２号の指導体制つき`],
      ["基準日", input.baseDate, "掲載人数", `${sorted.length}名`],
      [],
      [...SSW2_ROSTER_HEADERS],
      ...sorted.map((r, i) => rosterCells(r.worker, r.state, i, r.note ?? "")),
    ],
  };
  const groupRows: CellValue[][] = [];
  input.groups.forEach((g, i) => {
    const targets = g.targets.length > 0 ? g.targets : [{ name: "（まだ登録されていません）", employee_code: "" }];
    targets.forEach((t, j) => {
      groupRows.push(
        j === 0
          ? [i + 1, g.name, g.employee_code, g.kind, g.birth, g.nationality, j + 1, t.name, t.employee_code, g.note]
          : ["", "", "", "", "", "", j + 1, t.name, t.employee_code, ""],
      );
    });
  });
  const groups: SheetSpec = {
    name: "２号の方ごとの指導対象者",
    headerRows: 1,
    columnWidths: [5, 26, 10, 30, 12, 12, 5, 34, 10, 36],
    rows: [
      [`２号の方ごとの指導対象者（${input.orgName}）`],
      ["基準日", input.baseDate],
      [],
      ["No.", "２号の方", "社員コード", "区分", "生年月日", "国籍", "", "指導対象者", "社員コード", "メモ"],
      ...groupRows,
    ],
  };
  return [roster, groups];
}

export function ssw2RosterFileName(orgName: string, baseDate: string): string {
  const [y, m] = baseDate.split("-");
  return `在籍名簿_２号の指導体制_${Number(y)}年${Number(m)}月_${orgName}.xlsx`;
}

// ---- 1-32号がいらなかった２号の方の備考（0251） ----

export const SSW2_PLEDGE_EXEMPT_NOTE =
  "特定技能２号取得の際には必要なかったので、指導対象者は入りませんが更新の際には指導対象者がいります。";

// ---- 退職したときに指導対象から外した内容のお知らせ ----

export interface Ssw2ReleasedLink {
  instructorName: string; // 指導していた２号の方（申請者・支援対象外の方）
  targetName: string; // 外した指導対象者
  reason: "instructor" | "target"; // 退職したのが指導する側か、される側か
}

// 「○○さんが指導していた△△さん・□□さんを、特定技能２号の指導対象から外しました。」
export function ssw2ReleaseMessage(released: Ssw2ReleasedLink[]): string {
  if (released.length === 0) return "";
  const lines: string[] = [];
  const byInstructor = new Map<string, string[]>();
  for (const r of released.filter((x) => x.reason === "instructor")) {
    const list = byInstructor.get(r.instructorName) ?? [];
    list.push(r.targetName);
    byInstructor.set(r.instructorName, list);
  }
  for (const [who, targets] of byInstructor) {
    lines.push(
      `${who}さんが指導していた${targets.map((t) => `${t}さん`).join("・")}を、特定技能２号の指導対象から外しました。`,
    );
  }
  for (const r of released.filter((x) => x.reason === "target")) {
    lines.push(`${r.targetName}さんを、${r.instructorName}さんの特定技能２号の指導対象から外しました。`);
  }
  return lines.join("\n");
}

// 退職で外した記録（0252）
export interface Ssw2Release {
  id: string;
  organization_id: string | null;
  instructor_worker_id: string | null;
  external_instructor_id: string | null;
  instructor_name: string;
  target_worker_id: string | null;
  target_name: string;
  reason: "instructor" | "target";
  left_on: string | null;
  released_at: string;
}

// 「LIM（2026-12-10 退職）」
export function retiredTargetText(name: string, leftOn: string | null): string {
  return `${name || "（氏名未入力）"}（${leftOn ? `${leftOn} 退職` : "退職"}）`;
}

// ---- 特例延長者（特定技能1号で通算5年を超えて更新している人） ----

// 特定技能1号のままで、
//  ・通算（職歴）で5年に達している、または
//  ・在留期限が、通算5年に届く日（満了予定日）より後になっている
// 人を特例延長者とみなす（職歴の登録が無い人は判定しない）
export function isSsw1SpecialExtension(
  residenceStatus: string | null | undefined,
  histories: WorkHistory[],
  residenceExpiry: string | null | undefined,
  today: string,
): boolean {
  const s = (residenceStatus ?? "").replace(/１/g, "1").replace(/２/g, "2");
  if (!s.includes("特定技能1号") || s.includes("特定活動")) return false;
  if (histories.length === 0) return false;
  const c = calcSsw(histories, today);
  if (c.counted.length === 0) return false;
  if (c.remainDays === 0) return true;
  return !!(c.expiry && residenceExpiry && residenceExpiry > c.expiry);
}

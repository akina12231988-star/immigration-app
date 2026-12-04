// 在籍名簿（請求書作成で書き出したエクセル）の「配属先」「居住について」「社員コード」を外国人詳細へ反映する。
//
// 名簿のシートから見出しの行（氏名・配属先・居住について）を探し、1人ずつ取り出す。
// 外国人は在留カード番号で照合し、番号が無い・合わないときは氏名（空白を除いて同じ）で照合する
// （同じ氏名が2人以上いるときは照合しない）。今の値と違うものだけを反映の対象にする。

import type { ReadSheet } from "@/lib/xlsx-read";

export interface RosterEntry {
  sheet: string; // シート名（所属機関）
  name: string;
  cardNo: string;
  office: string; // 配属先
  residence: string; // 居住について
  employeeCode: string; // 社員コード（所属機関がつけている番号）
}

export interface RosterWorker {
  id: string;
  name: string;
  residence_card_no: string | null;
  assigned_office: string | null;
  residence_note: string | null;
  employee_code?: string | null;
}

export type RosterMatch =
  | { entry: RosterEntry; worker: RosterWorker; by: "card" | "name"; officeChanged: boolean; residenceChanged: boolean; codeChanged: boolean }
  | { entry: RosterEntry; worker: null; reason: string };

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase();

// 見出しは、全角・半角や空白・改行（セル内の改行）の違いを無視して比べる
const normHeader = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/\s+/g, "");

// 見出しの書き方の揺れ（手で作った名簿・所属機関の名簿をそのまま使うとき）
const HEADER_ALIASES: Record<string, string[]> = {
  氏名: ["氏名", "名前", "氏名(ローマ字)", "氏名(英字)"],
  在留カード番号: ["在留カード番号", "在留カードNo.", "在留カードNo"],
  配属先: ["配属先", "配属先営業所", "営業所"],
  居住について: ["居住について", "居住先", "居住"],
  社員コード: ["社員コード", "社員番号", "社員No.", "社員No", "社員ID", "社員CD", "従業員コード", "従業員番号", "従業員No."],
};

function headerIndex(hdr: string[], key: string): number {
  const names = (HEADER_ALIASES[key] ?? [key]).map((n) => normHeader(n).toUpperCase());
  return hdr.findIndex((h) => names.includes(normHeader(h).toUpperCase()));
}

// シートから名簿の行を取り出す（見出しの行が無いシートは飛ばす）
export function parseRosterSheets(sheets: ReadSheet[]): RosterEntry[] {
  return parseRoster(sheets).entries;
}

// 名簿の行と、社員コードの列があったかを返す（列が無いときに画面で知らせる）
export function parseRoster(sheets: ReadSheet[]): { entries: RosterEntry[]; hasCodeColumn: boolean } {
  const out: RosterEntry[] = [];
  let hasCodeColumn = false;
  for (const sh of sheets) {
    const hi = sh.rows.findIndex(
      (r) =>
        headerIndex(r, "氏名") >= 0 &&
        (headerIndex(r, "配属先") >= 0 || headerIndex(r, "居住について") >= 0 || headerIndex(r, "社員コード") >= 0),
    );
    if (hi < 0) continue;
    const hdr = sh.rows[hi];
    const [iName, iCard, iOffice, iRes, iCode] = [
      headerIndex(hdr, "氏名"),
      headerIndex(hdr, "在留カード番号"),
      headerIndex(hdr, "配属先"),
      headerIndex(hdr, "居住について"),
      headerIndex(hdr, "社員コード"),
    ];
    if (iCode >= 0) hasCodeColumn = true;
    for (const r of sh.rows.slice(hi + 1)) {
      const name = (r[iName] ?? "").trim();
      if (!name) continue;
      out.push({
        sheet: sh.name,
        name,
        cardNo: iCard >= 0 ? (r[iCard] ?? "").trim() : "",
        office: iOffice >= 0 ? (r[iOffice] ?? "").trim() : "",
        residence: iRes >= 0 ? (r[iRes] ?? "").trim() : "",
        // 社員コードは全角の数字・英字も半角にそろえる
        employeeCode: iCode >= 0 ? (r[iCode] ?? "").normalize("NFKC").trim() : "",
      });
    }
  }
  return { entries: out, hasCodeColumn };
}

// 名簿の1人ずつを外国人に照合し、変わる項目を出す。名簿で空の欄は変えない（今の値を消さない）
export function matchRoster(entries: RosterEntry[], workers: RosterWorker[]): RosterMatch[] {
  const byCard = new Map<string, RosterWorker>();
  const byName = new Map<string, RosterWorker[]>();
  for (const w of workers) {
    const c = norm(w.residence_card_no);
    if (c) byCard.set(c, w);
    const n = norm(w.name);
    byName.set(n, [...(byName.get(n) ?? []), w]);
  }
  return entries.map((entry) => {
    let worker = entry.cardNo ? byCard.get(norm(entry.cardNo)) : undefined;
    let by: "card" | "name" = "card";
    if (!worker) {
      const cands = byName.get(norm(entry.name)) ?? [];
      if (cands.length === 1) {
        worker = cands[0];
        by = "name";
      } else {
        return {
          entry,
          worker: null,
          reason: cands.length > 1 ? "同じ氏名の外国人が複数いるため照合できません" : "外国人が見つかりません",
        };
      }
    }
    const officeChanged = Boolean(entry.office) && entry.office !== (worker.assigned_office ?? "").trim();
    const residenceChanged = Boolean(entry.residence) && entry.residence !== (worker.residence_note ?? "").trim();
    const codeChanged = Boolean(entry.employeeCode) && entry.employeeCode !== (worker.employee_code ?? "").trim();
    return { entry, worker, by, officeChanged, residenceChanged, codeChanged };
  });
}

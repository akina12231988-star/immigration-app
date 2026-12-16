// 推薦状の発行に必要な書類の一覧（ベトナム大使館の案内「特定技能外国人表の交付申請」から。2026-12-13）。
// 申請準備の詳細の「推薦状」の行から別のページ（/workers/[id]/application-prep/suisen）を開き、
// 書類ごとに添付したか・用意したかを確かめる。
//
// 保存先は入社書類データ（onboarding_documents）。マイグレーションは要らない。
//   ・書類ごとのファイル … doc_key = prep_suisen_<id>（2枚目以降は prep_suisen_<id>_p2 …。prep_ で始めて入社書類の一覧には出さない）
//   ・「用意した」「不要」 … 1枚目の行（prep_suisen_<id>）の note に入れる（ファイルが無いときは status を「対象外」にして、
//                          後送・未入手のアラートに出さない）
// ほかの所に添付してある書類（パスポート・合格証など）は、その添付も「添付済み」に数える。

import { isPrepPageKeyOf, prepPageKey } from "@/lib/application-prep";

export type SuisenCase = "技能実習" | "留学";
export const SUISEN_CASES: SuisenCase[] = ["技能実習", "留学"];

export type SuisenManual = "" | "用意した" | "不要";

export interface SuisenDocDef {
  id: string; // 保存キーに使う（英小文字・数字）
  no: string; // 案内の番号（（1）など）
  label: string;
  detail?: string; // 補足（案内の文のまま）
  attachNo?: string; // 大使館の添付様式（添付1・添付2）
  optional?: string; // 場合によっては要らない書類（その条件）
  paper?: boolean; // ファイルではなく物で用意するもの（返信用封筒）
  copyText?: { label: string; text: string }; // 書類の下に出して、コピーできる文（返信用封筒の宛名）
  // ほかの所に添付してあれば添付済みに数えるもの
  //   docPrefixes … 入社書類データの doc_key の始まり（cert_senmongai など）
  //   passport    … 出入国の記録のパスポート（worker_passport_files）
  auto?: { docPrefixes: string[]; passport?: boolean; label: string };
}

// 返信用封筒に書く宛名（登録支援機関の担当者あて）
export const SUISEN_RETURN_ADDRESS = [
  "住所：〒861-8045 熊本県熊本市東区小山2-13-20 日産共同住宅201",
  "登録支援機関VUONG VAN THANH",
  "tel:050-8890-4000",
].join("\n");

const APP: SuisenDocDef = {
  id: "app",
  no: "（1）",
  label: "特定技能外国人表交付申請書",
  attachNo: "添付1",
  detail:
    "下のひな形から「内容を確認して作る・添付」で作ると、ここに添付されます（ファイルを直接添付しても構いません）。ひな形には（3）MOC に基づく特定技能外国人表も入っているので、ここに添付すると（3）も添付済みになります。",
};
const PASSPORT: SuisenDocDef = {
  id: "passport",
  no: "（2）",
  label: "旅券写し（身分事項ページ）",
  auto: { docPrefixes: ["cert_passport"], passport: true, label: "出入国の記録・入社書類のパスポート" },
};
const MOC: SuisenDocDef = {
  id: "moc",
  no: "（3）",
  label: "MOC に基づく特定技能外国人表",
  attachNo: "添付2",
  detail: "（1）のひな形に一緒に入っています。（1）で作って添付すると、ここも添付済みになります（別に用意したときは、ここに添付してください）。",
  // （1）交付申請書のひな形が、申請書と MOC の表の両方のページを持っている
  auto: { docPrefixes: ["prep_suisen_app"], label: "（1）特定技能外国人表交付申請書" },
};
const EXAM: SuisenDocDef = {
  id: "exam",
  no: "（5）",
  label: "特定技能外国人に向けた技能試験、日本語試験（あれば）の合格証明書の写し又は合格を証明する書類",
  auto: { docPrefixes: ["cert_senmongai", "cert_nihongo"], label: "基本情報の合格証（技能試験・日本語試験）" },
};
const JUMINHYO: SuisenDocDef = {
  id: "juminhyo",
  no: "（6）",
  label: "住民票写し（最近3ヶ月以内発行されたもの）",
  detail: "A4サイズで、鮮明に印刷されたもの。国籍・在留資格・在留期間が記載されていないと書類不備として返送されることがあります。",
};
const ENVELOPE: SuisenDocDef = {
  id: "envelope",
  no: "（7）",
  label: "返信用封筒（宛名・送付先・切手添付又は青/赤レターパック）",
  paper: true,
  copyText: { label: "返信用封筒の宛名", text: SUISEN_RETURN_ADDRESS },
};

export const SUISEN_DOC_LISTS: Record<SuisenCase, SuisenDocDef[]> = {
  技能実習: [
    APP,
    PASSPORT,
    MOC,
    {
      id: "kenshu",
      no: "（4）",
      label: "技能実習2号又は3号修了証明書の写し、又は修了を証明する書類",
      detail:
        "技能実習2号又は3号修了見込証明書、専門級／随時3級の合格証明書の写し／通知書の写し、技能実習生に関する評価調書の写しのいずれか。",
      auto: { docPrefixes: ["cert_senmonkyu", "prep_hyoka_chosho"], label: "専門級の合格証・技能評価調書" },
    },
    { ...EXAM, optional: "職種変更の場合" },
    JUMINHYO,
    ENVELOPE,
  ],
  留学: [
    APP,
    PASSPORT,
    MOC,
    {
      id: "school",
      no: "（4）",
      label: "日本における学校の最低2年間等の課程の卒業証明書又は修了証の写し又は修了を証明する書類",
      detail:
        "修了／卒業前3ヶ月以内に発行された修了見込証明書又は卒業見込証明書の原本のみ受け付けます。特定技能の在留資格が交付される前に、修了証明書／卒業証明書を追加で提出すること。",
    },
    EXAM,
    JUMINHYO,
    ENVELOPE,
  ],
};

// この一覧が使える国籍か（ベトナムだけ。カンボジアの推薦状は送り出し機関・大使館への郵送請求で取るので、この一覧は使わない）
export function suisenDocsAvailable(nationality: string): boolean {
  return nationality.includes("ベトナム");
}

// いまの在留資格から、どちらの書類の一覧か（留学なら留学、それ以外は技能実習）
export function suisenCaseOf(residenceStatus: string): SuisenCase {
  return residenceStatus.includes("留学") ? "留学" : "技能実習";
}

// 書類ごとの保存キー（1枚目）と、page 枚目の保存キー
export const suisenDocKey = (id: string) => `prep_suisen_${id}`;
export const suisenPageKey = (id: string, page: number) => prepPageKey(suisenDocKey(id), page);

// 判定に使う入社書類データの行
export interface SuisenDocRow {
  id: string;
  doc_key: string;
  note: string;
  storage_path: string;
  external_url?: string;
  file_name?: string;
}

const hasFile = (d: SuisenDocRow) => !!d.storage_path || !!d.external_url;

// この書類のページで添付したファイル（1枚目から順）
export function suisenOwnFiles<T extends SuisenDocRow>(def: SuisenDocDef, docs: T[]): T[] {
  const base = suisenDocKey(def.id);
  return docs
    .filter((d) => hasFile(d) && isPrepPageKeyOf(base, d.doc_key))
    .sort((a, b) => a.doc_key.localeCompare(b.doc_key, "en", { numeric: true }));
}

// ほかの所に添付してある、この書類に使えるファイル
export function suisenAutoFiles<T extends SuisenDocRow>(def: SuisenDocDef, docs: T[]): T[] {
  const prefixes = def.auto?.docPrefixes ?? [];
  if (prefixes.length === 0) return [];
  return docs.filter((d) => hasFile(d) && prefixes.some((p) => d.doc_key === p || d.doc_key.startsWith(`${p}_`)));
}

// 「用意した」「不要」（1枚目の行の note）
export function suisenManualOf(def: SuisenDocDef, docs: SuisenDocRow[]): SuisenManual {
  const note = docs.find((d) => d.doc_key === suisenDocKey(def.id))?.note ?? "";
  return note === "用意した" || note === "不要" ? note : "";
}

export type SuisenItemState = "添付済み" | "用意した" | "不要" | "まだ";

export function suisenItemState(
  def: SuisenDocDef,
  docs: SuisenDocRow[],
  passportFileCount = 0,
): SuisenItemState {
  if (suisenOwnFiles(def, docs).length > 0) return "添付済み";
  if (suisenAutoFiles(def, docs).length > 0 || (def.auto?.passport && passportFileCount > 0)) return "添付済み";
  const manual = suisenManualOf(def, docs);
  return manual || "まだ";
}

export interface SuisenProgress {
  done: number; // 添付済み・用意した・不要の数
  total: number;
  missing: string[]; // まだの書類（番号＋名前）
}

export function suisenProgress(
  list: SuisenDocDef[],
  docs: SuisenDocRow[],
  passportFileCount = 0,
): SuisenProgress {
  const missing = list.filter((d) => suisenItemState(d, docs, passportFileCount) === "まだ").map((d) => `${d.no}${d.label}`);
  return { done: list.length - missing.length, total: list.length, missing };
}

// 推薦状の書類の一覧のページ
export function suisenDocsHref(workerId: string, todoNo = ""): string {
  const base = `/workers/${workerId}/application-prep/suisen`;
  return todoNo ? `${base}?todo=${encodeURIComponent(todoNo)}` : base;
}

// 推薦状の発行に出す書類（ひな形で作る交付申請書）の作成画面から、（1）に添付するときの行のしるし
export const SUISEN_ATTACH_ROW = "suisen";
export const SUISEN_ATTACH_LABEL = "推薦状の書類：特定技能外国人表交付申請書（MOC に基づく特定技能外国人表も入る）";

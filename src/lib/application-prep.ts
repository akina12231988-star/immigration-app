// 申請準備の書類チェックリスト。申請種別（在留資格変更 / 更新）と、国保・国民年金の
// 加入有無に応じて必要書類が変わる。各書類が「登録済み／不足」かを判定して、
// 現状どれが足りていないかを把握できるようにする。
//
// 書類ファイルの保存先は既存の仕組みを再利用する:
//  - 在留カード … 在留カード・指定書（worker_documents）
//  - パスポート … 出入国の記録のパスポートの記録（worker_passport_files）
//  - 合格証 … 基本情報の各合格名の下（onboarding_documents の cert_*）
//  - 顔写真 … workers.photo_path
//  - 源泉徴収票 … 源泉徴収票セクション（onboarding_documents の gensen_r{令和年}）
//  - 健康診断書 … 健康診断セクション（onboarding_documents の kenshin ＋ 受診日）
//  - 課税証明書 / 納税証明書 … このチェックリスト専用・対象年度ごとに蓄積（prep_*_r{令和年}）
//  - 保険証 / 年金記録 … このチェックリスト専用・最新のみ（prep_*）

import { gensenDocKey } from "@/lib/onboarding";
import { isCertDocKeyOf } from "@/lib/cert-exam";
import { normalizeTodoKey } from "@/lib/todo";

// 申請準備の詳細（書類チェックリスト）のページ。TODO一覧・申請一覧・外国人詳細から開く
export function prepDetailHref(workerId: string): string {
  return `/workers/${workerId}/application-prep`;
}

// 特定技能2号の申請（準備の内容・只今の状況の保存値）。
// この内容のときだけ出す／出さない選択肢の判定に使う
export const SSW2_APP_CONTENT = "特定技能2号申請準備中";

// 特定技能2号の在留期間の更新（本人申請）。2号は特定技能総合保険に加入しないので、見積に保険の行を入れない
export const SSW2_RENEWAL_APP_CONTENT = "特定技能2号更新の準備中";

// 在留期間の更新許可（特定活動）。短い期間の延長なので、税に関する書類は要らない
export const TOKUTEI_KATSUDO_RENEWAL_CONTENT = "特定活動ビザ更新の申請準備";

// 国民年金の加入にかかわらず年金記録を必ず求める準備の内容（特定技能の更新・変更・2号への変更・2号の更新）。
// 値は準備の内容（只今の状況）の保存値（worker-situation.ts の prepSituation）
export const NENKIN_ALWAYS_APP_CONTENTS = [
  "特定技能更新の準備中",
  "特定技能申請準備中",
  SSW2_APP_CONTENT,
  SSW2_RENEWAL_APP_CONTENT,
] as const;
export function isNenkinAlwaysRequired(appContent: string): boolean {
  return (NENKIN_ALWAYS_APP_CONTENTS as readonly string[]).includes(appContent);
}

export type PrepAppType = "変更" | "更新" | "認定" | "特定活動";
export const PREP_APP_TYPES: PrepAppType[] = ["変更", "更新", "認定", "特定活動"];

// 申請種別の表示名
export const PREP_APP_TYPE_LABELS: Record<PrepAppType, string> = {
  変更: "在留資格変更申請",
  更新: "在留資格更新申請",
  認定: "在留資格認定申請",
  特定活動: "特定活動へ資格変更申請",
};

export interface PrepChecklistMeta {
  app_type: "" | PrepAppType;
  // 選んだ申請の内容（準備の内容・只今の状況と同じ7つ。0121）。
  // app_type はこれを元に決まる（必要書類のチェックリストは従来どおり app_type で決まる）
  app_content: string;
  // いまの健康保険・年金（申請時点）。true = 国民健康保険・国民年金、false = 社会保険・厚生年金、null = 未選択（0246）
  has_kokuho: boolean | null;
  has_nenkin: boolean | null;
  target_reiwa: number | null;
  kenshin_items_ok: boolean;
  tantou: string; // 担当者（'' = 未定。申請一覧からもあとで設定できる）
  cert_pattern: "" | PrepCertPattern; // 合格証の組み合わせ（'' = 未選択・合格証3種を表示）
}

// 合格証の組み合わせ。申請内容で必要な合格証が変わる
export type PrepCertPattern =
  | "専門級"
  | "別分野・専門級"
  | "専門外・日本語"
  | "専門外・技能評価調書"
  | "技能評価調書"
  | "特定技能2号"; // 特定技能2号の申請。ほかの合格証は要らず、2号の合格証だけ（0122）
export const PREP_CERT_PATTERNS: { value: PrepCertPattern; label: string }[] = [
  { value: "専門級", label: "専門級の合格証あり（同じ分野で就職）→ 専門級のみ" },
  { value: "別分野・専門級", label: "専門級以外の分野で就職（専門級あり）→ 専門外＋専門級" },
  { value: "専門外・日本語", label: "専門級の合格証なし → 専門外＋日本語の合格証" },
  {
    value: "専門外・技能評価調書",
    label: "専門級以外の分野で就職（技能評価調書あり）→ 専門外＋技能評価調書",
  },
  { value: "技能評価調書", label: "専門級なし・技能実習2号を良好修了 → 技能評価調書" },
  {
    value: "特定技能2号",
    label: "特定技能２号の合格証のみ（特定技能２号の申請）",
  },
];

export const EMPTY_PREP_META: PrepChecklistMeta = {
  app_type: "",
  app_content: "",
  has_kokuho: null,
  has_nenkin: null,
  target_reiwa: null,
  kenshin_items_ok: false,
  tantou: "",
  cert_pattern: "",
};

// 本人から署名をもらったかどうかのステータス（NotionのTODOで使っていた選択肢）
export const PREP_SIGN_STATUSES = [
  "未着手",
  "本人にコンビニで印刷して署名してもらうように依頼中",
  "タァンに本人に署名してもらうように依頼中",
  "🙌本人に署名もらいました！",
  "😖本人が署名送ってこなかったので急遽マネして記載した",
] as const;

// 申請準備・申請一覧で選ぶ担当者の名簿
export const PREP_TANTOU_OPTIONS = [
  "市原　彩奈",
  "田上　夏季",
  "大元　麗奈",
  "秋吉　伽恋",
  "野口　明菜",
] as const;

// 課税証明書・納税証明書を「発行依頼中」にしたときの、発行依頼先の名簿。
// 社内の担当者（PREP_TANTOU_OPTIONS）とは別で、社外の依頼先も入る。
export const PREP_ISSUE_REQUEST_OPTIONS = [
  "VUONG VAN THANH",
  "NGAさん",
  "野口　明菜",
  "秋吉　伽恋",
] as const;

// 書類の判定元
type Source =
  | { kind: "doc"; docKey: string } // onboarding_documents の固定キー（cert_* / prep_*）
  | { kind: "docYear"; baseKey: string } // 対象年度ごとに蓄積（{baseKey}_r{target_reiwa}）
  | { kind: "gensenYear" } // gensen_r{target_reiwa}
  | { kind: "photo" } // workers.photo_path
  | { kind: "health" } // 健康診断（kenshin ＋ 受診日1年以内 ＋ 項目確認）
  | { kind: "residenceCardDoc" } // 在留カード・指定書（worker_documents の在留カード）
  | { kind: "passportFile" }; // 出入国の記録のパスポートの記録（worker_passport_files）

// 年度付き書類の保存キー（例: prep_kazei_r7）。年度ごとに別ファイルとして蓄積される
export function prepYearDocKey(baseKey: string, reiwa: number): string {
  return `${baseKey}_r${reiwa}`;
}

export interface PrepDocDef {
  id: string;
  label: string; // 年度が付くものは yearKind で「令和○年分/年度」を付与
  yearKind?: "年分" | "年度";
  appliesTo: PrepAppType[]; // 必要になる申請種別
  requiredIf?: "kokuho" | "nenkin"; // 条件付き（加入時のみ必要）
  certPatterns?: PrepCertPattern[]; // 合格証の組み合わせで必要になる書類（未選択時は調書以外を表示）
  nationalities?: string[]; // この国籍のときだけ必要（省略 = 国籍を問わない）
  // この申請の内容（準備の内容と同じ7つ。app_content）のときは必要ない書類。
  // 例: 特定活動ビザの更新は短い期間の延長なので、税の証明書は求められない
  excludeAppContents?: string[];
  viaMail?: boolean; // 郵送請求（課税・納税証明書）で取得するもの
  // 年つき書類の対象年（令和）の決め方:
  // target=対象年度そのまま / target-1=対象年度の前年（源泉徴収票） / current=現時点の最新年度（国保税）
  yearMode?: "target" | "target-1" | "current";
  note?: string;
  source: Source;
  manageInline: boolean; // true: この画面でファイルを保存/差し替え/削除する（prep_*）
  managedIn?: string; // false のとき、どのセクションで管理するかの案内
}

// prep_* の書類キー（このチェックリスト専用の保存先）
export const PREP_DOC_KEYS = [
  "prep_kazei",
  "prep_nozei_shiken",
  "prep_nozei_kokuho",
  "prep_hokensho",
  "prep_nenkin",
  "prep_suisenjo",
  "prep_hyoka_chosho",
] as const;

export function isPrepDocKey(key: string): boolean {
  return /^prep_[a-z0-9_]+$/.test(key);
}

export const PREP_DOC_DEFS: PrepDocDef[] = [
  {
    id: "zairyu",
    label: "在留カード（両面・現住所がわかるもの）",
    // 在留資格認定は海外から呼ぶ申請のため在留カードは無い
    appliesTo: ["変更", "更新", "特定活動"],
    source: { kind: "residenceCardDoc" },
    manageInline: false,
    managedIn: "在留カード・指定書",
  },
  {
    id: "photo",
    label: "顔写真",
    appliesTo: ["変更", "更新", "認定", "特定活動"],
    source: { kind: "photo" },
    manageInline: false,
    managedIn: "写真",
  },
  {
    id: "passport",
    label: "パスポート",
    appliesTo: ["変更", "更新", "認定", "特定活動"],
    source: { kind: "passportFile" },
    manageInline: false,
    managedIn: "出入国の記録（パスポートの記録）",
  },
  {
    id: "gensen",
    excludeAppContents: [TOKUTEI_KATSUDO_RENEWAL_CONTENT],
    label: "源泉徴収票",
    yearKind: "年分",
    yearMode: "target-1", // 課税○年度に対して源泉徴収票は前年分（例: 令和7年度課税→令和6年分源泉）
    // 在留資格認定・特定活動は日本での課税実績が無いため源泉徴収票・課税/納税証明書は不要
    appliesTo: ["変更", "更新"],
    source: { kind: "gensenYear" },
    manageInline: false,
    managedIn: "源泉徴収票",
  },
  {
    id: "kazei",
    excludeAppContents: [TOKUTEI_KATSUDO_RENEWAL_CONTENT],
    label: "課税証明書",
    yearKind: "年度",
    appliesTo: ["変更", "更新"],
    viaMail: true,
    note: "その年度の1月1日時点の住所も確認が必要",
    source: { kind: "docYear", baseKey: "prep_kazei" },
    manageInline: true,
  },
  {
    id: "nozei_shiken",
    excludeAppContents: [TOKUTEI_KATSUDO_RENEWAL_CONTENT],
    label: "納税証明書（市県民税）",
    yearKind: "年度",
    appliesTo: ["変更", "更新"],
    viaMail: true,
    source: { kind: "docYear", baseKey: "prep_nozei_shiken" },
    manageInline: true,
  },
  {
    id: "nozei_kokuho",
    excludeAppContents: [TOKUTEI_KATSUDO_RENEWAL_CONTENT],
    label: "納税証明書（国保税）",
    yearKind: "年度",
    yearMode: "current", // 国保税は現時点の最新年度を発行
    appliesTo: ["変更", "更新", "認定"],
    requiredIf: "kokuho",
    viaMail: true,
    note: "現時点の最新年度のものを発行",
    source: { kind: "doc", docKey: "prep_nozei_kokuho" },
    manageInline: true,
  },
  {
    id: "hokensho",
    // 2024年12月以降は保険証が新規発行されないため、資格確認証・資格情報のお知らせも同じ枠で扱う
    label: "保険証・資格確認証の画像（有効期限内）",
    appliesTo: ["変更", "更新", "認定"],
    requiredIf: "kokuho",
    note: "マイナ保険証の人は「資格情報のお知らせ」でも可",
    source: { kind: "doc", docKey: "prep_hokensho" },
    manageInline: true,
  },
  {
    id: "nenkin",
    label: "年金記録",
    appliesTo: ["変更", "更新", "認定"],
    requiredIf: "nenkin",
    source: { kind: "doc", docKey: "prep_nenkin" },
    manageInline: true,
  },
  {
    id: "kenshin",
    label: "健康診断書（過去1年以内に受診したもの）",
    appliesTo: ["変更", "認定"],
    note: "1〜3号とは別に病院発行のものも可。受診項目が足りているかの確認が必要",
    source: { kind: "health" },
    manageInline: false,
    managedIn: "健康診断",
  },
  {
    id: "suisenjo",
    label: "推薦状",
    appliesTo: ["変更", "認定"],
    // 推薦状が要るのは、カンボジア国籍（いまの在留資格を問わない）と、
    // いまの在留資格が技能実習のベトナム国籍（suisenjoRequired で判定）
    nationalities: ["カンボジア", "ベトナム"],
    note: "送り出し機関、または大使館への郵送請求で取得する（カンボジア国籍のみ必要）",
    source: { kind: "doc", docKey: "prep_suisenjo" },
    manageInline: true,
  },
  {
    id: "cert_senmonkyu",
    label: "専門級の合格証",
    appliesTo: ["変更", "認定", "特定活動"],
    certPatterns: ["専門級", "別分野・専門級"],
    source: { kind: "doc", docKey: "cert_senmonkyu" },
    manageInline: false,
    managedIn: "基本情報（専門級の合格名の下）",
  },
  {
    id: "cert_nihongo",
    label: "日本語の合格証",
    appliesTo: ["変更", "認定", "特定活動"],
    certPatterns: ["専門外・日本語"],
    note: "専門級の合格証がない場合は必須",
    source: { kind: "doc", docKey: "cert_nihongo" },
    manageInline: false,
    managedIn: "基本情報（その他の資格・合格名の下）",
  },
  {
    id: "cert_senmongai",
    label: "専門外の合格証",
    appliesTo: ["変更", "認定", "特定活動"],
    certPatterns: ["別分野・専門級", "専門外・日本語", "専門外・技能評価調書"],
    note: "専門級以外の分野で就職する場合に必要",
    source: { kind: "doc", docKey: "cert_senmongai" },
    manageInline: false,
    managedIn: "基本情報（その他の資格・合格名の下）",
  },
  {
    id: "cert_ssw2",
    label: "特定技能２号の合格証",
    appliesTo: ["変更"],
    certPatterns: ["特定技能2号"],
    note: "特定技能２号の申請で必要。合格試験名も外国人詳細に入れる",
    source: { kind: "doc", docKey: "cert_ssw2" },
    manageInline: false,
    managedIn: "基本情報（特定技能2号の合格試験名の下）",
  },
  {
    id: "hyoka_chosho",
    label: "技能評価調書",
    appliesTo: ["変更", "認定", "特定活動"],
    certPatterns: ["技能評価調書", "専門外・技能評価調書"],
    note: "専門級の合格証はないが、技能実習2号まで良好修了した場合に必要",
    source: { kind: "doc", docKey: "prep_hyoka_chosho" },
    manageInline: true,
  },
];

// 年つき書類の対象年（令和）を決める。yearMode に応じて対象年度そのまま/前年/最新年度。
export function prepDocYear(
  def: PrepDocDef,
  targetReiwa: number | null,
  currentReiwa: number,
): number | null {
  if (!def.yearKind) return null;
  switch (def.yearMode ?? "target") {
    case "target":
      return targetReiwa;
    case "target-1":
      return targetReiwa != null ? targetReiwa - 1 : null;
    case "current":
      return currentReiwa;
  }
}

// 令和年つきの表示名（対象年が決まらないときは「令和?」）
export function prepDocLabel(
  def: PrepDocDef,
  targetReiwa: number | null,
  currentReiwa: number,
): string {
  if (!def.yearKind) return def.label;
  const year = prepDocYear(def, targetReiwa, currentReiwa);
  const y = year != null ? `令和${year}` : "令和?";
  return `${y}${def.yearKind} ${def.label}`;
}

// 実際に使う合格証の組み合わせ。特定技能２号の申請は、保存されている値にかかわらず
// 「特定技能２号の合格証のみ」（申請種別だけ２号に変わり、組み合わせが空のまま残っていることがある）
export function effectiveCertPattern(meta: PrepChecklistMeta): "" | PrepCertPattern {
  if (meta.app_content === SSW2_APP_CONTENT) return "特定技能2号";
  return meta.cert_pattern;
}

// 推薦状が要るか（国籍と、いまの在留資格から）。
//  ・カンボジア国籍 … いまの在留資格を問わず必要
//  ・ベトナム国籍   … いまの在留資格が技能実習のときだけ必要（在留資格が未登録のときは出す）
//  ・国籍が未登録   … 出す（選んでもらう）
export function suisenjoRequired(nationality: string, residenceStatus = ""): boolean {
  const n = nationality.trim();
  if (!n) return true;
  if (n.includes("カンボジア")) return true;
  if (n.includes("ベトナム")) {
    const s = residenceStatus.trim();
    return !s || s.includes("技能実習");
  }
  return false;
}

// その申請種別・条件で必要な書類か
// residenceStatus はいまの在留資格（推薦状の判定に使う）
export function isRequired(
  def: PrepDocDef,
  meta: PrepChecklistMeta,
  nationality = "",
  residenceStatus = "",
): boolean {
  if (!meta.app_type) return false;
  if (!def.appliesTo.includes(meta.app_type)) return false;
  if (def.id === "suisenjo") {
    if (!suisenjoRequired(nationality, residenceStatus)) return false;
  } else if (def.nationalities && nationality && !def.nationalities.includes(nationality)) {
    // 国籍が決まっている書類。国籍が未登録のときは出す
    return false;
  }
  // 申請の内容で外す書類（特定活動ビザの更新のときの税の証明書など）
  if (def.excludeAppContents?.includes(meta.app_content)) return false;
  // 在留資格認定・特定活動は国保・国民年金の加入を問わない（チェック欄も出さない）ため、
  // 加入時のみ必要な書類（国保税の納税証明書・保険証・年金記録）は求めない
  if (def.requiredIf && (meta.app_type === "認定" || meta.app_type === "特定活動")) return false;
  if (def.requiredIf === "kokuho" && !meta.has_kokuho) return false;
  // 年金記録は、特定技能の更新・変更・2号への変更では加入のチェックにかかわらず必ず必要
  if (def.requiredIf === "nenkin" && !meta.has_nenkin && !isNenkinAlwaysRequired(meta.app_content)) return false;
  if (def.certPatterns) {
    const pattern = effectiveCertPattern(meta);
    // 組み合わせ未選択のときは調書以外（合格証3種）を表示して選択を促す
    if (!pattern) return def.id !== "hyoka_chosho";
    return def.certPatterns.includes(pattern);
  }
  return true;
}

export interface PrepDocSources {
  // onboarding_documents のうち storage_path があるキーの集合
  filledDocKeys: Set<string>;
  // 書類ID → 対応する年度（令和年）。課税・納税証明書で対象年度と違う年度の書類で対応するとき
  // （prep_doc_statuses.use_reiwa・0164）。無ければ準備リストの対象年度
  yearOverrides?: Record<string, number | null | undefined>;
  photoPath: string | null;
  // 在留カード・指定書（worker_documents）に在留カードの画像があるか
  hasResidenceCard?: boolean;
  // 出入国の記録のパスポートの記録（worker_passport_files）にファイルがあるか
  hasPassportFile?: boolean;
  // 健康診断書が「揃っている」か（様式・受診項目・就労可の後日結果まで含めた判定。健康診断書の詳細ページで管理）
  healthComplete: boolean;
}

// 年度付きの書類（課税・納税証明書）で実際に使う年度。
// 「使う年度」（use_reiwa）が入っていればそれ、無ければ対象年度
export function docYearFor(
  def: Pick<PrepDocDef, "id" | "source">,
  meta: Pick<PrepChecklistMeta, "target_reiwa">,
  overrides?: Record<string, number | null | undefined>,
): number | null {
  if (def.source.kind !== "docYear") return meta.target_reiwa;
  const o = overrides?.[def.id];
  return o != null ? o : meta.target_reiwa;
}

// 年度付きの書類のキーから令和年を読む（prep_kazei_r6 / prep_kazei_r6_p2 → 6）。違うキーなら null
export function yearOfPrepDocKey(baseKey: string, key: string): number | null {
  const m = new RegExp(`^${baseKey}_r(\\d+)(?:_p\\d+)?$`).exec(key);
  return m ? Number(m[1]) : null;
}

// その書類について、対象年度以外で添付されている年度（新しい順）
export function otherAttachedYears(
  def: Pick<PrepDocDef, "source">,
  docs: { doc_key: string; storage_path: string }[],
  currentYear: number | null,
): number[] {
  if (def.source.kind !== "docYear") return [];
  const base = def.source.baseKey;
  const years = new Set<number>();
  for (const d of docs) {
    if (!d.storage_path) continue;
    const y = yearOfPrepDocKey(base, d.doc_key);
    if (y != null && y !== currentYear) years.add(y);
  }
  return [...years].sort((a, b) => b - a);
}

// その書類が揃っているか（登録済みか）
export function isSatisfied(
  def: PrepDocDef,
  meta: PrepChecklistMeta,
  sources: PrepDocSources,
): boolean {
  switch (def.source.kind) {
    case "doc": {
      const key = def.source.docKey;
      if (sources.filledDocKeys.has(key)) return true;
      // 合格証は受験情報ごとに分けて添付できる（cert_nihongo_xxxxxx）。どれかがあれば添付あり
      if (!key.startsWith("cert_")) return false;
      return [...sources.filledDocKeys].some((k) => isCertDocKeyOf(key, k));
    }
    case "docYear": {
      // 対象年度ごとに蓄積したキー（{baseKey}_r{令和年}）。旧形式（年度なしキー）も揃っている扱いにする。
      // 別の年度で対応すると決めた書類は、その年度のキーで見る
      const year = docYearFor(def, meta, sources.yearOverrides);
      return (
        (year != null && sources.filledDocKeys.has(prepYearDocKey(def.source.baseKey, year))) ||
        sources.filledDocKeys.has(def.source.baseKey)
      );
    }
    case "gensenYear": {
      // 源泉徴収票は課税年度の前年分（target-1）。その年の gensen_r{年} があれば充足。
      const y = meta.target_reiwa != null ? meta.target_reiwa - 1 : null;
      return y != null && sources.filledDocKeys.has(gensenDocKey(y));
    }
    case "photo":
      return !!sources.photoPath;
    case "residenceCardDoc":
      // 旧「外国人書類」の cert_zairyu からの移行前でも揃っている扱いにする（0101で移行）
      return !!sources.hasResidenceCard || sources.filledDocKeys.has("cert_zairyu");
    case "passportFile":
      return !!sources.hasPassportFile || sources.filledDocKeys.has("cert_passport");
    case "health":
      // 健康診断書はファイルが添付されていれば「添付あり」。
      // 受診日や受診項目などの細かい確認は準備状況ステータス（受診済み・完了 など）で人が管理し、
      // 完了判定は他の書類と同じ「添付あり＋ステータス完了」で行う
      return sources.filledDocKeys.has("kenshin");
  }
}

export interface PrepDocStatus {
  def: PrepDocDef;
  required: boolean;
  satisfied: boolean; // 完了か（添付＋準備状況が完了。ステータスの無い書類は添付のみ）
  fileSatisfied: boolean; // 添付（登録）があるか
}

// 書類の完了判定: 準備状況が完了の選択肢になっていること。
// 紙で受け取っている・発行できなかった等、アプリに添付が無くても完了にできる
// （添付が無いものは画面で「完了（添付なし）」と分かるように出す）。
// ステータス選択肢の無い書類（合格証など）は添付のみで完了。
export function isDocComplete(docId: string, fileSatisfied: boolean, status: string): boolean {
  const options = PREP_DOC_STATUS_OPTIONS[docId];
  if (!options) return fileSatisfied;
  const current = normalizePrepStatus(status);
  // 「対象外」はどの書類でも選べる完了扱い（この人には要らない書類。添付も要らない）
  if (current === PREP_STATUS_NOT_APPLICABLE) return true;
  return !!options.find((o) => o.value === current)?.done;
}

// 必要書類それぞれの状態と、不足件数を返す。
// docStatuses は書類ID→選択中の準備状況（prep_doc_statuses の status）
export function evaluatePrepChecklist(
  meta: PrepChecklistMeta,
  sources: PrepDocSources,
  docStatuses: Record<string, string> = {},
  nationality = "",
  residenceStatus = "",
): { items: PrepDocStatus[]; missing: PrepDocStatus[] } {
  const items = PREP_DOC_DEFS.filter((def) => isRequired(def, meta, nationality, residenceStatus)).map((def) => {
    const fileSatisfied = isSatisfied(def, meta, sources);
    return {
      def,
      required: true,
      satisfied: isDocComplete(def.id, fileSatisfied, docStatuses[def.id] ?? ""),
      fileSatisfied,
    };
  });
  return { items, missing: items.filter((i) => !i.satisfied) };
}

// 必要書類がどれだけ揃ったか（何件中何件・0〜100%）。
// 申請準備のTODO一覧に「書類 80%（8/10件）」の形で出す。
// 申請種別が未選択のときは必要書類が決まらないため total=0（画面では「種別未選択」を出す）
export interface PrepProgress {
  done: number; // 完了した書類の件数
  total: number; // 必要書類の件数
  percent: number; // 0〜100（total=0 のときは 0）
}

export function prepProgressOf(items: PrepDocStatus[]): PrepProgress {
  const total = items.length;
  const done = items.filter((i) => i.satisfied).length;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

// ---- 書類ごとの準備状況（ステータス） ----
// 各書類に「準備中／完了」の選択肢を持たせ、選択肢に応じた付随入力
// （依頼先・金額・受診日・レターパック追跡番号・理由書メモなど）を保存する。
// 保存先は prep_doc_statuses（チェックリスト×書類で1行）。

// ステータスに付随する入力・表示の種類
export type PrepStatusExtra =
  | { kind: "text"; label: string } // 1行テキスト（note に保存）
  | { kind: "tantou"; label: string } // 担当者の選択（名簿から。note に保存）
  | { kind: "issuer"; label: string } // 発行依頼先の選択（発行依頼先の名簿から。note に保存）
  | { kind: "textarea"; label: string } // 理由書などの長文（note に保存）
  | { kind: "amount"; label: string } // 金額（amount に保存）
  | { kind: "amounts"; label: string } // 金額を何件でも（源泉徴収票が複数枚のとき。amount に「+」区切りで保存）
  | { kind: "date"; label: string } // 日付（date_on に保存）
  | { kind: "custody" } // 預かり番号の表示（保管ボックスと連動）
  | { kind: "mailing" } // 郵送請求ツールへの導線
  | { kind: "tracking" } // レターパック追跡番号2件（送付・返信用）
  | { kind: "bank_guide" } // 本人に送る振込先の口座案内（国籍別の画像をコピー）
  | { kind: "exempt_wait" } // 年金免除の結果が出る目安の日と、年金記録の発行し直し
  | { kind: "reminder" }; // 督促への登録・登録済みの督促へのリンク（立替払いの受け取り）

export interface PrepDocStatusOption {
  value: string; // 保存値＝表示ラベル
  done: boolean; // 完了扱いの選択肢か
  noFile?: boolean; // true: 発行できない等、そもそもファイルが出ない選択肢（添付を促さない）
  appTypes?: PrepAppType[]; // この申請種別のときだけ選択肢に出す（省略 = 全種別）
  // 申請の内容（準備の内容と同じ7つ。app_content）で出し分ける。0121・0122
  appContents?: string[]; // この内容のときだけ出す
  hideAppContents?: string[]; // この内容のときは出さない
  extras?: PrepStatusExtra[];
}

// 前回の申請（1年以内）の申請番号を転用して、今回は提出を省く選択肢。
// 以前は「転用番号で対応する」という言い方で保存していたので、読むときに今の言い方にそろえる
export const PREP_STATUS_REUSE_NO = "転用番号で申請する";

// どの書類でも選べる「対象外」（この人には要らない書類。完了扱いで添付も要らない）
export const PREP_STATUS_NOT_APPLICABLE = "対象外";
export const PREP_STATUS_NOT_APPLICABLE_OPTION: PrepDocStatusOption = {
  value: PREP_STATUS_NOT_APPLICABLE,
  done: true,
  noFile: true,
};
const PREP_STATUS_REUSE_NO_OLD = "転用番号で対応する";

// 納税証明書が未納で出せないとき（本人が払うのを待つ。払ったら領収書を送ってもらう）。
// 以前は「未納のため領収書発行待ち」という言い方で保存していたので、読むときに今の言い方にそろえる
export const PREP_STATUS_UNPAID_WAIT = "未納の為、本人の支払い待ち！支払いされたら領収書を送ってもらうように案内済み";
const PREP_STATUS_UNPAID_WAIT_OLD = "未納のため領収書発行待ち";

// 未納分を当社が立て替えて払うとき（納税証明書・年金記録）。
//   指示あり … 立替払いの指示が出て、明菜さんが払うのを待っている
//   支払い済み … 明菜さんが払った。市役所に支払った報告をして、納税証明書が出るのを待つ
// どちらも、本人から立替分を受け取るための振込先の口座案内（国籍別の画像）と、
// 督促（立替払い・本人から受け取る）への登録・リンクを出す
export const PREP_STATUS_ADVANCE_INSTRUCTED = "立替支払指示あり→明菜さんの支払い待ち";
export const PREP_STATUS_ADVANCE_PAID = "立替支払い済み→市役所に支払った報告をして納税証明書発行まち";
const ADVANCE_STATUS_OPTIONS: PrepDocStatusOption[] = [
  {
    value: PREP_STATUS_ADVANCE_INSTRUCTED,
    done: false,
    extras: [
      { kind: "amount", label: "立て替える金額（未納の金額）" },
      { kind: "reminder" },
      { kind: "bank_guide" },
    ],
  },
  {
    value: PREP_STATUS_ADVANCE_PAID,
    done: false,
    extras: [
      { kind: "amount", label: "立て替えた金額" },
      { kind: "date", label: "支払日" },
      { kind: "reminder" },
      { kind: "bank_guide" },
    ],
  },
];
// 立替払いの選択肢か（督促の登録・口座案内を出す状態）
export function isAdvancePrepStatus(status: string): boolean {
  const s = normalizePrepStatus(status);
  return s === PREP_STATUS_ADVANCE_INSTRUCTED || s === PREP_STATUS_ADVANCE_PAID;
}

export function normalizePrepStatus(status: string): string {
  if (status === PREP_STATUS_REUSE_NO_OLD) return PREP_STATUS_REUSE_NO;
  if (status === PREP_STATUS_UNPAID_WAIT_OLD) return PREP_STATUS_UNPAID_WAIT;
  return status;
}

// 書類ID → 準備状況の選択肢。定義がない書類はステータス欄を表示しない
export const PREP_DOC_STATUS_OPTIONS: Record<string, PrepDocStatusOption[]> = {
  zairyu: [
    { value: "写真だけ先に本人に依頼中", done: false },
    // 特定技能2号は本人申請なので原本を預からない（現時点の両面の画像をもらえば完了）
    { value: "預かった", done: true, hideAppContents: [SSW2_APP_CONTENT], extras: [{ kind: "custody" }] },
    {
      value: "両面・現住所がわかる画像を送ってもらった",
      done: true,
      appContents: [SSW2_APP_CONTENT],
    },
    // オンライン申請は原本を預からず、画像を添付して申請する
    { value: "画像を送ってもらった：オンライン申請のため", done: true },
  ],
  passport: [
    { value: "写真だけ先に本人に依頼中", done: false },
    // 特定技能2号は本人申請なので原本を預からない（変更がないことの確認で完了）
    { value: "預かった", done: true, hideAppContents: [SSW2_APP_CONTENT], extras: [{ kind: "custody" }] },
    // 在留資格認定は本人が海外にいるため、パスポートは画像で受け取る
    { value: "画像を送ってもらった", done: true, appTypes: ["認定"] },
    {
      value: "変更がないことを確認した",
      done: true,
      appContents: [SSW2_APP_CONTENT],
    },
    // オンライン申請は原本を預からず、画像を添付して申請する
    { value: "画像を送ってもらった：オンライン申請のため", done: true },
  ],
  photo: [
    { value: "本人に依頼中", done: false },
    { value: "顔写真加工なし確認済み", done: true },
  ],
  gensen: [
    { value: "本人に依頼中", done: false },
    { value: "本人から送られてきた", done: true },
    { value: "本人が母国在住だった為発行できない", done: true, noFile: true },
    // 源泉徴収票の代わりに国税の納税証明書（その3）を税務署に郵送請求する。
    // 郵送請求ツールで投函日・追跡番号・進捗を記録すると、この欄に表示される
    { value: "納税証明書その3を税務署に郵送請求中", done: false, extras: [{ kind: "mailing" }] },
    { value: "本人にまだ届いていないから納税証明書その３で対応", done: true, noFile: true, extras: [{ kind: "mailing" }] },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  kazei: [
    { value: "発行依頼中", done: false, extras: [{ kind: "issuer", label: "発行依頼先（誰に依頼したか）" }, { kind: "date", label: "依頼日" }] },
    { value: "郵送請求中", done: false, extras: [{ kind: "mailing" }] },
    { value: "発行完了", done: true },
    {
      value: "1月1日時点で日本に在住していなかった為発行できなかった",
      done: true,
      noFile: true,
      extras: [{ kind: "textarea", label: "理由書（申請に添付する理由を記入して保存）" }],
    },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  nozei_shiken: [
    { value: "発行依頼中", done: false, extras: [{ kind: "issuer", label: "発行依頼先（誰に依頼したか）" }, { kind: "date", label: "依頼日" }] },
    { value: "郵送請求中", done: false, extras: [{ kind: "mailing" }] },
    {
      value: PREP_STATUS_UNPAID_WAIT,
      done: false,
      extras: [{ kind: "amount", label: "未納の金額" }],
    },
    ...ADVANCE_STATUS_OPTIONS,
    { value: "発行完了", done: true },
    {
      value: "1月1日時点で日本に在住していなかった為発行できなかった",
      done: true,
      noFile: true,
      extras: [{ kind: "textarea", label: "理由書（申請に添付する理由を記入して保存）" }],
    },
    { value: "非課税のため発行できなかった", done: true, noFile: true },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  nozei_kokuho: [
    { value: "発行依頼中", done: false, extras: [{ kind: "issuer", label: "発行依頼先（誰に依頼したか）" }, { kind: "date", label: "依頼日" }] },
    { value: "郵送請求中", done: false, extras: [{ kind: "mailing" }] },
    {
      value: PREP_STATUS_UNPAID_WAIT,
      done: false,
      extras: [{ kind: "amount", label: "未納の金額" }],
    },
    ...ADVANCE_STATUS_OPTIONS,
    { value: "発行完了", done: true },
    {
      value: "1月1日時点で日本に在住していなかった為発行できなかった",
      done: true,
      noFile: true,
      extras: [{ kind: "textarea", label: "理由書（申請に添付する理由を記入して保存）" }],
    },
    {
      value: "国保に加入したばかりで発行できない",
      done: true,
      noFile: true,
      extras: [{ kind: "textarea", label: "理由書（申請に添付する理由を記入して保存）" }],
    },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  hokensho: [
    { value: "本人に依頼中", done: false },
    { value: "送られてきた", done: true },
    {
      value: "加入できない",
      done: true,
      noFile: true,
      extras: [{ kind: "textarea", label: "理由書（申請に添付する理由を記入して保存）" }],
    },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  nenkin: [
    { value: "秋吉伽恋に発行依頼中", done: false, extras: [{ kind: "date", label: "依頼日" }] },
    {
      value: "未払いのため本人に納付を依頼中",
      done: false,
      extras: [{ kind: "amount", label: "未払いの金額" }, { kind: "date", label: "依頼日" }],
    },
    { value: "年金免除手続きの発行依頼中", done: false, extras: [{ kind: "date", label: "依頼日" }] },
    // 免除の結果が出るまで約2か月。結果が出たら年金記録を発行し直す（nenkin-exempt.ts の PREP_STATUS_EXEMPT_WAIT）
    {
      value: "年金免除結果待ち",
      done: false,
      extras: [{ kind: "date", label: "年金免除の手続きをした日" }, { kind: "exempt_wait" }],
    },
    ...ADVANCE_STATUS_OPTIONS,
    { value: "発行済み", done: true },
    // 前回の申請（1年以内）で提出済みなので、今回はその申請番号を転用して再提出を省く
    { value: PREP_STATUS_REUSE_NO, done: true, noFile: true, extras: [{ kind: "text", label: "転用する申請番号（前回の申請番号）" }] },
  ],
  kenshin: [
    { value: "本人に依頼中", done: false },
    { value: "受診済み・発行待ち", done: false, extras: [{ kind: "date", label: "受診日" }] },
    { value: "要精査だが就労可をもらった", done: true },
    { value: "完了", done: true },
  ],
  suisenjo: [
    { value: "送り出し機関に依頼中", done: false },
    { value: "大使館へ郵送請求中", done: false, extras: [{ kind: "tracking" }] },
    // 推薦状の発行に住民票が要るとき（大使館などへ出す住民票を先に取る）
    { value: "住民票を郵送請求中", done: false, extras: [{ kind: "mailing" }] },
    { value: "住民票を代理人で発行依頼中", done: false, extras: [{ kind: "issuer", label: "発行依頼先（代理人）" }, { kind: "date", label: "依頼日" }] },
    { value: "発行済", done: true },
    { value: "特定活動からの資格変更の為、発行なし（国籍：ベトナム）", done: true, noFile: true },
  ],
};

// ステータスと関係なく常に表示する備考などの入力（書類ID → 入力定義）
export const PREP_DOC_ALWAYS_EXTRAS: Record<string, PrepStatusExtra[]> = {
  photo: [
    {
      kind: "textarea",
      label:
        "備考（前回と同じ写真を使う場合の理由。在留カードの顔写真は提出日の6ヶ月前までOKなら前回と同じでも可）",
    },
  ],
  // 源泉徴収票の支払金額は、転職などで複数枚あることがあるので1枚ずつ足せる。
  // 合計を課税証明書の給与収入と突き合わせる（compareGensenKazei）
  gensen: [{ kind: "amounts", label: "源泉徴収票の支払金額（複数枚あれば1枚ずつ追加）" }],
  kazei: [{ kind: "amount", label: "課税証明書の給与収入の金額（源泉徴収票の合計と合うか確認用）" }],
  nenkin: [{ kind: "textarea", label: "理由書（添付したほうがいい場合に記入して保存）" }],
};

// ---- 源泉徴収票と課税証明書の金額の照合 ----
//
// 課税証明書の「給与収入」は、その年に受け取った給与の合計なので、
// 源泉徴収票（会社ごとに1枚）の「支払金額」を全部足した額と一致するはず。
// 合わなければ、別の会社の源泉徴収票が抜けている（足りない）ことが多い。
// 源泉徴収票の金額は amount 列に「871608+500000」のように「+」区切りで保存する
// （列を増やさずに何件でも持てる）。

// 「1,710,036」「1710036円」などから数値にする。数字が無ければ null
export function prepAmountValue(text: string): number | null {
  const digits = (text ?? "").normalize("NFKC").replace(/[^0-9]/g, "");
  if (!digits) return null;
  return Number(digits);
}

// 「+」区切りの金額の並びを配列にする（空の項目は残さない）
export function parsePrepAmounts(amount: string): string[] {
  return (amount ?? "")
    .split("+")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

// 入力欄に並べる金額（空の欄も残す。「もう1枚追加」で足した空の欄を出すため）。何も無ければ空欄1つ
export function prepAmountRows(amount: string): string[] {
  const rows = (amount ?? "").split("+").map((s) => s.trim());
  return rows.length === 0 ? [""] : rows;
}

// 配列を保存形式にする（数字だけ・「+」区切り。空の項目は落とす）
export function serializePrepAmounts(list: string[]): string {
  return list
    .map((s) => (s ?? "").normalize("NFKC").replace(/[^0-9]/g, ""))
    .filter((s) => s !== "")
    .join("+");
}

// 「+」区切りの金額の合計
export function sumPrepAmounts(amount: string): number {
  return parsePrepAmounts(amount).reduce((sum, s) => sum + (prepAmountValue(s) ?? 0), 0);
}

export interface GensenKazeiCheck {
  kazei: number | null; // 課税証明書の給与収入（未入力は null）
  gensen: number; // 源泉徴収票の支払金額の合計
  gensenCount: number; // 源泉徴収票の枚数（金額を入れた数）
  diff: number | null; // 課税証明書 − 源泉徴収票の合計（どちらか未入力なら null）
  ok: boolean | null; // 一致しているか（比べられないときは null）
  text: string; // 画面に出す文
}

export function compareGensenKazei(kazeiAmount: string, gensenAmount: string): GensenKazeiCheck {
  const kazei = prepAmountValue(kazeiAmount);
  const gensen = sumPrepAmounts(gensenAmount);
  const gensenCount = parsePrepAmounts(gensenAmount).filter((s) => prepAmountValue(s) !== null).length;
  const yen = (n: number) => `${n.toLocaleString("ja-JP")}円`;
  if (kazei === null && gensenCount === 0) {
    return { kazei, gensen, gensenCount, diff: null, ok: null, text: "課税証明書と源泉徴収票の金額を入れると照合します" };
  }
  if (kazei === null) {
    return { kazei, gensen, gensenCount, diff: null, ok: null, text: `源泉徴収票の合計 ${yen(gensen)}。課税証明書の給与収入が未入力です` };
  }
  if (gensenCount === 0) {
    return { kazei, gensen, gensenCount, diff: null, ok: null, text: `課税証明書の給与収入 ${yen(kazei)}。源泉徴収票の金額が未入力です` };
  }
  const diff = kazei - gensen;
  if (diff === 0) {
    return { kazei, gensen, gensenCount, diff, ok: true, text: `一致しています（課税証明書 ${yen(kazei)} ＝ 源泉徴収票の合計 ${yen(gensen)}）` };
  }
  if (diff > 0) {
    return {
      kazei,
      gensen,
      gensenCount,
      diff,
      ok: false,
      text: `源泉徴収票が ${yen(diff)} 足りません（課税証明書 ${yen(kazei)} － 源泉徴収票の合計 ${yen(gensen)}）。別の会社の源泉徴収票が無いか確認してください`,
    };
  }
  return {
    kazei,
    gensen,
    gensenCount,
    diff,
    ok: false,
    text: `源泉徴収票の合計が ${yen(-diff)} 多くなっています（課税証明書 ${yen(kazei)} ＜ 源泉徴収票の合計 ${yen(gensen)}）。年分が違う源泉徴収票が混ざっていないか確認してください`,
  };
}

// 選択中のステータスの選択肢定義を返す
export function prepStatusOption(docId: string, status: string): PrepDocStatusOption | null {
  const current = normalizePrepStatus(status);
  if (PREP_DOC_STATUS_OPTIONS[docId] && current === PREP_STATUS_NOT_APPLICABLE) return PREP_STATUS_NOT_APPLICABLE_OPTION;
  return PREP_DOC_STATUS_OPTIONS[docId]?.find((o) => o.value === current) ?? null;
}

// レターパックの追跡ページ（日本郵便の追跡サービスに番号を渡して開く）
export function letterPackTrackingUrl(no: string): string {
  const clean = no.replace(/[^0-9A-Za-z]/g, "");
  return `https://trackings.post.japanpost.jp/services/srv/search/direct?searchKind=S002&locale=ja&reqCodeNo1=${clean}`;
}

// 書類ごとの「添付する資料項目」（どれを添付するかをチェックボックスで選ぶ）
export const PREP_DOC_ATTACH_ITEMS: Record<string, string[]> = {
  nenkin: ["年金記録", "免除申請書"],
};

// 添付する資料項目の保存形式（カンマ区切り）の変換
export function parseAttachItems(s: string): string[] {
  return s ? s.split(",").filter(Boolean) : [];
}
export function serializeAttachItems(items: string[]): string {
  return items.join(",");
}

// 「申請後に入管へ郵送する」チェックを表示しない書類（本人から預かる・撮影するもの）
export const PREP_MAIL_AFTER_HIDDEN = new Set(["zairyu", "passport", "photo"]);

// 申請する書類（入管へ提出する完成した書類一式）の保存キー。
// 申請ごとに分けて残せるよう、TODO番号ごとのキーにする（番号未設定は prep_shinsei）。
// 2枚目以降は prepPageKey で枝番（_p2, _p3 …）を付ける
export const PREP_APPLY_DOC_BASE = "prep_shinsei";

export function prepApplyDocKey(todoNo: string): string {
  // 保存キーは英数字と _ のみ・32文字までのため、番号は正規化して12文字までにする
  const key = normalizeTodoKey(todoNo).slice(0, 12);
  return key ? `${PREP_APPLY_DOC_BASE}_${key}` : PREP_APPLY_DOC_BASE;
}

// 追加添付（2枚目以降）の保存キー（例: prep_kazei_r7_p2）。1枚目は基本キーのまま
export function prepPageKey(baseKey: string, page: number): string {
  return page <= 1 ? baseKey : `${baseKey}_p${page}`;
}

// その書類の添付キーか（基本キー、または {base}_p2 などの追加添付キー）
export function isPrepPageKeyOf(baseKey: string, key: string): boolean {
  if (key === baseKey) return true;
  return key.startsWith(`${baseKey}_p`) && /^\d+$/.test(key.slice(baseKey.length + 2));
}

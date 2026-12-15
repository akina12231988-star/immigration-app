// 申請準備の「所属機関への採用条件の確認」。
// 所属機関のLINEグループで、採用が決まった人の時給（月給）と居住費用を聞く。
//  ① 所属機関の給与の形態（月給制／時給制）を所属機関の情報に登録する
//  ② VUONG VAN THANH に、社宅に住むか自分で契約した住宅に住むかを聞いて、どちらかを押す
//  ③ ①②がそろったら、所属機関への文章を作ってコピーする
// あわせて履歴書の画像をアップロードし、LINEに貼れるよう画像としてコピーできるようにする。

export const PAY_SYSTEMS = ["月給制", "時給制"] as const;
export type PaySystem = (typeof PAY_SYSTEMS)[number];

export const HOUSING_OPTIONS = ["社宅", "自分で契約"] as const;
export type HousingOption = (typeof HOUSING_OPTIONS)[number];
export const HOUSING_LABEL: Record<HousingOption, string> = {
  社宅: "社宅に住む",
  自分で契約: "本人契約のアパート",
};

// 住居のことを聞く相手（通訳・支援担当）
export const HOUSING_ASK_STAFF = "VUONG VAN THANH";

export interface HireCheck {
  thanh_asked_on: string | null; // THANHへの質問をコピーした（聞いた）日。聞くまでは住居のボタンを押せない
  housing: HousingOption | "";
  housing_on: string | null;
  message_copied_on: string | null;
  resume_path: string;
  resume_name: string;
  reply_on: string | null; // 所属機関から返答が来た日
  reply_note: string; // 所属機関からの返答の備考（気になることなど）
}

export const EMPTY_HIRE_CHECK: HireCheck = {
  thanh_asked_on: null,
  housing: "",
  housing_on: null,
  message_copied_on: null,
  resume_path: "",
  resume_name: "",
  reply_on: null,
  reply_note: "",
};

export function normalizeHireCheck(v: unknown): HireCheck {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  const date = (x: unknown) => (typeof x === "string" && x ? x : null);
  const housing = (HOUSING_OPTIONS as readonly string[]).includes(str(o.housing)) ? (o.housing as HousingOption) : "";
  return {
    thanh_asked_on: date(o.thanh_asked_on),
    housing,
    housing_on: date(o.housing_on),
    message_copied_on: date(o.message_copied_on),
    resume_path: str(o.resume_path),
    resume_name: str(o.resume_name),
    reply_on: date(o.reply_on),
    reply_note: str(o.reply_note),
  };
}

export function isPaySystem(v: unknown): v is PaySystem {
  return typeof v === "string" && (PAY_SYSTEMS as readonly string[]).includes(v);
}

// VUONG VAN THANH への質問（Messengerのグループにそのまま貼る形）。
// 収入印紙代の負担・あっせんの有無がまだ決まっていなければ、それも一緒に聞く
export const HOUSING_ASK_MENTION = "@Vương Văn Thanh";
export function housingQuestionText(opts: { askStampFee: boolean; askAssen?: boolean }): string {
  const lines = [HOUSING_ASK_MENTION];
  if (opts.askStampFee) lines.push("印紙代は", "本人負担？会社負担？", "");
  if (opts.askAssen) lines.push("あっせんは", "有り？無し？", "");
  lines.push("居住場所は", "本人契約のアパート？社宅に住む？");
  return lines.join("\n");
}

// 所属機関のLINEグループに送る文章。給与の形態と住居がそろっていなければ null。
// 所属機関で新人の時給（月給）や社宅・寮の費用がすでに決まっていれば（known）、
// 「教えていただけますか？」と聞く代わりに「時給は〇円、居住費は〇〇でよろしいでしょうか？」と確かめる文にする
export function hireConditionMessage(
  workerName: string,
  pay: PaySystem | "",
  housing: HousingOption | "",
  known: { wage?: string; housingCost?: string } = {},
): string | null {
  if (!pay || !housing) return null;
  const wage = pay === "時給制" ? "時給" : "月給";
  const wageAmount = amountText(known.wage ?? "");
  const cost = (known.housingCost ?? "").trim();
  let ask: string[];
  if (housing === "社宅") {
    if (wageAmount && cost) ask = [`この方の${wage}は${wageAmount}、社宅の家賃・光熱費などは「${cost}」でよろしいでしょうか？`];
    else if (wageAmount) ask = [`この方の${wage}は${wageAmount}でよろしいでしょうか？`, "あわせて、社宅の家賃・光熱費などの費用を教えていただけますか？"];
    else if (cost) ask = [`この方の${wage}の金額を教えていただけますか？`, `社宅の家賃・光熱費などは「${cost}」でよろしいでしょうか？`];
    else ask = [`この方の${wage}の金額と、社宅の家賃・光熱費などの費用を教えていただけますか？`];
  } else {
    ask = [
      wageAmount
        ? `ご本人が自分で住宅を契約して住む予定です。この方の${wage}は${wageAmount}でよろしいでしょうか？`
        : `ご本人が自分で住宅を契約して住む予定です。この方の${wage}の金額を教えていただけますか？`,
      "もし住宅手当をご検討されている場合は、教えていただけると助かります。",
    ];
  }
  return ["お世話になっております。", `${workerName}さんの採用を聞きました。`, ...ask, "よろしくお願いいたします。"].join("\n");
}

// 金額の書き方。数字だけ（1100・1,100）なら「1,100円」、それ以外（「1,000円（試用期間3か月）」など）はそのまま
export function amountText(v: string): string {
  const t = v.trim();
  const digits = t.replace(/[,，、\s]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (/^\d+$/.test(digits)) return `${Number(digits).toLocaleString("ja-JP")}円`;
  return t;
}

// ---- 新人の時給（月給）の決まり（所属機関の情報に在留資格ごとに登録） ----

export const NEW_HIRE_WAGE_COMMON = "共通";
export const NEW_HIRE_WAGE_STATUSES = [NEW_HIRE_WAGE_COMMON, "特定技能1号", "特定技能2号", "特定活動"] as const;

// 申請準備の準備の内容（app_content）から、採用後の在留資格を決める。分からなければ ''
export function newHireStatusOfPrep(appContent: string, appType: string = ""): string {
  const c = appContent.trim();
  if (c.startsWith("特定活動") || (!c && appType === "特定活動")) return "特定活動";
  if (/[2２]号/.test(c)) return "特定技能2号";
  if (c || appType) return "特定技能1号";
  return "";
}

// 在留資格に合う新人の時給（月給）の決まりを選ぶ。その在留資格の行が無ければ「共通」の行。
// 金額が空の行は使わない。見つからなければ null
export function pickNewHireWage<T extends { status: string; amount: string }>(rules: T[] | undefined, status: string): T | null {
  const usable = (rules ?? []).filter((r) => r.amount.trim());
  return (
    (status ? usable.find((r) => r.status === status) : undefined) ??
    usable.find((r) => r.status === NEW_HIRE_WAGE_COMMON || !r.status) ??
    null
  );
}

// THANHに聞いたことの状況。
//  notAsked … まだ聞いていない（質問をコピーしていない）
//  waiting  … 聞いて返答待ち（居住場所か、聞いた印紙代・あっせんの答えがまだ）
//  answered … 返答あり（居住場所と、聞いた場合は印紙代の負担がそろった）
export type ThanhAskState = "notAsked" | "waiting" | "answered";
export function thanhAskState(
  v: Pick<HireCheck, "thanh_asked_on" | "housing">,
  stampFeeDecided: boolean,
  assenChosen: boolean = true, // あっせんの有無（有り／無し）を選んであるか
): ThanhAskState {
  if (v.housing && stampFeeDecided && assenChosen) return "answered";
  if (v.thanh_asked_on) return "waiting";
  return "notAsked";
}

// 聞いた日から今日までの日数
export function daysSince(from: string | null, today: string): number | null {
  if (!from) return null;
  const d = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  return Number.isFinite(d) ? Math.max(0, d) : null;
}

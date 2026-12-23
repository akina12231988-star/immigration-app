// 特定技能総合保険の管理（TODO ＞ 特定技能総合保険）。
//
// 誰が未加入か、誰の期限が切れているかを仕分けして、
// 加入手続き・解約手続きのTODO（todos.kind = '特定技能総合保険'）につなげる。
// 所属機関の負担区分が「外国人負担」のときは、本人が加入を希望した場合だけ加入するため、
// 意思確認をして「加入しない」と決めたらその記録（ssw_insurance_declined）を残す。

import { daysUntil } from "@/lib/worker-alerts";
import { effectiveResidencePeriod } from "@/lib/residence-card";
import { stageOfStatus, type TodoStage, type TodoStatusOption } from "@/lib/todo";

// TODOの構成名（0139 で todos.kind に追加）
export const SSW_INSURANCE_TODO_KIND = "特定技能総合保険";

// 作るTODOの内容（この2種類だけ。行の突き合わせにも使う）
export const SSW_JOIN_TODO_TITLE = "特定技能総合保険の加入手続き";
export const SSW_CANCEL_TODO_TITLE = "特定技能総合保険の解約手続き";
// 解約手続きのTODOか（所属機関名の付いた「…の解約手続き（〇〇）」も含む）
export function isSswCancelTodoTitle(title: string): boolean {
  return title.startsWith(SSW_CANCEL_TODO_TITLE);
}

// 特定技能総合保険のTODOの経過（0139 の初期選択肢と同じ3つ）
export const SSW_INSURANCE_STATUSES = ["未着手", "申込手続中", "完了"] as const;

// 進行中の経過は、加入手続きと解約手続きで言い方が違う。
//   加入手続き … 申込手続中（申込サイトで手続き中）
//   解約手続き … 解約書類郵送済み（変更（解約）届出書を郵送した。0194 で選択肢を追加）
// 解約の届出書を出力したら、その人の解約手続きのTODOは自動で「解約書類郵送済み」になる
export const SSW_JOIN_APPLYING_STATUS = "申込手続中";
export const SSW_CANCEL_MAILED_STATUS = "解約書類郵送済み";
export const SSW_CANCEL_MAILED_MIGRATION = "0194_ssw_cancel_mailed_status.sql";
// TODOを作ったあとに加入しないことになったとき（完了の扱い。0216 で選択肢を追加）
export const SSW_TODO_CANCELED_STATUS = "キャンセル";

// 解約書類（変更（解約）届出書）の送付先・問合せ先（保険会社の書類に書いてあるもの）。
// 解約手続きの表に出し、宛名書き用にコピーできるようにする
export const SSW_CANCEL_MAIL_TO = {
  company: "（株）国際研修サービス",
  postal: "〒108-0014",
  address: "東京都港区芝四丁目13番2号 田町フロントビル5階",
  tel: "(03) 3453-3700",
  fax: "(03) 3453-3703",
} as const;

// 宛名に貼る形（郵便番号・住所・会社名・電話を改行で並べる）
export function sswCancelMailToText(): string {
  const m = SSW_CANCEL_MAIL_TO;
  return [`${m.postal}`, m.address, `${m.company} 御中`, `TEL ${m.tel}`].join("\n");
}

// 加入手続き／解約手続きの表の経過の選択肢。
// 進行中の選択肢は、その手続きの言い方のものだけ出す（解約の表に「申込手続中」は出さない）。
// 0194 未適用で「解約書類郵送済み」がまだ無ければ、画面で選べるように足しておく（保存は名前で入るので動く）
export function sswStatusOptionsFor(task: SswTaskKey, options: TodoStatusOption[]): TodoStatusOption[] {
  const hide = task === "cancel" ? SSW_JOIN_APPLYING_STATUS : SSW_CANCEL_MAILED_STATUS;
  const list = options.filter((o) => o.kind === SSW_INSURANCE_TODO_KIND && o.name !== hide);
  if (task === "cancel" && !list.some((o) => o.name === SSW_CANCEL_MAILED_STATUS)) {
    const insertAt = list.findIndex((o) => o.stage === "完了");
    const fallback: TodoStatusOption = {
      id: "ssw-cancel-mailed",
      kind: SSW_INSURANCE_TODO_KIND,
      stage: "進行中",
      name: SSW_CANCEL_MAILED_STATUS,
      sort_no: 1,
    };
    if (insertAt < 0) list.push(fallback);
    else list.splice(insertAt, 0, fallback);
  }
  // 0216 未適用で「キャンセル」がまだ無ければ、最後に足しておく（完了の扱い）
  if (!list.some((o) => o.name === SSW_TODO_CANCELED_STATUS)) {
    list.push({ id: "ssw-canceled", kind: SSW_INSURANCE_TODO_KIND, stage: "完了", name: SSW_TODO_CANCELED_STATUS, sort_no: 99 });
  }
  return list;
}

// 期限アラートを出し始める日数（有効期限の1か月前＝ダッシュボードのアラートと同じ）
export const SSW_SOON_DAYS = 31;

// 画面で扱う外国人の項目（一覧は列を絞って取る）
export interface SswInsuranceWorker {
  id: string;
  name: string;
  kana: string;
  nationality: string;
  gender: string; // 男 / 女（申込フォームの性別）
  birth: string | null; // 生年月日（申込フォームで使う）
  status: string; // 申請準備中 / 在籍中 / 退職 など
  support: string; // 支援開始前 / 支援対象 / 支援対象外
  residence_status: string;
  residence_expiry_date: string | null; // 在留期限（加入月数の計算に使う）
  residence_permit_date: string | null; // 在留許可日
  residence_period?: string; // 在留カードの在留期間（例: 1年・6月）
  leaving_on: string | null;
  leaving_org_name?: string; // 退職した所属機関（解約はこの所属機関の保険）
  current_organization_id: string | null;
  organizations?: { name: string } | null; // 一覧では機関マスタから引くので任意
  messenger_link: string;
  ssw_insurance_link: string;
  ssw_insurance_expiry_date: string | null;
  ssw_insurance_self_join: boolean;
  ssw_insurance_no: string;
  ssw_insurance_declined: boolean;
  ssw_insurance_declined_on: string | null;
  // どの所属機関にいたときに「加入しない」と決めたか（転職したら決め直す・0140）
  ssw_insurance_declined_org_id: string | null;
  ssw_insurance_note: string; // 加入しない理由などの備考
  // 解約手続きの郵送（0147）: 変更（解約）届出書を投函した日と追跡番号
  ssw_insurance_cancel_mailed_on?: string | null;
  ssw_insurance_cancel_tracking_no?: string;
  // 解約金（返戻金）の金額と解約売上No.（0147）、振込日（0225。未適用の環境では undefined）
  ssw_insurance_refund_amount?: number | null;
  ssw_insurance_refund_sales_no?: string;
  ssw_insurance_refund_paid_on?: string | null;
  // 申込（0171）。未適用の環境では undefined
  ssw_insurance_paid_on?: string | null; // 振込日（保険始期希望日は翌日。土日なら翌週の月曜日）
  ssw_insurance_request_no?: string; // 加入依頼 受付番号
  ssw_insurance_requested_on?: string | null; // 加入依頼日
  ssw_insurance_start_on?: string | null; // 保険始期
  ssw_insurance_months?: number | null; // 手で直した保険期間（月数。0249）
  ssw_insurance_months_start?: string | null; // 保険期間を手で直したときの保険始期（0249）
}

// 特定技能総合保険の対象になる在留資格か。
// 加入できるのは「特定技能1号」の人だけ。
// 「特定活動（特定技能1号以降準備）」はまだ移行前なので加入しない（対象外）。
// 「特定技能2号」も対象外（1号のあいだの保険のため）。
// 全角の数字・空白の揺れ（特定技能１号 など）はそろえてから見る
export function isSswInsuranceTarget(residenceStatus: string): boolean {
  const s = (residenceStatus ?? "").normalize("NFKC").replace(/[\s　]/g, "");
  if (s.startsWith("特定活動")) return false;
  return s.startsWith("特定技能1号");
}

// 保険に入る候補の人か。
// 「申請準備中」で「支援開始前」の人は、まだ入社（許可）前で保険に入らないので候補にしない
export function isSswInsuranceCandidate(
  w: Pick<SswInsuranceWorker, "status" | "support">,
): boolean {
  return !(w.status === "申請準備中" && w.support === "支援開始前");
}

// 加入しているか（有効期限が入っていれば加入している）
export function isSswJoined(w: Pick<SswInsuranceWorker, "ssw_insurance_expiry_date">): boolean {
  return !!w.ssw_insurance_expiry_date;
}

// まだ期限に余裕のある保険に入っているか（有効期限まで SSW_SOON_DAYS 日以上）。
// この人をもう一度申し込むと二重加入になるので、加入手続きのTODO作成・申込の対象から外す
export function isSswStillInsured(
  w: { ssw_insurance_expiry_date?: string | null },
  today: string,
): boolean {
  const expiry = w.ssw_insurance_expiry_date;
  return !!expiry && daysUntil(expiry, today) >= SSW_SOON_DAYS;
}

// 振込日が、今回の加入依頼より1か月以上前か（前の加入のときの振込日）
export function isSswPaidBeforeRequest(
  w: Pick<SswInsuranceWorker, "ssw_insurance_paid_on" | "ssw_insurance_requested_on">,
): boolean {
  const paid = w.ssw_insurance_paid_on;
  const requested = w.ssw_insurance_requested_on;
  return !!paid && !!requested && daysUntil(requested, paid) >= SSW_SOON_DAYS;
}

// 今回の申込から外すときに消す内容（受付番号・加入依頼日・保険始期・振込日）。被保険者証の番号と有効期限は残す。
// 残しておくと、請求書作成に申し込んでいない保険料が出てしまう。
// 振込日は、加入依頼日より1か月以上前なら前の加入のときのものなので残す
export function sswWithdrawPatch(
  w: Pick<SswInsuranceWorker, "ssw_insurance_paid_on" | "ssw_insurance_requested_on">,
) {
  return {
    ssw_insurance_request_no: "",
    ssw_insurance_requested_on: null,
    ssw_insurance_start_on: null,
    ...(isSswPaidBeforeRequest(w) ? {} : { ssw_insurance_paid_on: null }),
  };
}

// 特定技能総合保険の有効期限の状態（請求書作成の名簿の保険No.の下に出す）。
//  ・none: 有効期限が登録されていない（未加入）
//  ・expired: 有効期限が今日より前（期限切れ。アラートを出す）
//  ・soon: 有効期限まで SSW_SOON_DAYS 日以内（まもなく期限）
//  ・ok: それ以外（加入中）
export type SswExpiryState =
  | { kind: "none" }
  | { kind: "expired" | "soon" | "ok"; expiry: string; days: number }; // days = 今日から有効期限までの日数（期限切れは負）
export function sswInsuranceExpiryState(expiry: string | null | undefined, today: string): SswExpiryState {
  const e = (expiry ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e)) return { kind: "none" };
  const days = Math.round((Date.parse(`${e}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (days < 0) return { kind: "expired", expiry: e, days };
  if (days <= SSW_SOON_DAYS) return { kind: "soon", expiry: e, days };
  return { kind: "ok", expiry: e, days };
}

// 解約手続きができる期間（有効期限からこの月数を過ぎると解約できない）
export const SSW_CANCEL_LIMIT_MONTHS = 4;

// 退職した人の解約手続きの対象か。
//  ・被保険者証明書番号と有効期限の両方が入っている
//  ・有効期限から4か月以上たっていない（たっていると解約の手続きができない）
export function isSswCancelable(
  w: Pick<SswInsuranceWorker, "ssw_insurance_no" | "ssw_insurance_expiry_date">,
  today: string,
): boolean {
  const no = (w.ssw_insurance_no ?? "").trim();
  const expiry = w.ssw_insurance_expiry_date;
  if (!no || !expiry) return false;
  return addMonthsDate(expiry, SSW_CANCEL_LIMIT_MONTHS) > today;
}

// 行の仕分け。
//   cancel     … 退職したので解約手続きが必要
//   expired    … 有効期限が切れている（加入手続きのTODOを作る）
//   soon       … 有効期限まで1か月以内
//   notJoined  … 未加入（会社負担、または外国人負担で本人が加入を希望）
//   willCheck  … 未加入・外国人負担で、本人の意思確認がまだ
//   declined   … 意思確認をして「加入しない」と決めた
//   active     … 加入中（期限に余裕がある）
//   none       … 一覧に出さない（退職していて加入もしていない など）
export type SswGroupKey =
  | "cancel"
  | "expired"
  | "soon"
  | "notJoined"
  | "willCheck"
  | "declined"
  | "renew"
  | "active"
  | "none";

// 「加入しない」の判断が今も効いているか。
// 判断したときの所属機関から別の機関に移った（転職した）ときは、
// その機関で改めて検討するため効かなくなる（また一覧に出る）
export function isSswDeclineActive(w: SswInsuranceWorker): boolean {
  if (!w.ssw_insurance_declined) return false;
  // 判断したときの機関が分からない古い記録は、そのまま「加入しない」を続ける
  if (!w.ssw_insurance_declined_org_id) return true;
  return w.ssw_insurance_declined_org_id === w.current_organization_id;
}

export function sswInsuranceState(
  w: SswInsuranceWorker,
  burden: string, // 所属機関の負担区分（'' / 会社負担 / 外国人負担）
  today: string,
  cancelDone = false, // 解約手続きのTODOが完了しているか
  joinOpen = false, // 加入手続きのTODOが未完了であるか（加入しないの人でも加入手続きに出す）
  cancelOpen = false, // 解約手続きのTODOが未完了であるか（退職していない人でも解約手続きに出す）
  joinApplying = false, // 加入手続きのTODOが申込手続中か（申込済みなので、加入中の人でも結果の登録に出す）
): SswGroupKey {
  // まだ入社前（申請準備中・支援開始前）の人は一覧に出さない
  if (!isSswInsuranceCandidate(w)) return "none";
  const joined = isSswJoined(w);
  // 解約手続きのTODOを作ってある人は、退職していなくても解約手続きに出す
  // （特定技能2号へ移行して支援委託が終わった人など。解約できる人だけ）
  if (cancelOpen && isSswCancelable(w, today)) return "cancel";
  // 退職した人は、加入したままなら解約手続きが必要（解約が済んだら一覧から外す）。
  // 証明書番号と有効期限が入っている人だけで、有効期限から4か月以上たった人は解約できないので出さない
  // 帰国した人・採用がキャンセルになった人も同じ（加入していなければ一覧に出さない）
  if (w.status === "退職" || w.status === "帰国" || w.status === "キャンセル") {
    return isSswCancelable(w, today) && !cancelDone ? "cancel" : "none";
  }
  // まだ期限に余裕があるうちは、加入しないと決めていても加入中のまま。
  // 加入手続きのTODOがあっても、申込前なら加入手続きに出さない（二重加入を防ぐ）。
  // すでに申込手続中の人だけは、結果の登録と確認ができるように出す
  if (isSswStillInsured(w, today)) {
    return joinApplying ? "renew" : "active";
  }
  // 加入しないと決めた人は、その所属機関にいる間はTODO（未加入・期限切れ）に出さない（TODOを作ってあれば出す）
  if (isSswDeclineActive(w)) return joinOpen ? "renew" : "declined";
  if (joined) {
    return daysUntil(w.ssw_insurance_expiry_date as string, today) < 0 ? "expired" : "soon";
  }
  // 外国人負担のときは、本人が希望したときだけ加入する（希望が無ければ意思確認から）
  if (burden === "外国人負担" && !w.ssw_insurance_self_join) return "willCheck";
  return "notJoined";
}

// TODO（加入手続き・解約手続き）の要約。1人につき最新の1件ずつを見る
export interface SswTodoRef {
  id: string;
  todo_no: string;
  title: string;
  status: string;
  stage: TodoStage; // 未着手 / 進行中 / 完了
  done: boolean;
}

export interface SswTodoPair {
  join?: SswTodoRef;
  cancel?: SswTodoRef;
}

export function sswTodoRefOf(
  t: { id: string; todo_no: string; title: string; status: string },
  options: TodoStatusOption[],
): SswTodoRef {
  const opts = options.filter((o) => o.kind === SSW_INSURANCE_TODO_KIND);
  // キャンセルは完了の扱い（0216 未適用で選択肢に無くても）
  const stage: TodoStage = t.status === SSW_TODO_CANCELED_STATUS ? "完了" : stageOfStatus(t.status, opts);
  return { id: t.id, todo_no: t.todo_no, title: t.title, status: t.status, stage, done: stage === "完了" };
}

// 外国人ID → 加入・解約のTODO。同じ内容が複数あるときは先頭（新しい順で渡す前提）を使う
export function sswTodosByWorker(
  todos: {
    id: string;
    todo_no: string;
    kind: string;
    worker_id: string | null;
    title: string;
    status: string;
    deleted_at?: string | null;
  }[],
  options: TodoStatusOption[],
): Map<string, SswTodoPair> {
  const opts = options.filter((o) => o.kind === SSW_INSURANCE_TODO_KIND);
  const map = new Map<string, SswTodoPair>();
  for (const t of todos) {
    if (t.kind !== SSW_INSURANCE_TODO_KIND || !t.worker_id || t.deleted_at) continue;
    const ref = sswTodoRefOf(t, opts);
    // 所属機関を指定した解約（0253）は、その記録のほうで見る（ここで数えると加入のTODOと間違える）
    if (t.title !== SSW_CANCEL_TODO_TITLE && isSswCancelTodoTitle(t.title)) continue;
    const pair = map.get(t.worker_id) ?? {};
    // 解約手続き以外（既定は加入手続き）は加入のTODOとして扱う
    if (t.title === SSW_CANCEL_TODO_TITLE) {
      if (!pair.cancel) pair.cancel = ref;
    } else if (!pair.join) {
      pair.join = ref;
    }
    map.set(t.worker_id, pair);
  }
  return map;
}

export interface SswInsuranceRow {
  worker: SswInsuranceWorker;
  orgName: string;
  burden: string;
  state: SswGroupKey;
  todos: SswTodoPair;
  permit?: SswPermitInfo; // 特定技能1号の許可（画面で入れる。加入手続きの表に区分と許可日を出す）
}

// 表示順: 有効期限の早い順（未加入は期限なしなので氏名順で後ろ）
function compareRows(a: SswInsuranceRow, b: SswInsuranceRow): number {
  const ea = a.worker.ssw_insurance_expiry_date ?? "";
  const eb = b.worker.ssw_insurance_expiry_date ?? "";
  if (ea && eb && ea !== eb) return ea < eb ? -1 : 1;
  if (ea && !eb) return -1;
  if (!ea && eb) return 1;
  return a.worker.name.localeCompare(b.worker.name, "ja");
}

// 一覧を作る。orgBurden は所属機関ID → 負担区分（'' / 会社負担 / 外国人負担）
export function buildSswInsuranceRows(
  workers: SswInsuranceWorker[],
  orgBurden: Map<string, { name: string; burden: string }>,
  todosByWorker: Map<string, SswTodoPair>,
  today: string,
): SswInsuranceRow[] {
  return workers
    .map((w) => {
      const org = w.current_organization_id ? orgBurden.get(w.current_organization_id) : undefined;
      const todos = todosByWorker.get(w.id) ?? {};
      return {
        worker: w,
        orgName: org?.name ?? w.organizations?.name ?? "",
        burden: org?.burden ?? "",
        state: sswInsuranceState(
          w,
          org?.burden ?? "",
          today,
          todos.cancel?.done ?? false,
          !!todos.join && !todos.join.done,
          !!todos.cancel && !todos.cancel.done,
          !!todos.join && !todos.join.done && isSswTodoInProgress(todos.join),
        ),
        todos,
      };
    })
    .filter((r) => r.state !== "none")
    .sort(compareRows);
}

// 欄（セクション）の並びと見出し
export const SSW_SECTIONS: {
  key: Exclude<SswGroupKey, "none">;
  title: string;
  lead: string;
  collapsed?: boolean; // 既定で閉じておく欄（対応が要らない人たち）
}[] = [
  {
    key: "expired",
    title: "期限切れ",
    lead: "有効期限が過ぎています。加入手続きのTODOを作って手続きしてください。",
  },
  {
    key: "cancel",
    title: "退職（解約手続き）",
    lead: "退職した人（または特定技能2号へ移行して解約手続きのTODOを作った人）で保険に加入したままです（被保険者証明書番号と有効期限が入っていて、有効期限から4か月たっていない人だけ）。解約手続きのTODOを作って手続きしてください。",
  },
  {
    key: "soon",
    title: "まもなく期限（1か月以内）",
    lead: "有効期限まで1か月を切りました。更新（加入手続き）の準備をしてください。",
  },
  {
    key: "notJoined",
    title: "未加入",
    lead: "まだ加入していません。加入手続きのTODOを作って手続きしてください。",
  },
  {
    key: "renew",
    title: "加入手続き中",
    lead: "加入しないと決めたあとに加入手続きのTODOを作った人と、保険の期限が残っているのに申込手続中の人です。期限が残っている人は二重加入になっていないか確認してください。",
  },
  {
    key: "willCheck",
    title: "未加入（外国人負担・意思確認）",
    lead:
      "所属機関が外国人負担のため、本人が加入を希望した場合だけ加入します。意思確認をして「加入する」「加入しない」を押してください。",
  },
  {
    key: "declined",
    title: "加入しない（意思確認済み）",
    lead:
      "加入しないと決めた人です。この所属機関にいる間は未加入・期限切れのTODOに出ません（別の所属機関に転職したら、また一覧に出ます）。希望が変わったら「加入する」に戻せます。",
    collapsed: true,
  },
  {
    key: "active",
    title: "加入中",
    lead: "有効期限まで1か月以上あります。",
    collapsed: true,
  },
];

// ---- 未着手／申込手続中の2列表示 ----

// 対応が必要な区分（この人たちを左右の列に分けて出す）。
// 加入中・加入しないは対応が要らないので列には出さない
export const SSW_ACTION_STATES: SswGroupKey[] = [
  "expired",
  "cancel",
  "soon",
  "notJoined",
  "willCheck",
  "renew",
];

export function isSswActionRow(row: SswInsuranceRow): boolean {
  return SSW_ACTION_STATES.includes(row.state);
}

// 列（左: まだ手続きを始めていない人 ／ 右: 申込手続き中の人）
export type SswColumnKey = "notStarted" | "inProgress";

export const SSW_COLUMNS: { key: SswColumnKey; title: string; lead: string }[] = [
  {
    key: "notStarted",
    title: "未着手",
    lead: "まだTODOを作っていない人、経過が未着手の人です。",
  },
  {
    key: "inProgress",
    title: "申込手続中",
    lead: "加入・解約の手続きを進めている人です（経過が未着手以外）。",
  },
];

// その行のTODO（退職の人は解約手続き、それ以外は加入手続き）
export function sswRowTodo(row: SswInsuranceRow): SswTodoRef | undefined {
  return row.state === "cancel" ? row.todos.cancel : row.todos.join;
}

// そのTODOで手続きを進めているか（申込手続中・解約書類郵送済み）。
// 完了したTODOは前の加入のものなので数えない（次の期限のアラートに出るようにする）
export function isSswTodoInProgress(todo: SswTodoRef | undefined): boolean {
  return todo?.stage === "進行中";
}

// 加入手続きのTODOは完了なのに、その結果（新しい有効期限）がまだ記録されていないか。
//  ・有効期限が無い … 結果が未登録（もう一度申し込むと二重加入になるおそれがあるので②に残す）
//  ・有効期限より後の保険始期・加入依頼日がある … 更新の申込の結果が未登録
//  ・それ以外 … 前の加入のTODO（期限が近づいたら、また申込が要る）
export function isSswAwaitingResult(
  w: Pick<
    SswInsuranceWorker,
    "ssw_insurance_expiry_date" | "ssw_insurance_paid_on" | "ssw_insurance_start_on" | "ssw_insurance_requested_on"
  >,
  todo: SswTodoRef | undefined,
): boolean {
  if (!todo?.done || todo.status === SSW_TODO_CANCELED_STATUS) return false;
  const expiry = w.ssw_insurance_expiry_date;
  if (!expiry) return true;
  return sswEffectiveStartOn(w) > expiry || (w.ssw_insurance_requested_on ?? "") > expiry;
}

// 今回の加入の申込をした記録（受付番号・加入依頼日）があるか。前の加入のときの記録は数えない
export function hasSswRequestRecord(
  w: Pick<
    SswInsuranceWorker,
    "ssw_insurance_expiry_date" | "ssw_insurance_request_no" | "ssw_insurance_requested_on"
  >,
): boolean {
  const requested = w.ssw_insurance_requested_on ?? "";
  if (!requested) return !!(w.ssw_insurance_request_no ?? "").trim();
  const expiry = w.ssw_insurance_expiry_date;
  return !expiry || daysUntil(expiry, requested) < SSW_SOON_DAYS;
}

// 加入手続きのTODOの経過を手で変えるときに出す注意（要らなければ空）。
// 申込の記録がないまま「申込手続中」「完了」にすると、まだ申し込んでいない人が②（加入の結果を登録）に移ってしまうため
export function sswJoinStatusWarning(
  w: Pick<
    SswInsuranceWorker,
    "name" | "ssw_insurance_expiry_date" | "ssw_insurance_request_no" | "ssw_insurance_requested_on"
  >,
  status: string,
  today: string,
): string {
  if (status === SSW_JOIN_APPLYING_STATUS && !hasSswRequestRecord(w)) {
    return `${w.name}さんは、受付番号・加入依頼日がまだ入っていません。「${status}」にすると、②「加入の結果を登録」に移ります。\n\n申込サイトで、もう申し込みましたか？（まだなら「キャンセル」を押してください）`;
  }
  if (status === "完了" && !isSswStillInsured(w, today)) {
    return `${w.name}さんは、新しい有効期限がまだ登録されていません。「完了」にしても加入中にはなりません。\n\n加入したときは、特定技能総合保険の画面の②で保険終期と被保険者証の番号を入れて「登録」を押すと、自動で完了になります。このまま完了にしますか？`;
  }
  return "";
}

// 前の加入のTODOしか無く、新しく加入手続きのTODOを作れる人か（TODOの欄に「TODOを作成」を出す）
export function needsNewSswJoinTodo(row: SswInsuranceRow): boolean {
  return (
    (row.state === "expired" || row.state === "soon" || row.state === "notJoined") &&
    !!row.todos.join?.done &&
    !isSswAwaitingResult(row.worker, row.todos.join)
  );
}

// 保険の期限が残っているのに、申込前の加入手続きのTODOがある人（①には出さず、別に知らせる）
export function isSswJoinHeld(row: SswInsuranceRow, today: string): boolean {
  return row.state === "active" && !!row.todos.join && !row.todos.join.done && isSswStillInsured(row.worker, today);
}

// 有効期限が登録されていない人に残っている、前に加入したらしい記録（申込の前に確認してもらう）
export function sswPastJoinSigns(
  row: Pick<SswInsuranceRow, "worker" | "todos">,
  salesJoined: boolean, // 保険の売上に加入済みの記録があるか
  certExpiry = "", // 被保険者証の記録にある、いちばん新しい有効期限
): string[] {
  if (isSswJoined(row.worker)) return [];
  const signs: string[] = [];
  if ((row.worker.ssw_insurance_no ?? "").trim()) signs.push(`被保険者証の番号 ${row.worker.ssw_insurance_no.trim()}`);
  if (certExpiry) signs.push(`被保険者証の記録（期限 ${slashDate(certExpiry)}）`);
  if (row.todos.join?.done && row.todos.join.status !== SSW_TODO_CANCELED_STATUS) signs.push("前の加入手続きのTODOが完了");
  if (salesJoined) signs.push("保険No.に加入済みの記録");
  return signs;
}

// どちらの列に出すか。手続きを進めている人と、完了にしたのに結果が未登録の人は右、それ以外は左
export function sswColumnOf(row: SswInsuranceRow): SswColumnKey {
  const todo = sswRowTodo(row);
  if (isSswTodoInProgress(todo)) return "inProgress";
  return row.state !== "cancel" && isSswAwaitingResult(row.worker, todo) ? "inProgress" : "notStarted";
}

// 手続きの種類。加入手続きと解約手続きは別の欄に分けて出す
export type SswTaskKey = "join" | "cancel";

export const SSW_TASK_GROUPS: { key: SswTaskKey; title: string; lead: string }[] = [
  {
    key: "join",
    title: "加入手続き",
    lead: "未加入・期限切れ・まもなく期限の人です。加入（更新）の手続きをします。",
  },
  {
    key: "cancel",
    title: "解約手続き",
    lead: "退職した人・特定技能2号へ移行した人で、保険に加入したままの人です。解約の手続きをします（被保険者証明書番号と有効期限が入っている人だけ。有効期限から4か月以上たった人は解約できないので出しません）。",
  },
];

export function sswTaskOf(row: SswInsuranceRow): SswTaskKey {
  return row.state === "cancel" ? "cancel" : "join";
}

// ---- 並び替え ----

export type SswSortKey = "expiry" | "expiryDesc" | "name" | "org";

export const SSW_SORTS: { key: SswSortKey; label: string }[] = [
  { key: "expiry", label: "有効期限が古い順（期限切れが先）" },
  { key: "expiryDesc", label: "有効期限が新しい順" },
  { key: "name", label: "氏名順" },
  { key: "org", label: "所属機関名順" },
];

function byName(a: SswInsuranceRow, b: SswInsuranceRow): number {
  return a.worker.name.localeCompare(b.worker.name, "ja");
}

// 並び替えた新しい配列を返す（元の配列は変えない）
export function sortSswRows(rows: SswInsuranceRow[], sort: SswSortKey): SswInsuranceRow[] {
  const list = [...rows];
  if (sort === "name") return list.sort(byName);
  if (sort === "org") {
    return list.sort((a, b) => a.orgName.localeCompare(b.orgName, "ja") || byName(a, b));
  }
  // 有効期限で並べる。未加入（期限なし）はどちらの並びでも最後にまとめる
  return list.sort((a, b) => {
    const ea = a.worker.ssw_insurance_expiry_date ?? "";
    const eb = b.worker.ssw_insurance_expiry_date ?? "";
    if (!ea && !eb) return byName(a, b);
    if (!ea) return 1;
    if (!eb) return -1;
    if (ea === eb) return byName(a, b);
    return sort === "expiryDesc" ? (ea > eb ? -1 : 1) : ea < eb ? -1 : 1;
  });
}

// 行に付ける区分の短いラベル（2列にすると欄の見出しが無くなるため）
export const SSW_STATE_LABELS: Record<SswGroupKey, string> = {
  expired: "期限切れ",
  // 退職のほか、特定技能2号へ移行した人（在籍中）も解約手続きに出るため「解約」とする
  cancel: "解約",
  soon: "まもなく期限",
  notJoined: "未加入",
  willCheck: "未加入（意思確認）",
  renew: "加入手続き中",
  declined: "加入しない",
  active: "加入中",
  none: "",
};

// 一覧に出す件数（未加入・期限切れなど、対応が必要な行の合計）
export function sswActionCount(rows: SswInsuranceRow[]): number {
  return rows.filter(
    (r) =>
      r.state === "expired" ||
      r.state === "soon" ||
      r.state === "notJoined" ||
      r.state === "cancel" ||
      r.state === "renew",
  ).length;
}

// ---- 加入しない理由（備考） ----

// 「加入しない」ときに選ぶ理由。その他を選んだときは自由入力にする
export const SSW_DECLINE_REASONS = ["特定技能２号になったから", "その他"] as const;
export type SswDeclineReason = (typeof SSW_DECLINE_REASONS)[number];

// 所属機関が外国人負担のときの理由。本人が希望しなければ加入しないので、
// 「加入しない」を押した時点でこの理由を自動で備考に残す（理由を選ばせない）
export const SSW_BURDEN_DECLINE_REASON = "外国人負担だから";

// 押しただけで決まる理由（外国人負担）。それ以外は理由を選んでもらうので null
export function sswAutoDeclineReason(burden: string): string | null {
  return burden === "外国人負担" ? SSW_BURDEN_DECLINE_REASON : null;
}

// 備考に残す文言。その他のときは入力した内容をそのまま残す
export function sswDeclineNote(reason: string, other: string): string {
  return reason === "その他" ? other.trim() : reason;
}

// ---- 加入の申込フォームに入れる内容 ----

// YYYY-MM-DD に月を足す（月末は日を丸める。例: 1/31 + 1ヶ月 = 2/28）
export function addMonthsDate(dateStr: string, months: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

// 保険料（加入タイプA・100％補償期間なし）。加入月数 → 円。
// 利用者からもらった「特定技能外国人総合保険 保険金額・保険料表」のAタイプ（治療費用100%補償期間なし）の列。
// 1〜60ヶ月（2026-12-18 に13ヶ月以降を追加）
export const SSW_PREMIUM_A: Record<number, number> = {
  1: 1480,
  2: 2040,
  3: 2790,
  4: 3500,
  5: 4140,
  6: 4830,
  7: 5470,
  8: 6140,
  9: 6840,
  10: 7500,
  11: 8180,
  12: 8820,
  13: 9330,
  14: 9960,
  15: 10480,
  16: 10990,
  17: 11520,
  18: 12120,
  19: 12690,
  20: 13210,
  21: 13740,
  22: 14360,
  23: 14960,
  24: 15400,
  25: 15940,
  26: 16550,
  27: 17070,
  28: 17630,
  29: 18130,
  30: 18750,
  31: 19250,
  32: 19820,
  33: 20400,
  34: 21010,
  35: 21520,
  36: 22010,
  37: 22510,
  38: 23130,
  39: 23700,
  40: 24270,
  41: 24700,
  42: 25320,
  43: 25890,
  44: 26460,
  45: 26970,
  46: 27580,
  47: 28070,
  48: 28580,
  49: 29150,
  50: 29750,
  51: 30330,
  52: 30830,
  53: 31330,
  54: 31950,
  55: 32520,
  56: 33020,
  57: 33580,
  58: 34200,
  59: 34630,
  60: 35200,
};
export function sswPremium(months: number | null | undefined): number | null {
  return months ? (SSW_PREMIUM_A[months] ?? null) : null;
}
// 保険料の合計。金額が分からない月数の人は数に入れず、その人数を返す
export function sswPremiumTotal(monthsList: (number | null)[]): { total: number; counted: number; unknown: number } {
  let total = 0;
  let counted = 0;
  let unknown = 0;
  for (const m of monthsList) {
    const yen = sswPremium(m);
    if (yen == null) unknown += 1;
    else {
      total += yen;
      counted += 1;
    }
  }
  return { total, counted, unknown };
}

// 申し込む保険期間の上限（12ヶ月。12ヶ月を超える申込はしない。2026-12-01 利用者の指示）
export const SSW_APPLY_MAX_MONTHS = 12;
// 在留期間が2年以上の人は、在留期限まで申し込む（2026-12-18 利用者の指示）。
// 3年の在留期間で始期が少し前でも届くよう、上限は37ヶ月にしておく
export const SSW_LONG_PERIOD_MIN_MONTHS = 24;
export const SSW_LONG_APPLY_MAX_MONTHS = 37;

// 在留期間の文字（1年・2年・6月・1年6月 など）→ 月数。読めなければ null
function periodMonths(period: string | null | undefined): number | null {
  const t = (period ?? "").normalize("NFKC").replace(/\s/g, "").replace(/ヶ月|か月|カ月|箇月/g, "月");
  const y = /(\d+)年/.exec(t);
  const m = /(\d+)月/.exec(t);
  if (!y && !m) return null;
  return (y ? Number(y[1]) : 0) * 12 + (m ? Number(m[1]) : 0);
}

// その人の申込の上限月数。在留期間が2年以上なら在留期限まで、それ以外は12ヶ月
export function sswApplyMaxMonths(residencePeriod: string | null | undefined): number {
  const n = periodMonths(residencePeriod);
  return n != null && n >= SSW_LONG_PERIOD_MIN_MONTHS ? SSW_LONG_APPLY_MAX_MONTHS : SSW_APPLY_MAX_MONTHS;
}

// 外国人ごとの申込の上限月数（在留期間は手入力の訂正、なければ許可年月日と満了日から）
export function sswMaxMonthsOf(
  w: Pick<SswInsuranceWorker, "residence_period" | "residence_permit_date" | "residence_expiry_date">,
): number {
  return sswApplyMaxMonths(effectiveResidencePeriod(w));
}

// 外国人ごとの加入月数（上限は在留期間で変わる）
// 手で直した保険期間（月数）。直したときと同じ保険始期のときだけ使う（始期が変わったら自動の計算に戻る）
export function sswManualMonths(
  w: { ssw_insurance_months?: number | null; ssw_insurance_months_start?: string | null },
  startOn: string,
): number | null {
  const m = w.ssw_insurance_months ?? null;
  if (!m || m < 1 || !startOn) return null;
  return w.ssw_insurance_months_start === startOn ? m : null;
}

// 外国人ごとの加入月数。手で直した月数があればそれ、無ければ在留期限までを計算（上限は在留期間で変わる）
export function sswWorkerMonths(
  w: Pick<
    SswInsuranceWorker,
    "residence_period" | "residence_permit_date" | "residence_expiry_date" | "ssw_insurance_months" | "ssw_insurance_months_start"
  >,
  startOn: string,
): number | null {
  return sswManualMonths(w, startOn) ?? sswInsuranceMonths(startOn, w.residence_expiry_date, sswMaxMonthsOf(w));
}

// 保険始期希望日（着金日以降）から在留期限までをカバーするのに必要な加入月数。
// 「始期＋n ヶ月」が在留期限以上になる最小の n を返す。ただし上限（ふつう12ヶ月・在留期間2年以上は37ヶ月）を超えるときは上限。
// 在留期限が未登録のとき、または始期が在留期限を過ぎているときは null
export function sswInsuranceMonths(
  startOn: string,
  residenceExpiry: string | null,
  maxMonths: number = SSW_APPLY_MAX_MONTHS,
): number | null {
  if (!startOn || !residenceExpiry) return null;
  if (startOn >= residenceExpiry) return null;
  for (let m = 1; m <= maxMonths; m += 1) {
    if (addMonthsDate(startOn, m) >= residenceExpiry) return m;
  }
  return maxMonths;
}

// 在留期限まで上限の月数では届かない（上限で申し込む）か
export function isSswMonthsCapped(
  startOn: string,
  residenceExpiry: string | null,
  maxMonths: number = SSW_APPLY_MAX_MONTHS,
): boolean {
  if (!startOn || !residenceExpiry || startOn >= residenceExpiry) return false;
  return addMonthsDate(startOn, maxMonths) < residenceExpiry;
}

// 申込フォームの日付の書き方（西暦 YYYY/MM/DD）
export function slashDate(dateStr: string | null): string {
  return dateStr ? dateStr.replaceAll("-", "/") : "";
}

// 明日の日付（保険始期希望日の初期値。着金日以降にするため今日ではなく翌日）
export function tomorrowOf(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// 申込フォームに入れる項目（画面ではこの並びでコピーできるようにする）
export interface SswApplyField {
  label: string;
  value: string;
  hint?: string; // 未登録のときの案内
}

export function sswApplyFields(
  w: SswInsuranceWorker,
  orgName: string,
  startOn: string,
): SswApplyField[] {
  return [
    {
      label: "特定技能外国人(特定技能1号) 氏名（アルファベット）",
      value: w.name,
      hint: w.name ? undefined : "外国人詳細の氏名が未登録です",
    },
    {
      label: "国籍",
      value: w.nationality,
      hint: w.nationality ? undefined : "外国人詳細の国籍が未登録です",
    },
    {
      label: "性別",
      value: w.gender,
      hint: w.gender ? undefined : "外国人詳細の性別が未登録です",
    },
    {
      label: "生年月日",
      value: slashDate(w.birth),
      hint: w.birth ? undefined : "外国人詳細の生年月日が未登録です",
    },
    {
      label: "着金日以降の保険始期希望日",
      value: slashDate(startOn),
    },
    {
      label: "特定技能所属機関名",
      value: orgName,
      hint: orgName ? undefined : "現在の所属機関が未設定です",
    },
  ];
}

// まとめてコピーする文字列（項目名なしで、フォームの並びのまま1行ずつ）
export function sswApplyCopyText(fields: SswApplyField[]): string {
  return fields.map((f) => f.value).join("\n");
}

// ---- 所属機関の負担区分（会社負担 / 外国人負担）の設定 ----

// 選べる負担区分。所属機関の情報の「特定技能総合保険の負担」と同じ2つ
export const SSW_BURDEN_OPTIONS = ["会社負担", "外国人負担"] as const;

export interface SswBurdenRow {
  id: string;
  name: string;
  burden: string; // '' = 未設定
}

// 負担区分の設定に出す所属機関の並び。
// まだ決めていない機関を先に出し、そのあとは名前順にする
export function sswBurdenRows(
  orgs: { id: string; name: string; intake?: { ssw_insurance_burden?: string } | null }[],
): SswBurdenRow[] {
  return orgs
    .map((o) => ({ id: o.id, name: o.name, burden: o.intake?.ssw_insurance_burden ?? "" }))
    .sort((a, b) => {
      if (!a.burden !== !b.burden) return a.burden ? 1 : -1;
      return a.name.localeCompare(b.name, "ja");
    });
}

// まだ負担区分を決めていない所属機関の数（トグルの見出しに出す）
export function sswBurdenUnsetCount(rows: SswBurdenRow[]): number {
  return rows.filter((r) => !r.burden).length;
}

// ---- 保険No.（特定技能総合保険の売上） ----

// 外国人ID → その人の保険の売上（新しい順で渡す前提）
export function sswSalesByWorker<T extends { worker_id: string }>(
  rows: T[],
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const list = map.get(r.worker_id);
    if (list) list.push(r);
    else map.set(r.worker_id, [r]);
  }
  return map;
}

// 請求（保険No.）は立てたのに、まだ加入の記録が無い売上があるか。
// 「請求したのに未加入」を見つけるための印
export function hasUnjoinedSales(
  rows: { freee_no: string; insurance_joined_on: string | null }[] | undefined,
): boolean {
  return (rows ?? []).some((r) => !r.insurance_joined_on);
}

// ---- 解約金（返戻金）の金額入力 ----

// 入力された文字から数字だけを取り出して整数にする（全角数字・カンマ・「円」は取り除く）。数字が無ければ null
export function parseYenDigits(input: string): number | null {
  const digits = (input ?? "").normalize("NFKC").replace(/[^\d]/g, "");
  if (!digits) return null;
  return Number.parseInt(digits, 10);
}

// 入力欄に出す形（3桁ごとのカンマ。空なら空）
export function formatYenInput(n: number | null | undefined): string {
  return n == null ? "" : n.toLocaleString("ja-JP");
}

// 表示（例: 12,340円）
export function formatYenLabel(n: number | null | undefined): string {
  return n == null ? "" : `${n.toLocaleString("ja-JP")}円`;
}

// ---- 解約済み・返戻金の記録 ----
// 解約すると国際研修サービスから「中途解約返戻金明細のご案内」が届き、1人ずつの返戻保険料と振込日が書いてある。
// 金額・振込日・解約売上No.（freee販売）を1人ずつ残す。

type SswRefundFields = Pick<
  SswInsuranceWorker,
  "ssw_insurance_refund_amount" | "ssw_insurance_refund_paid_on" | "ssw_insurance_refund_sales_no"
>;

// 「解約済み・返戻金」の表に出す人か（解約手続きのTODOが完了した人と、返戻金・振込日を入れた人）
export function isSswRefundRecord(w: SswRefundFields, cancelDone: boolean): boolean {
  return cancelDone || w.ssw_insurance_refund_amount != null || !!w.ssw_insurance_refund_paid_on;
}

// 解約売上No.の入力が残っているか（返戻金が1円以上で、売上No.が空）
export function needsSswRefundSalesNo(w: SswRefundFields): boolean {
  return (w.ssw_insurance_refund_amount ?? 0) > 0 && !(w.ssw_insurance_refund_sales_no ?? "").trim();
}

// 並び順: 振込日の新しい順（振込日が無い人は先頭＝まだ明細が来ていない人）→ 氏名
export function compareSswRefundRecords(
  a: SswRefundFields & { name: string },
  b: SswRefundFields & { name: string },
): number {
  const pa = a.ssw_insurance_refund_paid_on ?? "";
  const pb = b.ssw_insurance_refund_paid_on ?? "";
  if (pa !== pb) {
    if (!pa) return -1;
    if (!pb) return 1;
    return pb.localeCompare(pa);
  }
  return a.name.localeCompare(b.name, "ja");
}

// 返戻金の合計（未入力の人は数えない）
export function sumSswRefunds(list: SswRefundFields[]): number {
  return list.reduce((sum, w) => sum + (w.ssw_insurance_refund_amount ?? 0), 0);
}

// ---- 申込用のファイル（申込サイトにアップロードする「特定技能名簿」） ----

// 保険始期希望日: 振込日の翌日。翌日が土曜日・日曜日なら翌週の月曜日にする
export function sswStartOnFromPaidOn(paidOn: string | null | undefined): string {
  if (!paidOn || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return "";
  const d = new Date(`${paidOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  const dow = d.getUTCDay(); // 0 = 日, 6 = 土
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
  if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// 加入の申込に使う保険始期希望日。
// 「保険始期」（ssw_insurance_start_on）を手で入れていればそれ、無ければ振込日から出す（翌日。土日なら翌週の月曜日）。
// ただし、前の加入のときの保険始期が残っている場合（いまの保険の有効期限より前）は使わず、振込日から出す。
// 振込日も前の加入のときのもの（始期が有効期限の1か月以上前になる）なら使わない（去年の日付で申し込まないように）
export function sswEffectiveStartOn(
  w: Pick<SswInsuranceWorker, "ssw_insurance_paid_on" | "ssw_insurance_start_on" | "ssw_insurance_expiry_date">,
): string {
  const manual = sswManualStartOn(w);
  if (manual) return manual;
  const fromPaid = sswStartOnFromPaidOn(w.ssw_insurance_paid_on);
  const expiry = w.ssw_insurance_expiry_date;
  return fromPaid && expiry && daysUntil(expiry, fromPaid) >= SSW_SOON_DAYS ? "" : fromPaid;
}

// 請求書作成で「いくらだったか」を出すための保険始期。
// 加入が済むと有効期限が新しくなり sswManualStartOn が使えなくなるので、
// 手で入れた保険始期希望日が振込日より後ならそれ、そうでなければ振込日から出す
export function sswBilledStartOn(
  w: { ssw_insurance_paid_on?: string | null; ssw_insurance_start_on?: string | null },
): string {
  const fromPaid = sswStartOnFromPaidOn(w.ssw_insurance_paid_on);
  const st = (w.ssw_insurance_start_on ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(st) && (!w.ssw_insurance_paid_on || st > w.ssw_insurance_paid_on)) return st;
  return fromPaid;
}

// 請求書作成の保険No.の下に出す保険料（加入タイプA・100％補償期間なし）。
// 振込日（または保険始期希望日）が無い人は null
export function sswBilledPremium(w: {
  ssw_insurance_paid_on?: string | null;
  ssw_insurance_start_on?: string | null;
  ssw_insurance_months?: number | null;
  ssw_insurance_months_start?: string | null;
  residence_period?: string;
  residence_period_manual?: boolean;
  residence_permit_date: string | null;
  residence_expiry_date: string | null;
}): { startOn: string; months: number; yen: number | null } | null {
  const startOn = sswBilledStartOn(w);
  if (!startOn) return null;
  const months =
    sswManualMonths(w, startOn) ??
    sswInsuranceMonths(startOn, w.residence_expiry_date, sswApplyMaxMonths(effectiveResidencePeriod(w)));
  if (!months) return null;
  return { startOn, months, yen: sswPremium(months) };
}

// 手で入れた保険始期希望日（使えるものだけ。無ければ空）
export function sswManualStartOn(
  w: Pick<SswInsuranceWorker, "ssw_insurance_start_on" | "ssw_insurance_expiry_date">,
): string {
  const st = (w.ssw_insurance_start_on ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(st)) return "";
  const exp = (w.ssw_insurance_expiry_date ?? "").trim();
  if (exp && st <= exp) return ""; // 前の加入の保険始期
  return st;
}

// 申込用のファイルに固定で入れる値
export const SSW_UPLOAD_TYPE = "A"; // 加入タイプ（全員A）
export const SSW_UPLOAD_FULL_COVER = "なし"; // 100％補償期間（なし）
export const SSW_UPLOAD_FIRST_ROW = 2; // 1行目は見出し
export const SSW_UPLOAD_MAX_ROWS = 200; // テンプレートの行数（No.1〜200）

// Excel の日付（1900年方式のシリアル値）。申込用のファイルの生年月日・保険始期希望日は日付の欄のため
export function excelDateSerial(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(1899, 11, 30);
  return Math.round(ms / 86_400_000);
}

export interface SswUploadRow {
  workerId: string;
  name: string; // アルファベット半角（大文字）
  nationality: string;
  gender: string; // 男 / 女
  birth: string; // YYYY-MM-DD
  months: number | null; // 保険期間（在留期限までを計算）
  startOn: string; // 保険始期希望日（振込日の翌日・土日は月曜）
  orgName: string; // 特定技能所属機関名（転記）
  problems: string[]; // 足りない・計算できない項目（出力前に知らせる）
}

// 1人分の申込用の行を作る（足りない項目は problems に入れる）
export function sswUploadRow(row: Pick<SswInsuranceRow, "worker" | "orgName">): SswUploadRow {
  const w = row.worker;
  const startOn = sswEffectiveStartOn(w);
  const months = startOn ? sswWorkerMonths(w, startOn) : null;
  const problems: string[] = [];
  if (!w.name.trim()) problems.push("氏名");
  if (!w.nationality.trim()) problems.push("国籍");
  if (w.gender !== "男" && w.gender !== "女") problems.push("性別");
  if (!w.birth) problems.push("生年月日");
  if (!startOn) problems.push("振込日（または保険始期希望日）");
  else if (!w.residence_expiry_date) problems.push("在留期限");
  else if (months == null) problems.push("保険期間（在留期限が保険始期より前）");
  if (!row.orgName.trim()) problems.push("所属機関");
  return {
    workerId: w.id,
    name: w.name.trim().toUpperCase(),
    nationality: w.nationality.trim(),
    gender: w.gender,
    birth: w.birth ?? "",
    months,
    startOn,
    orgName: row.orgName.trim(),
    problems,
  };
}

// テンプレートのセルに入れる値（セル番地 → 値）。日付は Excel の日付（数値）で入れる
export function sswUploadCells(rows: SswUploadRow[]): Record<string, string | number> {
  const cells: Record<string, string | number> = {};
  rows.slice(0, SSW_UPLOAD_MAX_ROWS).forEach((r, i) => {
    const n = SSW_UPLOAD_FIRST_ROW + i;
    cells[`B${n}`] = r.name;
    cells[`C${n}`] = r.nationality;
    cells[`D${n}`] = r.gender;
    cells[`E${n}`] = excelDateSerial(r.birth) ?? "";
    cells[`F${n}`] = r.months ? `${r.months}ヶ月` : "";
    cells[`G${n}`] = excelDateSerial(r.startOn) ?? "";
    cells[`H${n}`] = SSW_UPLOAD_TYPE;
    cells[`I${n}`] = SSW_UPLOAD_FULL_COVER;
    cells[`K${n}`] = r.orgName;
  });
  return cells;
}

// 請求書作成の「当月退職者リスト」に出す、特定技能総合保険の解約手続きの状態。
//   notInsured … 加入していない（証明書番号も有効期限も無い）
//   incomplete … 加入の記録が片方しか無い（番号だけ・期限だけ）。外国人詳細で補ってから解約TODOを作る
//   tooLate    … 加入者だが、有効期限から4か月以上たっていて解約できない
//   todo       … 解約手続きのTODOがすでにある（完了していれば解約済み）
//   cancelable … 加入者で、解約手続きのTODOをまだ作っていない（ボタンで作る）
export type SswLeaverCancelState =
  | { kind: "notInsured" }
  | { kind: "incomplete" }
  | { kind: "tooLate"; expiry: string }
  | { kind: "todo"; todo: SswTodoRef }
  | { kind: "cancelable"; expiry: string };

export function sswLeaverCancelState(
  w: Pick<SswInsuranceWorker, "ssw_insurance_no" | "ssw_insurance_expiry_date">,
  cancelTodo: SswTodoRef | undefined,
  today: string,
): SswLeaverCancelState {
  const no = (w.ssw_insurance_no ?? "").trim();
  const expiry = (w.ssw_insurance_expiry_date ?? "").trim();
  // TODOがあればそれを優先して出す（作ったあとに記録を消しても、手続きの状況は残す）
  if (cancelTodo) return { kind: "todo", todo: cancelTodo };
  if (!no && !expiry) return { kind: "notInsured" };
  if (!no || !expiry) return { kind: "incomplete" };
  if (!isSswCancelable({ ssw_insurance_no: no, ssw_insurance_expiry_date: expiry }, today)) {
    return { kind: "tooLate", expiry };
  }
  return { kind: "cancelable", expiry };
}

// 当月退職者リストで「加入者」として数える人（解約できる人と、すでに解約TODOがある人）
export function isSswLeaverInsured(state: SswLeaverCancelState): boolean {
  return state.kind === "cancelable" || state.kind === "todo" || state.kind === "tooLate";
}

// ---- 解約の届出書（変更（解約）届出書・JITCO 宛）に転記する内容 ----
//
// ひな形は public/forms/ssw-insurance-cancel.xlsx。被保険者の枠は10人分（No.1〜10）で、
// 1人分は4行（22行目から）。被保険者番号 D列・氏名 N列は1行目、変更日 AE列は2行目、
// 変更理由の○は X列（3行目＝「③自己都合」の行）。合計人数は AE62、ご記入日は E5。
export const SSW_CANCEL_FORM_MAX_ROWS = 10;
export const SSW_CANCEL_FORM_FIRST_ROW = 22;
export const SSW_CANCEL_FORM_ROW_HEIGHT = 4;
export const SSW_CANCEL_FORM_DATE_CELL = "E5"; // ご記入日
export const SSW_CANCEL_FORM_TOTAL_CELL = "AE62"; // 合計人数
export const SSW_CANCEL_FORM_REASON_MARK = "○"; // 変更理由「③自己都合」の印

export interface SswCancelFormRow {
  workerId: string;
  name: string; // 被保険者氏名（アルファベット半角・大文字）
  certNo: string; // 被保険者番号（被保険者証明書の番号）
  leavingOn: string; // 変更日（退職日）YYYY-MM-DD
  problems: string[]; // 足りない項目（出力前に知らせる）
}

// 1人分の届出の行を作る（足りない項目は problems に入れる）
export function sswCancelFormRow(row: Pick<SswInsuranceRow, "worker">): SswCancelFormRow {
  const w = row.worker;
  const problems: string[] = [];
  if (!w.name.trim()) problems.push("氏名");
  if (!(w.ssw_insurance_no ?? "").trim()) problems.push("被保険者番号");
  if (!w.leaving_on) problems.push("退職日");
  return {
    workerId: w.id,
    name: w.name.trim().toUpperCase(),
    certNo: (w.ssw_insurance_no ?? "").trim(),
    leavingOn: w.leaving_on ?? "",
    problems,
  };
}

// ひな形のセルに入れる値（セル番地 → 値）。日付は Excel の日付（数値）で入れる。
// 合計人数は書き込んだ人数（表でチェックした人数）
export function sswCancelFormCells(rows: SswCancelFormRow[], today: string): Record<string, string | number> {
  const cells: Record<string, string | number> = {};
  const list = rows.slice(0, SSW_CANCEL_FORM_MAX_ROWS);
  cells[SSW_CANCEL_FORM_DATE_CELL] = excelDateSerial(today) ?? "";
  for (let i = 0; i < SSW_CANCEL_FORM_MAX_ROWS; i++) {
    const r = SSW_CANCEL_FORM_FIRST_ROW + i * SSW_CANCEL_FORM_ROW_HEIGHT;
    const row = list[i];
    // 使わない枠は空にする（ひな形に値が残っていても消す）
    cells[`D${r}`] = row?.certNo ?? "";
    cells[`N${r}`] = row?.name ?? "";
    cells[`AE${r + 1}`] = row ? (excelDateSerial(row.leavingOn) ?? "") : "";
    cells[`X${r + 2}`] = row ? SSW_CANCEL_FORM_REASON_MARK : "";
  }
  cells[SSW_CANCEL_FORM_TOTAL_CELL] = list.length;
  return cells;
}

// ---- 特定技能1号の許可が下りているか ----
// 加入手続き（未加入・意思確認）に出すのは、特定技能1号への在留資格の変更許可か、
// 特定技能1号の在留期間の更新許可が下りた人だけ（申請中で許可がまだの人は出さない）。
export interface SswPermitApplication {
  worker_id: string | null;
  content: string | null; // 在留資格の変更許可 / 在留期間の更新許可 / 在留認定許可申請
  approved: boolean | null;
  approval_date: string | null;
  granted_permit_date: string | null;
  visa_at_grant: string | null;
  withdrawn_on: string | null;
  organization_id?: string | null; // どの所属機関での申請か
  status?: string | null; // 申請の進み具合（申請済・LINE報告済・通知書到着＝審査中）
  application_date?: string | null; // 申請日
}

// 審査中の申請（申請済〜通知書到着で、許可も取下げもされていない）
export const SSW_REVIEW_STATUSES = ["申請済", "LINE報告済", "通知書到着"];
export interface SswReviewInfo {
  orgId: string | null;
  appliedOn: string | null;
  content: string;
}

export type SswPermitKind = "変更許可" | "更新許可" | "許可（申請の記録なし）";
export interface SswPermitInfo {
  ok: boolean; // 特定技能1号の許可が下りている
  kind: SswPermitKind | null;
  permitDate: string | null;
  reason: string; // ok でないときの理由（画面の説明用）
  orgId: string | null; // どの所属機関での許可か（申請の記録が無いときは null）
  reviewing: SswReviewInfo | null; // いま審査中の申請（あれば）
  orgName?: string; // 許可の所属機関名（画面で入れる。申請の記録が無いときは現在の所属機関）
  reviewOrgName?: string; // 審査中の申請の所属機関名（画面で入れる）
}

const norm = (s: string | null | undefined) => (s ?? "").normalize("NFKC").replace(/[\s　]/g, "");

// 在留資格の表示（加入の対象は特定技能1号の人。1号でない人は赤で目立たせる）
export function sswResidenceStatusLabel(status: string | null | undefined): { text: string; is1go: boolean } {
  const t = (status ?? "").trim();
  if (!t) return { text: "在留資格 未登録", is1go: false };
  return { text: t, is1go: norm(t).startsWith("特定技能1号") };
}

// その外国人の申請の記録（取下げを除く）から、特定技能1号の許可が下りているかを決める。
//  ・許可が下りた申請のうちいちばん新しいものが、特定技能1号（変更・更新）なら ok
//    （許可時の在留資格が未入力の古い記録は、申請内容が変更・更新で在留資格が特定技能1号なら ok）
//  ・許可が下りた申請が無く、許可待ちの申請があれば ng（申請中）
//  ・申請の記録が無い人は、在留許可日が入っていて在留資格が特定技能1号なら ok（このアプリを使う前の許可）
export function sswPermitInfo(
  w: Pick<SswInsuranceWorker, "residence_status" | "residence_permit_date">,
  apps: SswPermitApplication[],
): SswPermitInfo {
  const live = apps.filter((a) => !a.withdrawn_on);
  // いま審査中の申請（いちばん新しいもの）
  const review = live
    .filter((a) => !a.granted_permit_date && !a.approved && SSW_REVIEW_STATUSES.includes(a.status ?? ""))
    .sort((x, y) => (y.application_date ?? "").localeCompare(x.application_date ?? ""))[0];
  const reviewing: SswReviewInfo | null = review
    ? { orgId: review.organization_id ?? null, appliedOn: review.application_date ?? null, content: review.content ?? "" }
    : null;
  const granted = live
    .filter((a) => a.granted_permit_date || a.approved)
    .map((a) => ({ a, date: a.granted_permit_date || a.approval_date || "" }))
    .sort((x, y) => y.date.localeCompare(x.date));
  const is1go = (s: string | null | undefined) => norm(s).startsWith("特定技能1号");
  if (granted.length > 0) {
    const { a } = granted[0];
    // 許可年月日は、申請に入れた在留許可日（新しい在留カードの許可年月日）だけを使う。
    // approval_date は「許可」を押した日なので許可年月日ではない（2026-12-18 修正）。
    // 申請に未入力でも、外国人情報の許可年月日がその申請より後なら（カードを外国人情報に登録済み）それを使う
    const appliedOn = a.application_date ?? "";
    const date =
      a.granted_permit_date ||
      (w.residence_permit_date && appliedOn && w.residence_permit_date >= appliedOn ? w.residence_permit_date : "");
    const content = norm(a.content);
    const kind: SswPermitKind | null = content.includes("更新") ? "更新許可" : content.includes("変更") ? "変更許可" : null;
    const visa = norm(a.visa_at_grant);
    const ok = visa ? is1go(visa) : !!kind && is1go(w.residence_status);
    const orgId = a.organization_id ?? null;
    if (ok) return { ok: true, kind: kind ?? (norm(a.visa_at_grant).includes("更新") ? "更新許可" : "変更許可"), permitDate: date || null, reason: "", orgId, reviewing };
    return { ok: false, kind: null, permitDate: date || null, reason: `最後の許可が特定技能1号ではありません（${a.visa_at_grant || a.content || "不明"}）`, orgId, reviewing };
  }
  if (live.length > 0) return { ok: false, kind: null, permitDate: null, reason: "申請中（許可がまだ）", orgId: null, reviewing };
  if (w.residence_permit_date && is1go(w.residence_status)) {
    return { ok: true, kind: "許可（申請の記録なし）", permitDate: w.residence_permit_date, reason: "", orgId: null, reviewing };
  }
  return { ok: false, kind: null, permitDate: null, reason: "特定技能1号の許可の記録がありません", orgId: null, reviewing };
}

// 外国人ID → 申請の記録
export function groupPermitApplications(apps: SswPermitApplication[]): Map<string, SswPermitApplication[]> {
  const map = new Map<string, SswPermitApplication[]>();
  for (const a of apps) {
    if (!a.worker_id) continue;
    (map.get(a.worker_id) ?? map.set(a.worker_id, []).get(a.worker_id)!).push(a);
  }
  return map;
}

// 加入手続きに出すか（未加入・意思確認の人だけ許可を見る。加入中・期限切れ・解約などはそのまま）
export function needsSswPermitCheck(state: SswGroupKey): boolean {
  return state === "notJoined" || state === "willCheck";
}

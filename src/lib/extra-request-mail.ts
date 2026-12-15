// 在留申請オンラインシステムの「在留諸申請に関するお知らせ（追完依頼）」のメールを、
// 申請詳細の「追加資料の提出依頼」（方法: メール）として登録するための読み取り（2026-12-11）。
//
// メールは「ラベル ： 値」の行が並ぶ（例: 申請人氏名 ： MA THI HA様 / 申請受付番号 ： 福オンＣＶ26011032）。
// 提出期限と依頼の内容は書き方が分からないところがあるので、読めた分だけ入れる
// （読めなくても依頼は登録し、メールのリンクから中身を確かめられるようにする）。

import { toHalf } from "@/lib/immigration-mail-table";

export function isSupplementRequestMail(subject: string): boolean {
  return /追完依頼/.test(subject ?? "");
}

export interface SupplementRequest {
  requestedOn: string; // 依頼が来た日（メールを受け取った日・日本時間）YYYY-MM-DD
  dueOn: string | null; // 提出期限 YYYY-MM-DD（読めたとき）
  items: string; // 求められた資料・依頼の内容（読めたとき）
  receipt: string; // 申請受付番号（半角）
  applicant: string; // 申請人氏名
}

// 依頼の内容が読めなかったときに入れる文
export const SUPPLEMENT_ITEMS_FALLBACK = "追完依頼のメールが届きました（依頼の内容はメールで確認してください）";

const LABEL_RE = /^([^：:]{1,30}?)\s*[：:]\s*(.*)$/;

// 受け取った日時（ISO）→ 日本時間の日付
export function jstDate(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function ymd(s: string): string | null {
  const m = toHalf(s).match(/(\d{4})\s*[/／年.-]\s*(\d{1,2})\s*[/／月.-]\s*(\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

export function parseSupplementRequestMail(subject: string, body: string, receivedAt: string): SupplementRequest {
  const lines = String(body ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/　/g, " ").trim())
    .filter(Boolean);
  const text = lines.join("\n");
  const one = (re: RegExp) => text.match(re)?.[1]?.trim() ?? "";

  const receipt = toHalf(one(/申請受付番号\s*[：:]\s*([^\s\n]+)/)).replace(/\s/g, "");
  const applicant = one(/申請人氏名\s*[：:]\s*([^\n]+?)\s*様/);

  // 提出期限: 「期限」を含むラベルの日付（申請受付日などは除く）
  let dueOn: string | null = null;
  for (const l of lines) {
    const m = LABEL_RE.exec(l);
    if (m && /期限|期日/.test(m[1]) && !/在留期限|在留期間/.test(m[1])) {
      dueOn = ymd(m[2]) ?? dueOn;
      if (dueOn) break;
    }
  }
  if (!dueOn) {
    const m = text.match(/(?:までに|期限)[^\n]{0,20}?(\d{4}\s*[/／年.-]\s*\d{1,2}\s*[/／月.-]\s*\d{1,2})|(\d{4}\s*[/／年.-]\s*\d{1,2}\s*[/／月.-]\s*\d{1,2}日?)\s*(?:まで|までに)/);
    if (m) dueOn = ymd(m[1] ?? m[2] ?? "");
  }

  // 依頼の内容: 「追完」「依頼」「内容」「資料」「書類」「事項」を含むラベルの値と、その下の行（次のラベルまで）
  const ITEM_LABEL = /追完|依頼|内容|資料|書類|事項|理由/;
  const SKIP_LABEL = /期限|期日|氏名|受付|番号|官署|利用者|種別|日$/;
  let items = "";
  for (let i = 0; i < lines.length; i++) {
    const m = LABEL_RE.exec(lines[i]);
    if (!m || !ITEM_LABEL.test(m[1]) || SKIP_LABEL.test(m[1])) continue;
    const out: string[] = m[2] ? [m[2]] : [];
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (LABEL_RE.test(l) && !/^[・\-－●○■□\d０-９①-⑳（(]/.test(l)) break;
      if (/^(※|-{3,}|－{3,}|━|＝{3,}|={3,})|本メール|在留申請オンラインシステム|お問い合わせ/.test(l)) break;
      out.push(l);
    }
    items = out.join("\n").trim();
    if (items) break;
  }

  return {
    requestedOn: jstDate(receivedAt) || new Date().toISOString().slice(0, 10),
    dueOn,
    items: items.slice(0, 2000),
    receipt,
    applicant,
  };
}

// ---- どの申請に、どの依頼を登録するか ----
export interface SupplementMail {
  subject: string;
  body: string;
  receivedAt: string; // ISO
  gmailLink: string;
  matchedApplicationId: string | null;
  matchedWorkerId: string | null;
}
export interface SupplementApp {
  id: string;
  workerId: string | null;
  status: string;
}
export interface ExistingExtraRequest {
  application_id: string;
  requested_on: string;
  method: string;
  mail_link?: string | null;
}
export interface SupplementInsert {
  application_id: string;
  requested_on: string;
  due_on: string | null;
  items: string;
  mail_link: string;
  applicant: string;
}

// 追完依頼が来るのは審査中の申請
const REVIEW = ["申請済", "LINE報告済", "通知書到着"];

// 登録する依頼（まだ登録していないものだけ）。
//   申請: メールに紐づいた申請（取下げ・申請前でなければ）→ 無ければ、紐づいた外国人の審査中の申請が1つだけのとき
//   重複: 同じメールのリンクか、同じ申請・同じ日のメールの依頼がもうあれば登録しない（手で登録した分も含む）
export function planSupplementInserts(
  mails: SupplementMail[],
  apps: SupplementApp[],
  existing: ExistingExtraRequest[],
): SupplementInsert[] {
  const out: SupplementInsert[] = [];
  const sorted = [...mails].filter((m) => isSupplementRequestMail(m.subject)).sort((a, b) => (a.receivedAt < b.receivedAt ? -1 : 1));
  for (const m of sorted) {
    let app = m.matchedApplicationId ? apps.find((a) => a.id === m.matchedApplicationId) : undefined;
    if (app && (app.status === "取下げ" || app.status === "申請前")) continue;
    if (!app && m.matchedWorkerId) {
      const list = apps.filter((a) => a.workerId === m.matchedWorkerId && REVIEW.includes(a.status));
      if (list.length === 1) app = list[0];
    }
    if (!app) continue;
    const p = parseSupplementRequestMail(m.subject, m.body, m.receivedAt);
    const link = (m.gmailLink ?? "").trim();
    const all = [...existing, ...out.map((o) => ({ ...o, method: "メール" }))];
    const dup = all.some(
      (e) =>
        e.application_id === app.id &&
        ((link && (e.mail_link ?? "") === link) || (e.method === "メール" && e.requested_on === p.requestedOn)),
    );
    if (dup) continue;
    out.push({
      application_id: app.id,
      requested_on: p.requestedOn,
      due_on: p.dueOn,
      items: p.items || SUPPLEMENT_ITEMS_FALLBACK,
      mail_link: link,
      applicant: p.applicant,
    });
  }
  return out;
}

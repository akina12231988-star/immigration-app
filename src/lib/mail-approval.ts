// 入管メールの一覧で状態が「納付待ち」（審査完了・手数料の決済リンクが届いた）以降になった申請は、
// 許可が降りているので、申請一覧の審査中（申請済・LINE報告済・通知書到着）から
// 「許可済」（在留カード受け取り待ち）に進める（2026-12-11）。
//
// どの申請を進めるか（仮番号 → 在留カード番号 → 氏名からの自動紐づけの順。2026-12-14 に仮番号・在留カード番号を追加）:
//   ・メールに紐づいた申請（matchedApplicationId）が審査中なら、その申請
//   ・紐づいた申請が無ければ、メールに紐づいた外国人の審査中の申請が1つだけのとき、その申請
//   ・すでに許可済・在留カード受領・取下げ・申請前の申請は触らない

import { statusRank, toHalf } from "@/lib/immigration-mail-table";

export const IN_REVIEW_APPLICATION_STATUSES = ["申請済", "LINE報告済", "通知書到着"] as const;

export interface MailApprovalRow {
  applicationId: string | null;
  workerId: string | null;
  status: string; // 一覧に出ている状態（手で直した状態を含む）
  applicant?: string;
  prov?: string; // 仮番号（メールから）
  card?: string; // 在留カード番号（メールから）
}
export interface MailApprovalApp {
  id: string;
  workerId: string | null;
  status: string;
  approved: boolean;
  name?: string; // 申請人の氏名
  tempNo?: string; // 申請の「申請受付仮番号」（オンライン申請の受付メールから入れたもの）
  cardNo?: string; // 申請の「申請人在留カード等番号」
}
// 在留カード番号から外国人を特定するための候補
export interface MailApprovalWorker {
  id: string;
  cardNo: string;
}

// 「納付待ち」以降か（納付待ち・入金済・受領待ち・完了）
export function isPastExamination(status: string): boolean {
  return statusRank(status) >= statusRank("納付待ち");
}

const inReview = (a: MailApprovalApp) =>
  !a.approved && (IN_REVIEW_APPLICATION_STATUSES as readonly string[]).includes(a.status);

const norm = (s: string | null | undefined) => toHalf(s).replace(/[\s\-ー－]/g, "").toUpperCase();
const nameKey = (s: string | null | undefined) => toHalf(s).replace(/[\s　,.・]/g, "").toUpperCase();

// メールの申請人と申請の氏名が同じ人か（並び・空白・大文字小文字の違いは同じとみる）。
// どちらかの氏名が無いときは確かめられないので「同じ」とみる
export function sameApplicant(mailName: string | undefined, appName: string | undefined): boolean {
  const a = nameKey(mailName);
  const b = nameKey(appName);
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const words = (s: string | undefined) => toHalf(s).toUpperCase().split(/[\s　,.・]+/).filter(Boolean).sort().join(" ");
  return words(mailName) === words(appName);
}

export interface MailApprovalSkip {
  applicant: string;
  reason: string;
}

// 許可済に進める申請（重複なし）と、進めなかった行（理由つき）。
// 申請の選び方（確かなものから順に）:
//   1. 仮番号が同じ申請（申請詳細の「オンライン申請の受付メール」で入れた仮番号）
//   2. 在留カード番号が同じ申請、または在留カード番号が同じ外国人の審査中の申請（1つだけのとき）
//   3. メールの自動紐づけ（氏名から推定）の申請・外国人。推定なので、申請人の氏名が違えば進めない
export function mailApprovalPlan(
  rows: MailApprovalRow[],
  apps: MailApprovalApp[],
  workers: MailApprovalWorker[] = [],
): { targets: { app: MailApprovalApp; applicant: string }[]; skipped: MailApprovalSkip[] } {
  const targets: { app: MailApprovalApp; applicant: string }[] = [];
  const skipped: MailApprovalSkip[] = [];
  const push = (app: MailApprovalApp, applicant: string) => {
    if (!targets.some((x) => x.app.id === app.id)) targets.push({ app, applicant });
  };
  for (const r of rows) {
    if (!isPastExamination(r.status)) continue;
    const applicant = r.applicant ?? "";
    // 1. 仮番号
    const prov = norm(r.prov);
    if (prov) {
      const byProv = apps.find((a) => norm(a.tempNo) === prov);
      if (byProv) {
        if (inReview(byProv)) push(byProv, applicant);
        continue; // 仮番号で決まった申請がもう許可済などなら、何もしない
      }
    }
    // 2. 在留カード番号
    const card = norm(r.card);
    if (card) {
      const byCard = apps.filter((a) => norm(a.cardNo) === card && inReview(a));
      if (byCard.length === 1) {
        push(byCard[0], applicant);
        continue;
      }
      const cardWorkers = workers.filter((w) => norm(w.cardNo) === card);
      if (cardWorkers.length === 1) {
        const list = apps.filter((a) => a.workerId === cardWorkers[0].id && inReview(a));
        if (list.length === 1) push(list[0], applicant);
        else if (list.length > 1) skipped.push({ applicant, reason: "審査中の申請が2つ以上あり、どれか分かりません" });
        continue; // 在留カード番号で外国人が決まったら、氏名からの推定は使わない
      }
    }
    // 3. 自動紐づけ（氏名からの推定）
    let app: MailApprovalApp | undefined;
    if (r.applicationId) {
      app = apps.find((a) => a.id === r.applicationId);
      // 紐づいた申請がもう許可済などなら、何もしない（別の申請を探さない）
      if (app && !inReview(app)) continue;
    }
    if (!app && r.workerId) {
      const list = apps.filter((a) => a.workerId === r.workerId && inReview(a));
      if (list.length === 1) app = list[0];
      else if (list.length > 1) {
        skipped.push({ applicant, reason: "審査中の申請が2つ以上あり、どれか分かりません" });
        continue;
      }
    }
    if (!app || !inReview(app)) continue;
    if (!sameApplicant(applicant, app.name)) {
      skipped.push({ applicant, reason: `紐づいた申請の氏名（${app.name}）がメールの申請人と違います` });
      continue;
    }
    push(app, applicant);
  }
  return { targets, skipped };
}

// 許可済に進める申請（重複なし）
export function mailApprovalTargets(
  rows: MailApprovalRow[],
  apps: MailApprovalApp[],
  workers: MailApprovalWorker[] = [],
): { app: MailApprovalApp; applicant: string }[] {
  return mailApprovalPlan(rows, apps, workers).targets;
}

// 入管メールの一覧で状態が「納付待ち」（審査完了・手数料の決済リンクが届いた）以降になった申請は、
// 許可が降りているので、申請一覧の審査中（申請済・LINE報告済・通知書到着）から
// 「許可済」（在留カード受け取り待ち）に進める（2026-12-11）。
//
// どの申請を進めるか:
//   ・メールに紐づいた申請（matchedApplicationId）が審査中なら、その申請
//   ・紐づいた申請が無ければ、メールに紐づいた外国人の審査中の申請が1つだけのとき、その申請
//   ・すでに許可済・在留カード受領・取下げ・申請前の申請は触らない

import { statusRank } from "@/lib/immigration-mail-table";

export const IN_REVIEW_APPLICATION_STATUSES = ["申請済", "LINE報告済", "通知書到着"] as const;

export interface MailApprovalRow {
  applicationId: string | null;
  workerId: string | null;
  status: string; // 一覧に出ている状態（手で直した状態を含む）
  applicant?: string;
}
export interface MailApprovalApp {
  id: string;
  workerId: string | null;
  status: string;
  approved: boolean;
}

// 「納付待ち」以降か（納付待ち・入金済・受領待ち・完了）
export function isPastExamination(status: string): boolean {
  return statusRank(status) >= statusRank("納付待ち");
}

const inReview = (a: MailApprovalApp) =>
  !a.approved && (IN_REVIEW_APPLICATION_STATUSES as readonly string[]).includes(a.status);

// 許可済に進める申請（重複なし）
export function mailApprovalTargets(rows: MailApprovalRow[], apps: MailApprovalApp[]): { app: MailApprovalApp; applicant: string }[] {
  const out: { app: MailApprovalApp; applicant: string }[] = [];
  for (const r of rows) {
    if (!isPastExamination(r.status)) continue;
    let app: MailApprovalApp | undefined;
    if (r.applicationId) {
      app = apps.find((a) => a.id === r.applicationId);
      // 紐づいた申請がもう許可済などなら、何もしない（別の申請を探さない）
      if (app && !inReview(app)) continue;
    }
    if (!app && r.workerId) {
      const list = apps.filter((a) => a.workerId === r.workerId && inReview(a));
      if (list.length === 1) app = list[0];
    }
    if (!app || !inReview(app) || out.some((x) => x.app.id === app.id)) continue;
    out.push({ app, applicant: r.applicant ?? "" });
  }
  return out;
}

// 本人が入管へ提出する届出（参考様式1の4・1の5）の進み具合。
// 届出者は外国人本人なので、弊社の作業は「本人に案内した」時点で完了とする。
// 本人の代わりに弊社で投函したときは投函日も残し、それも完了とする（0248）。

export const SELF_FILING_MIGRATION = "0248_self_filing_notices.sql";

export interface SelfFilingDates {
  signRequestedOn?: string | null; // 本人に署名を頼んだ日（1の5）
  guidedOn?: string | null; // 本人に案内した日
  postedOn?: string | null; // 弊社で投函した日
}

export type SelfFilingStage = "準備中" | "署名依頼中" | "完了";

export interface SelfFilingState {
  stage: SelfFilingStage;
  done: boolean;
  label: string; // 画面に出すひとこと
}

// "2026-12-18" → "2026/12/18"
const slash = (d: string) => d.replaceAll("-", "/");

export function selfFilingState(d: SelfFilingDates): SelfFilingState {
  const posted = (d.postedOn ?? "").trim();
  const guided = (d.guidedOn ?? "").trim();
  const sign = (d.signRequestedOn ?? "").trim();
  if (posted) {
    return {
      stage: "完了",
      done: true,
      label: `完了（弊社で投函 ${slash(posted)}${guided ? `・本人に案内 ${slash(guided)}` : ""}）`,
    };
  }
  if (guided) return { stage: "完了", done: true, label: `完了（本人に案内済み ${slash(guided)}）` };
  if (sign) return { stage: "署名依頼中", done: false, label: `署名依頼中（${slash(sign)}〜）` };
  return { stage: "準備中", done: false, label: "未案内" };
}

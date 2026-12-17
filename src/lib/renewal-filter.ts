import type { Application, ApplicationStatus } from "@/types/application";

// 申請の流れの途中の状態。
// 申請済〜通知書到着＝審査中、許可済＝在留カード受け取り待ち。
// この間の外国人は、いま申請準備をする段階ではないため対象から除外する。
// 在留カード受領まで進む（または取下げる）と、次の更新の準備対象に戻る。
export const UNDER_REVIEW_STATUSES: ApplicationStatus[] = [
  "申請済",
  "LINE報告済",
  "通知書到着",
  "許可済",
];

// 入管で審査中（申請済〜通知書到着で、まだ許可にも取下げにもなっていない）の申請。
// 外国人管理の一覧に青い「審査中」のバッジを出すのに使う（許可済＝在留カード受け取り待ちは含めない）
export function isInReviewApplication(a: Pick<Application, "status" | "approved" | "withdrawnOn">): boolean {
  return (
    (a.status === "申請済" || a.status === "LINE報告済" || a.status === "通知書到着") &&
    !a.approved &&
    !a.withdrawnOn
  );
}

// 申請のあとに在留の許可（外国人詳細の許可年月日）が記録されているか。
// 申請の状態を「許可済」に進め忘れていても、許可年月日が申請日以降なら審査は終わっている
export function reviewSettledByPermit(
  a: Pick<Application, "applicationDate">,
  permitDate: string | null | undefined,
): boolean {
  const p = (permitDate ?? "").trim();
  const d = (a.applicationDate ?? "").trim();
  return !!p && !!d && p >= d;
}

// 入管で審査中の申請を持つ外国人IDの一覧。
// workers を渡すと、申請日以降の許可年月日が記録されている人（審査が終わっている人）は除く
export function inReviewWorkerIds(
  applications: Application[],
  workers?: { id: string; residence_permit_date?: string | null }[],
): string[] {
  const permit = new Map((workers ?? []).map((w) => [w.id, w.residence_permit_date ?? null]));
  return [
    ...new Set(
      applications
        .filter((a) => a.workerId && isInReviewApplication(a) && !reviewSettledByPermit(a, permit.get(a.workerId)))
        .map((a) => a.workerId as string),
    ),
  ];
}

// 申請の流れの途中（審査中・在留カード受け取り待ち）の申請を持つ外国人IDの一覧。
// workers を渡すと、取下げた申請と、申請日以降の許可年月日が外国人詳細に記録されている申請
// （許可がおりて新しい在留カードの内容を入れ終わっている＝申請の状態を進め忘れているだけ）は除く
export function underReviewWorkerIds(
  applications: Application[],
  workers?: { id: string; residence_permit_date?: string | null }[],
): string[] {
  return [
    ...new Set(stuckApplications(applications, workers).map((a) => a.workerId as string)),
  ];
}

// underReviewWorkerIds が「申請の途中」とみなしている申請そのもの（理由の表示に使う）
export function stuckApplications(
  applications: Application[],
  workers?: { id: string; residence_permit_date?: string | null }[],
): Application[] {
  const permit = workers ? new Map(workers.map((w) => [w.id, w.residence_permit_date ?? null])) : null;
  return applications.filter(
    (a) =>
      a.workerId &&
      UNDER_REVIEW_STATUSES.includes(a.status) &&
      (!permit || (!a.withdrawnOn && !reviewSettledByPermit(a, permit.get(a.workerId)))),
  );
}

// つなぎのビザ（特定技能への移行・更新を待つあいだの特定活動。移行準備・以降準備など）か。
// このビザの許可がおりた人は、前の「審査中」の文字が残っていてもバッジを出さないのに使う
export function isBridgeVisa(residenceStatus: string | null | undefined): boolean {
  const s = (residenceStatus ?? "").normalize("NFKC");
  return s.includes("特定活動") && s.includes("準備");
}

// 青い「審査中」のバッジを出すか（外国人管理の一覧のカードと、外国人詳細の見出しで同じ判定）。
//  ・入管で審査中の申請がある
//  ・在留更新の状況が「審査中」
//  ・只今の状況（経過メモ。未入力なら自動表示の文）に「審査中」と書いてある
// ただし、特定活動（移行準備など）の許可がおりている人には、文字の「審査中」ではバッジを出さない。
// つなぎのビザの許可を記録したあとも、前に入れた「在留更新の状況」や「只今の状況」の
// 「審査中」が残ってバッジが点きつづけることがあるため。
// 入管で審査中の申請が登録されているときは、これまでどおり出す
export function isWorkerInReview(
  worker: {
    residence_status?: string | null;
    residence_permit_date?: string | null;
    residence_renewal_status?: string | null;
    current_situation?: string | null;
  },
  situationShown: string, // 画面に出ている只今の状況（入力があればそれ、無ければ自動表示の文）
  hasInReviewApplication: boolean, // 入管で審査中の申請があるか
  // いちばん新しい申請。許可済・在留カード受領で、その申請日以降の許可年月日があれば（または許可年月日が未登録なら）
  // 審査は終わっているので、前に入れた「審査中」の文字ではバッジを出さない
  latest?: { status: string; applicationDate?: string | null } | null,
): boolean {
  return inReviewReason(worker, situationShown, hasInReviewApplication, latest) !== null;
}

// 「審査中」と判定する理由（審査中でなければ null）。判定は isWorkerInReview と同じ。
// 外国人詳細で「なぜ在籍中にしていないか」を出すのに使う
export function inReviewReason(
  worker: {
    residence_status?: string | null;
    residence_permit_date?: string | null;
    residence_renewal_status?: string | null;
    current_situation?: string | null;
  },
  situationShown: string,
  hasInReviewApplication: boolean,
  latest?: { status: string; applicationDate?: string | null } | null,
): string | null {
  if (hasInReviewApplication) return "入管申請の記録に審査中（申請済・LINE報告済・通知書到着）の申請があります";
  if (isBridgeVisa(worker.residence_status)) return null;
  if (latest && (latest.status === "許可済" || latest.status === "在留カード受領")) {
    const p = (worker.residence_permit_date ?? "").trim();
    const d = (latest.applicationDate ?? "").trim();
    if (!p || !d || p >= d) return null;
  }
  if (worker.residence_renewal_status === "審査中") return "在留更新の対応状況が「審査中」になっています";
  const situation = situationShown || worker.current_situation || "";
  if (/審査中/.test(situation)) return `只今の状況が「${situation}」になっています`;
  return null;
}

// 外国人詳細の見出しに青い「審査中」を出すか（その人の申請の一覧から判定する）
export function workerShowsInReview(
  worker: {
    residence_status?: string | null;
    residence_permit_date?: string | null;
    residence_renewal_status?: string | null;
    current_situation?: string | null;
  },
  situationShown: string,
  applications: Pick<Application, "status" | "approved" | "withdrawnOn" | "applicationDate">[], // 申請日の新しい順
): boolean {
  return isWorkerInReview(
    worker,
    situationShown,
    applications.some((a) => isInReviewApplication(a) && !reviewSettledByPermit(a, worker.residence_permit_date)),
    applications[0] ?? null,
  );
}

// 外国人詳細の「審査中」の理由（workerShowsInReview と同じ判定。審査中でなければ null）
export function workerInReviewReason(
  worker: {
    residence_status?: string | null;
    residence_permit_date?: string | null;
    residence_renewal_status?: string | null;
    current_situation?: string | null;
  },
  situationShown: string,
  applications: Pick<Application, "status" | "approved" | "withdrawnOn" | "applicationDate">[], // 申請日の新しい順
): string | null {
  return inReviewReason(
    worker,
    situationShown,
    applications.some((a) => isInReviewApplication(a) && !reviewSettledByPermit(a, worker.residence_permit_date)),
    applications[0] ?? null,
  );
}

// 外国人ごとのいちばん新しい申請（只今の状況の自動表示に使う）。
// 申請の一覧は申請日の新しい順なので、最初に出てきたものがその人の最新
export function latestApplicationByWorker(
  applications: Pick<Application, "workerId" | "status" | "applicationContent" | "applicationDate">[],
): Record<string, { status: string; applicationContent: string; applicationDate: string }> {
  const out: Record<string, { status: string; applicationContent: string; applicationDate: string }> = {};
  for (const a of applications) {
    if (!a.workerId || out[a.workerId]) continue;
    out[a.workerId] = { status: a.status, applicationContent: a.applicationContent ?? "", applicationDate: a.applicationDate ?? "" };
  }
  return out;
}

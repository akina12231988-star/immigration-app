import type { Application } from "@/types/application";
import type { WorkerWithOrg } from "@/lib/supabase/queries/workers";
import { isResidenceRenewalTarget } from "@/lib/worker-alerts";
import { underReviewWorkerIds } from "@/lib/renewal-filter";

// 申請準備の所属機関（転職先）が入っていればその名称、無ければ現在の所属機関の名称
function prepOrgName(
  w: WorkerWithOrg,
  orgNameById?: Map<string, string>,
): string | null {
  const prepOrgId = w.application_prep_organization_id;
  if (prepOrgId) return orgNameById?.get(prepOrgId) ?? w.organizations?.name ?? null;
  return w.organizations?.name ?? null;
}

// 申請一覧の「申請前＜入管提出！！＞」に出る人かどうか。
// 「準備中」にしていても、更新の人は在留期限の4か月前になるまでは出ない
// （「新規で申請書類準備」にした人は在留期限に関係なく出る）。
export function isPrepListTarget(
  w: Pick<
    WorkerWithOrg,
    "status" | "residence_expiry_date" | "residence_renewal_status" | "application_prep_kind"
  >,
  today: string,
): boolean {
  if (w.residence_renewal_status !== "準備中") return false;
  return w.application_prep_kind === "新規"
    ? w.status !== "退職" && w.status !== "キャンセル"
    : isResidenceRenewalTarget(w, today);
}

// 擬似行のIDに付ける接頭辞。実在の申請レコードと区別するために使う
const PLACEHOLDER_PREFIX = "renewal-placeholder-";

export function isRenewalPlaceholder(app: Application): boolean {
  return app.id.startsWith(PLACEHOLDER_PREFIX);
}

// 申請準備で「準備中」にした外国人を、申請一覧に「申請前＜入管提出！！＞」として
// 表示するための擬似行を作る。実際に申請したら申請登録（/applications/new）で
// 実レコードを作成し、審査中になった時点で擬似行は消える。
// 「新規で申請書類準備」の人は在留期限に関係なく、「更新」の人は4か月前から対象。
// orgNameById: 申請準備の所属機関（転職先）の名称を引くための機関マスタ。
// 渡さない場合は現在の所属機関の名称をそのまま使う。
// submitReady: TODOが「入管へ申請！！」で申請登録がまだの人（lib/submit-ready.ts）。
// 在留期限・対応状況に関係なく出す。
export function buildRenewalPlaceholders(
  workers: WorkerWithOrg[],
  applications: Application[],
  today: string,
  orgNameById?: Map<string, string>,
  submitReady: Set<string> = new Set(),
): Application[] {
  const underReview = new Set(underReviewWorkerIds(applications));
  // 取下げた申請・許可年月日が記録済みの申請（状態の進め忘れ）を除いた、本当に申請の途中の人
  const reallyUnderReview = new Set(underReviewWorkerIds(applications, workers));
  // 実レコードとして「申請前」を登録済みの外国人は擬似行を出さない（二重表示防止）
  const hasPreApplication = new Set(
    applications
      .filter((a) => a.workerId && a.status === "申請前")
      .map((a) => a.workerId as string),
  );

  return workers
    .filter((w) => {
      if (hasPreApplication.has(w.id)) return false;
      if (submitReady.has(w.id)) return !reallyUnderReview.has(w.id);
      return isPrepListTarget(w, today) && !underReview.has(w.id);
    })
    .sort((a, b) => (a.residence_expiry_date ?? "").localeCompare(b.residence_expiry_date ?? ""))
    .map((w) => ({
      id: `${PLACEHOLDER_PREFIX}${w.id}`,
      workerId: w.id,
      workerName: w.name,
      workerRenewalStatus: w.residence_renewal_status,
      // 転職の準備で「申請準備の所属機関」を入れていれば、そちらを所属機関として出す
      organizationId: w.application_prep_organization_id ?? w.current_organization_id ?? null,
      organizationName: prepOrgName(w, orgNameById),
      name: w.name,
      applicationDate: "",
      applicationNumber: "",
      applicationContent: "",
      method: "窓口",
      emailLink: "",
      residenceExpiryAtApply: w.residence_expiry_date ?? undefined,
      isSelfApply: false,
      reportOrgHonorific: "御中",
      approvalReported: false,
      lineReported: false,
      notionSynced: false,
      approved: false,
      status: "申請前",
      assignee: "",
      createdAt: "",
      updatedAt: "",
    }));
}

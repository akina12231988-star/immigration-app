"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  FileClock,
  MessageCircleWarning,
  Hourglass,
  CreditCard,
  ChevronRight,
  Users,
  Building2,
  ShieldCheck,
  Briefcase,
  ClipboardList,
  MailWarning,
  PencilLine,
  ShieldAlert,
  UserCheck,
  TriangleAlert,
  DatabaseBackup,
  KeyRound,
  IdCard,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { getAppSetting } from "@/lib/supabase/queries/app-settings";
import {
  AGENT_CERT_RENEWAL_URL,
  agentCertAlerts,
  CUSTODIAN_SETTING_KEY,
  mergeSupportOrgLists,
  type SupportOrgAgent,
} from "@/lib/custody";
import { formatYmdJa } from "@/lib/support-plan-dates";
import { OnboardingPendingAlert } from "@/components/OnboardingPendingAlert";
import { exemptDueRows, type ExemptWaitRow } from "@/lib/nenkin-exempt";
import { prepDetailHref } from "@/lib/application-prep";
import { listExemptWaitRows } from "@/lib/supabase/queries/nenkin-exempt";
import { AlertSection } from "@/components/dashboard/AlertSection";
import { UpdatesBanner } from "@/components/UpdatesBanner";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { countPrePrepApplications, getDashboardStats } from "@/lib/application-stats";
import { isExpiryAlert, todayStr } from "@/lib/application-alerts";
import { useApplications } from "@/lib/application-store";
import { buildRenewalPlaceholders } from "@/lib/renewal-placeholders";
import { isSswInsuranceRenewalTarget, remainingLabel } from "@/lib/worker-alerts";
import {
  isSswInsuranceCandidate,
  isSswTodoInProgress,
  sswTodosByWorker,
} from "@/lib/ssw-insurance";
import { listTodos, listTodoStatusOptions, type TodoRow } from "@/lib/supabase/queries/todos";
import { examResultChecks, type TodoStatusOption } from "@/lib/todo";
import { formatDateSlash, isStartDateCorrectionNeeded } from "@/lib/onboarding";
import { listWorkersWithOrg, type WorkerWithOrg } from "@/lib/supabase/queries/workers";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { orgStaffLabel } from "@/lib/organization-intake";
import { listEmployees } from "@/lib/supabase/queries/employees";
import {
  SUPPORT_MANAGER_MIN_YEARS,
  buildEmployeeRoles,
  serviceLabel,
  summarizeOrganizations,
  summarizeSupportSystem,
} from "@/lib/support-system";
import { createClient } from "@/lib/supabase/client";
import type { Employee, Organization } from "@/types/db";

const STAT_CARDS = [
  {
    key: "prePrepCount",
    view: "pre-prep",
    label: "申請前＜入管提出！！＞件数",
    icon: FileClock,
    accent: "text-status-before-fg bg-status-before-bg",
  },
  {
    key: "onlineNumberCount",
    view: "online-number",
    label: "オンライン申請・申請受付番号入力へ",
    icon: MailWarning,
    accent: "text-seal bg-seal/10",
  },
  {
    key: "unreportedCount",
    view: "unreported",
    label: "LINE未報告件数",
    icon: MessageCircleWarning,
    accent: "text-seal bg-seal/10",
  },
  {
    key: "waitingNoticeCount",
    view: "waiting-notice",
    label: "現在審査中件数",
    icon: Hourglass,
    accent: "text-status-notice-fg bg-status-notice-bg",
  },
  {
    key: "approvedCount",
    view: "approved",
    label: "在留カード受取待ち件数",
    icon: CreditCard,
    accent: "text-status-approved-fg bg-status-approved-bg",
  },
] as const;

export default function DashboardPage() {
  const { applications } = useApplications();

  // 在留更新で「準備中」の外国人（申請前＜入管提出！！＞の擬似行の件数に使う）
  const [renewalWorkers, setRenewalWorkers] = useState<WorkerWithOrg[]>([]);
  useEffect(() => {
    let cancelled = false;
    listWorkersWithOrg(createClient())
      .then((ws) => {
        if (!cancelled) setRenewalWorkers(ws);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 支援体制（支援責任者に該当できる従業員・支援担当者の不足）の判定用
  const [employees, setEmployees] = useState<Employee[]>([]);
  useEffect(() => {
    let cancelled = false;
    listEmployees(createClient())
      .then((es) => {
        if (!cancelled) setEmployees(es);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 申請取次者（登録支援機関の情報）。届出済証明書の有効期限の2か月前から更新手続きを知らせる
  const [agents, setAgents] = useState<SupportOrgAgent[]>([]);
  useEffect(() => {
    let cancelled = false;
    getAppSetting<Record<string, unknown>>(createClient(), CUSTODIAN_SETTING_KEY)
      .then((v) => {
        if (!cancelled) setAgents(mergeSupportOrgLists(v).agents);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 所属機関ごとの支援責任者・支援担当者を表示するための機関マスタ
  const [orgs, setOrgs] = useState<Organization[]>([]);
  useEffect(() => {
    let cancelled = false;
    listOrganizations(createClient())
      .then((os) => {
        if (!cancelled) setOrgs(os);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  // 機関IDから支援責任者・支援担当者の表示（例: 市原　彩奈（責）・田上　夏季（担））。未設定は ''
  const staffForOrg = (orgId: string | null | undefined) =>
    orgId ? orgStaffLabel(orgById.get(orgId)?.intake) : "";

  // 入社書類メールの送信記録（雇用開始日の訂正検知に使う）
  const [onbRecords, setOnbRecords] = useState<
    { worker_id: string; employment_start_on: string | null; mail_sent_on: string | null }[]
  >([]);
  useEffect(() => {
    let cancelled = false;
    void createClient()
      .from("onboarding_records")
      .select("worker_id, employment_start_on, mail_sent_on")
      .then(({ data }) => {
        if (!cancelled && data) setOnbRecords(data as typeof onbRecords);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const onbRecordByWorker = new Map(onbRecords.map((r) => [r.worker_id, r]));

  // ④在留期限アラート: 申請時点の在留期限から1か月経過・未受取
  const today = todayStr();
  const expiryAlerts = applications.filter((a) => isExpiryAlert(a, today));
  const agentAlerts = agentCertAlerts(agents, today);

  // 入社書類メールの訂正アラート: 初回送信後に雇用開始日が変わった外国人
  const correctionAlerts = renewalWorkers
    .map((w) => ({ w, r: onbRecordByWorker.get(w.id) }))
    .filter(({ w, r }) =>
      r
        ? isStartDateCorrectionNeeded({
            recordStartOn: r.employment_start_on,
            workerStartOn: w.employment_start_on,
            mailSentOn: r.mail_sent_on,
          })
        : false,
    );

  // 特定技能総合保険の加入手続きのTODO（申込手続中の人をアラートから外すために見る）
  const [sswTodos, setSswTodos] = useState<TodoRow[]>([]);
  const [todoOptions, setTodoOptions] = useState<TodoStatusOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    Promise.all([listTodos(supabase), listTodoStatusOptions(supabase)])
      .then(([ts, opts]) => {
        if (cancelled) return;
        setSswTodos(ts);
        setTodoOptions(opts);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const sswTodosOf = sswTodosByWorker(sswTodos, todoOptions);

  // 年金免除の結果待ち: 手続きから2か月たち、年金記録を発行し直す時期になった人
  const [exemptRows, setExemptRows] = useState<ExemptWaitRow[]>([]);
  useEffect(() => {
    let cancelled = false;
    listExemptWaitRows(createClient())
      .then((rows) => {
        if (!cancelled) setExemptRows(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const exemptAlerts = exemptDueRows(exemptRows, today).flatMap((r) => {
    const w = renewalWorkers.find((x) => x.id === r.worker_id);
    return w && w.status !== "帰国" && w.status !== "キャンセル" ? [{ ...r, w }] : [];
  });

  // 試験結果の確認: 試験日を過ぎたのに合否（合格／不合格）が未確認の申込
  const examChecks = examResultChecks(sswTodos, today);

  // 特定技能総合保険の期限アラート: 有効期限まで1か月以内（または超過）の外国人。
  // 所属機関が外国人負担で本人が自己負担加入を希望していない場合（未加入）は対象外。
  // 加入手続きのTODOが「申込手続中」の人は出さない（前の加入のTODOが完了の人は出す）
  const insuranceAlerts = renewalWorkers.filter((w) => {
    // まだ入社前（申請準備中・支援開始前）の人は保険に入らないので出さない
    if (!isSswInsuranceCandidate(w)) return false;
    if (!isSswInsuranceRenewalTarget(w, today)) return false;
    if (isSswTodoInProgress(sswTodosOf.get(w.id)?.join)) return false;
    const burden =
      (w.current_organization_id
        ? orgById.get(w.current_organization_id)?.intake?.ssw_insurance_burden
        : "") ?? "";
    return burden !== "外国人負担" || w.ssw_insurance_self_join;
  });

  // 支援体制（令和9年4月1日施行の省令改正）: 支援責任者になれる従業員・支援担当者の不足
  const orgSupportSummaries = summarizeOrganizations(orgs, renewalWorkers);
  const supportRoles = buildEmployeeRoles(employees, orgSupportSummaries, today);
  const managerCandidates = supportRoles.filter((r) => r.suggestManager);
  const supportSummary = summarizeSupportSystem(supportRoles, orgSupportSummaries);

  // 申請前＜入管提出！！＞: 実レコード＋在留更新準備中の擬似行（申請一覧のタブと同じ件数）
  const prePrepCount =
    countPrePrepApplications(applications) +
    buildRenewalPlaceholders(renewalWorkers, applications, today).length;
  const stats = { ...getDashboardStats(applications), prePrepCount };

  // ⑨募集中の求人件数
  const [openPostings, setOpenPostings] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    void createClient()
      .from("job_postings")
      .select("id", { count: "exact", head: true })
      .eq("status", "募集中")
      .then(({ count }) => {
        if (!cancelled) setOpenPostings(count ?? 0);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ⑬通知機能: LINE報告未実施・通知書未登録・在留カード未受領をアプリ内で可視化
  const needsAttention = applications
    .filter(
      (a) =>
        a.status !== "在留カード受領" &&
        a.status !== "申請前" &&
        a.status !== "取下げ"
    )
    .filter(
      (a) => !a.lineReported || a.status === "通知書到着" || a.status === "許可済"
    );

  return (
    <div className="-mx-4 -mt-4 lg:-mx-8 lg:-mt-6">
      <AppHeader title="ダッシュボード" />
      <div className="space-y-6 px-4 pt-5">
        {/* 申請取次者の届出済証明書: 有効期限の2か月前から更新手続きを知らせる */}
        {agentAlerts.length > 0 && (
          <AlertSection
            id="agent-cert"
            icon={<IdCard size={18} />}
            title="申請取次の届出済証明書の更新"
            count={agentAlerts.length}
            lead="申請取次者の届出済証明書の有効期限まで2か月を切りました。更新手続きをしてください。更新したら、登録支援機関の画面で新しい有効期限に直してください。"
            defaultOpen
          >
            <div className="space-y-1.5">
              {agentAlerts.map((a) => (
                <div key={`${a.name}-${a.certNo}`} className="rounded-lg bg-surface px-3 py-2 text-sm">
                  <span className="font-bold">{a.name || "氏名未記入"}</span>
                  <span className="ml-2 text-xs text-muted">
                    有効期限 {formatYmdJa(a.certExpiry)}（{a.days < 0 ? `${-a.days}日過ぎています` : a.days === 0 ? "今日まで" : `あと${a.days}日`}）
                  </span>
                  <span className="ml-2 text-xs font-bold text-seal">更新手続きをしてください。</span>
                </div>
              ))}
              <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold">
                <a href={AGENT_CERT_RENEWAL_URL} target="_blank" rel="noopener noreferrer" className="text-brand underline">
                  更新の手続き（出入国在留管理庁）を開く →
                </a>
                <Link href="/support-org" className="text-brand underline">
                  登録支援機関の画面で有効期限を直す →
                </Link>
              </div>
            </div>
          </AlertSection>
        )}

        {/* 試験結果の確認: 試験日を過ぎたら、合格か不合格かを入れてもらう */}
        {examChecks.length > 0 && (
          <AlertSection
            id="exam-results"
            icon={<PencilLine size={18} />}
            title="試験結果の確認"
            count={examChecks.length}
            lead="試験日を過ぎたのに、合格か不合格かがまだ入っていない申込です。試験の申込の画面で「編集」から合否を入れてください。不合格なら、そのまま次の申込を足せます。"
          >
            <div className="space-y-1.5">
              {examChecks.map((c) => (
                <Link
                  key={`${c.todoId}-${c.no}`}
                  href="/todos/exams"
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">
                      {c.workerName || "外国人未設定"}
                      <span className="ml-1.5 text-xs font-normal text-muted">{c.title}</span>
                    </span>
                    <span className="block text-xs text-muted">
                      {c.todoNo} ／ {c.no}回目 ／ 試験日 {c.examDate}
                    </span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-muted" />
                </Link>
              ))}
            </div>
          </AlertSection>
        )}

        {/* 年金免除の結果が出る時期: 年金記録を発行し直す */}
        {exemptAlerts.length > 0 && (
          <AlertSection
            id="nenkin-exempt"
            icon={<Hourglass size={18} />}
            title="年金免除の結果が出る時期です"
            count={exemptAlerts.length}
            lead="年金免除の手続きから2か月たちました。結果を確認して、年金記録を発行し直してください。申請準備の年金記録で「年金記録の再発行を依頼する」を押すと、ここから消えます。"
          >
            <div className="space-y-1.5">
              {exemptAlerts.map(({ w, ...r }) => (
                <Link
                  key={w.id}
                  href={prepDetailHref(w.id)}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{w.name}</span>
                    <span className="block truncate text-xs text-muted">
                      {w.organizations?.name ?? ""} 免除の手続き {formatDateSlash(r.date_on ?? "")} ／ 結果の目安{" "}
                      {formatDateSlash(r.info.resultOn)}
                      {r.info.days < 0 && `（${-r.info.days}日過ぎています）`}
                    </span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-seal" />
                </Link>
              ))}
            </div>
          </AlertSection>
        )}

        {expiryAlerts.length > 0 && (
          <AlertSection
            id="expiry"
            icon={<TriangleAlert size={18} />}
            title="在留期限アラート"
            count={expiryAlerts.length}
            lead="申請時点の在留期限から1か月が経過し、まだ受取処理が済んでいない申請です。"
          >
              <div className="space-y-1.5">
                {expiryAlerts.map((a) => (
                  <Link
                    key={a.id}
                    href={`/applications/${a.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{a.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {a.organizationName ?? ""} 在留期限 {a.residenceExpiryAtApply}
                        {staffForOrg(a.organizationId) && ` ・担当 ${staffForOrg(a.organizationId)}`}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-seal" />
                  </Link>
                ))}
              </div>
          </AlertSection>
        )}

        {insuranceAlerts.length > 0 && (
          <AlertSection
            id="insurance"
            icon={<ShieldAlert size={18} />}
            title="特定技能総合保険 期限アラート"
            count={insuranceAlerts.length}
            lead="特定技能総合保険の有効期限まで1か月を切った（または期限切れの）外国人です。更新手続きをしてください。加入手続きのTODOを進めている人（申込手続中）はここには出ません。"
          >
              {/* 未加入の人・解約手続きも含めた管理はTODOの「特定技能総合保険」で行う */}
              <Link
                href="/todos/ssw-insurance"
                className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-brand/40 bg-surface px-3 py-2 text-sm font-bold text-brand"
              >
                特定技能総合保険の一覧を開く（未加入・加入手続き・解約手続き）
                <ChevronRight size={16} className="shrink-0" />
              </Link>
              <div className="space-y-1.5">
                {insuranceAlerts.map((w) => (
                  <Link
                    key={w.id}
                    href={`/workers/${w.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{w.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {w.organizations?.name ?? ""} 有効期限 {w.ssw_insurance_expiry_date}
                        {w.ssw_insurance_expiry_date &&
                          `（${remainingLabel(w.ssw_insurance_expiry_date, today)}）`}
                        {staffForOrg(w.current_organization_id) &&
                          ` ・担当 ${staffForOrg(w.current_organization_id)}`}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-seal" />
                  </Link>
                ))}
              </div>
          </AlertSection>
        )}

        {/* 支援体制: 人数の不足（令和9年4月1日施行の要件） */}
        {(supportSummary.managerShortage > 0 ||
          supportSummary.staffShortage > 0 ||
          supportSummary.understaffedOrgs.length > 0) && (
          <AlertSection
            id="support"
            icon={<ShieldAlert size={18} />}
            title="支援体制の人数が不足しています"
            lead={`委託 ${supportSummary.orgCount}社には支援責任者 ${supportSummary.requiredManagers}名（現在 ${supportSummary.currentManagers}名）、1号特定技能外国人 ${supportSummary.workerCount}名には支援担当者 ${supportSummary.requiredStaff}名（現在 ${supportSummary.currentStaff}名）が必要です。`}
          >
              {supportSummary.understaffedOrgs.length > 0 && (
                <div className="mb-2 space-y-1">
                  {supportSummary.understaffedOrgs.map((org) => (
                    <Link
                      key={org.organizationId}
                      href={`/organizations/${org.organizationId}`}
                      className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold">
                          {org.organizationName}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          1号 {org.workerCount}名 ／ 支援担当者 {org.staff.length}／
                          {org.requiredStaff}名
                          {org.managerMissing && "・支援責任者 未選任"}
                          {org.staffMissing && "・支援担当者 未選任"}
                        </span>
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-seal" />
                    </Link>
                  ))}
                </div>
              )}
              <Link
                href="/support-org"
                className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2 text-sm font-bold"
              >
                支援体制を確認する
                <ChevronRight size={16} className="shrink-0 text-seal" />
              </Link>
          </AlertSection>
        )}

        {/* 支援体制: 支援責任者に該当できる従業員 */}
        {managerCandidates.length > 0 && (
          <AlertSection
            id="manager-candidates"
            tone="brand"
            icon={<UserCheck size={18} />}
            title="支援責任者に該当できます"
            count={managerCandidates.length}
            lead={`入社から${SUPPORT_MANAGER_MIN_YEARS}年以上経過した常勤の従業員です。所属機関の「支援責任者」に選任できます。`}
          >
              <div className="space-y-1.5">
                {managerCandidates.map((role) => (
                  <Link
                    key={role.employee.id}
                    href="/support-org"
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{role.employee.name}</span>
                      <span className="block truncate text-xs text-muted">
                        勤続 {serviceLabel(role.employee.joined_on, today)}
                        {role.employee.office && ` ・${role.employee.office}`}
                        {role.isStaff && " ・現在は支援担当者"}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-brand" />
                  </Link>
                ))}
              </div>
          </AlertSection>
        )}

        {/* 入社書類メールの訂正アラート: 送信後に雇用開始日が変わった外国人 */}
        {correctionAlerts.length > 0 && (
          <AlertSection
            id="onboarding-correction"
            icon={<MailWarning size={18} />}
            title="入社書類の訂正が必要"
            count={correctionAlerts.length}
            lead="入社書類メールを送った後に雇用開始日が変わった外国人です。訂正版（雇用条件書・労働者名簿など）を送ってください。"
          >
              <div className="space-y-1.5">
                {correctionAlerts.map(({ w, r }) => (
                  <Link
                    key={w.id}
                    href={`/onboarding?worker=${w.id}`}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface px-3 py-2"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold">{w.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {w.organizations?.name ?? ""} 雇用開始日{" "}
                        {formatDateSlash(r?.employment_start_on ?? null)} →{" "}
                        {formatDateSlash(w.employment_start_on)}
                      </span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-seal" />
                  </Link>
                ))}
              </div>
          </AlertSection>
        )}

        {/* 新しく追加した機能のお知らせ（未読があるときだけ出る） */}
        <UpdatesBanner />

        {/* 入社書類の後送待ちアラート */}
        <OnboardingPendingAlert />

        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {STAT_CARDS.map(({ key, view, label, icon: Icon, accent }) => (
            <Link key={key} href={`/applications?view=${view}`}>
              <Card className="h-full p-4 transition hover:border-brand active:scale-[0.98]">
                <div
                  className={`mb-2 flex h-9 w-9 items-center justify-center rounded-lg ${accent}`}
                >
                  <Icon size={20} />
                </div>
                <p className="text-2xl font-black tabular-nums">
                  {stats[key]}
                  <span className="ml-0.5 text-sm font-bold text-muted">件</span>
                </p>
                <p className="text-xs font-medium text-muted">{label}</p>
              </Card>
            </Link>
          ))}
        </section>

        {needsAttention.length > 0 && (
          <section>
            <h2 className="mb-2 text-sm font-bold text-muted">
              対応が必要な案件
            </h2>
            <Card className="divide-y divide-border overflow-hidden">
              {needsAttention.map((a) => (
                <Link
                  key={a.id}
                  href={`/applications/${a.id}`}
                  className="flex items-center gap-3 p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{a.name}</p>
                    <p className="truncate text-xs text-muted">
                      {a.applicationContent}
                      {staffForOrg(a.organizationId) && ` ・担当 ${staffForOrg(a.organizationId)}`}
                    </p>
                  </div>
                  {!a.lineReported && (
                    <span className="rounded-full bg-seal/10 px-2 py-1 text-[11px] font-bold text-seal">
                      未報告
                    </span>
                  )}
                  {a.status === "通知書到着" && (
                    <span className="rounded-full bg-status-notice-bg px-2 py-1 text-[11px] font-bold text-status-notice-fg">
                      許可待ち
                    </span>
                  )}
                  {a.status === "許可済" && (
                    <span className="rounded-full bg-status-approved-bg px-2 py-1 text-[11px] font-bold text-status-approved-fg">
                      在留カード待ち
                    </span>
                  )}
                  <ChevronRight size={18} className="shrink-0 text-muted" />
                </Link>
              ))}
            </Card>
          </section>
        )}

        <section>
          <Card className="flex items-center gap-4 p-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <Briefcase size={24} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-muted">現在の求人件数（募集中）</p>
              <p className="text-2xl font-black tabular-nums">
                {openPostings ?? "—"}
                <span className="ml-0.5 text-sm font-bold text-muted">件</span>
              </p>
            </div>
            <Link
              href="/postings"
              className="shrink-0 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-brand-foreground"
            >
              詳細
            </Link>
          </Card>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-bold text-muted">特定技能・管理メニュー</h2>
          <Card className="divide-y divide-border overflow-hidden">
            {[
              { href: "/workers", label: "外国人管理", desc: "職歴・通算期間・支援状況", icon: Users },
              { href: "/postings", label: "求人管理簿", desc: "求人の記録・Facebook掲載用出力", icon: Briefcase },
              { href: "/jobs", label: "選考状況", desc: "選考中の応募を横断表示", icon: ClipboardList },
              { href: "/admin/organizations", label: "会社・機関マスタ", desc: "所属先の登録・編集", icon: Building2 },
              { href: "/admin/users", label: "職員・権限管理", desc: "招待・ロール設定（管理者のみ）", icon: ShieldCheck },
              { href: "/admin/backup", label: "バックアップ", desc: "全データをダウンロード（管理者のみ）", icon: DatabaseBackup },
              { href: "/account/password", label: "パスワードの変更", desc: "自分のログインパスワードを変える", icon: KeyRound },
            ].map(({ href, label, desc, icon: Icon }) => (
              <Link key={href} href={href} className="flex items-center gap-3 p-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
                  <Icon size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{label}</span>
                  <span className="block truncate text-xs text-muted">{desc}</span>
                </span>
                <ChevronRight size={18} className="shrink-0 text-muted" />
              </Link>
            ))}
          </Card>
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold text-muted">最近の申請</h2>
            <Link
              href="/applications"
              className="text-sm font-bold text-brand"
            >
              すべて見る
            </Link>
          </div>
          <Card className="divide-y divide-border overflow-hidden">
            {applications.slice(0, 3).map((a) => (
              <Link
                key={a.id}
                href={`/applications/${a.id}`}
                className="flex items-center gap-3 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{a.name}</p>
                  <p className="truncate text-xs text-muted">
                    申請日 {a.applicationDate}
                  </p>
                </div>
                <StatusBadge status={a.status} />
              </Link>
            ))}
          </Card>
        </section>
      </div>
    </div>
  );
}

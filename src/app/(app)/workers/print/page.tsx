import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/supabase/queries/profiles";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { getWorkerPhotoUrl, getWorkerLatestDocUrls, listWorkerDocs } from "../actions";
import { PrintClient, type PrintPeriod, type PrintWorker } from "./PrintClient";
import { buildPastPeriods, docPeriodDate, periodKeyFor } from "@/lib/worker-doc-periods";
import { mergedOrgPeriod, orgEmploymentDates, type OrgHistoryRow } from "@/lib/worker-org-dates";
import { normalizeOrgSearchText } from "@/lib/org-search";
import { printHistoryNote, printHistoryStartSource, type PrintHistoryNote } from "@/lib/print-history-note";
import { listVisaHistory } from "@/lib/supabase/queries/visa-history";
import {
  buildVisaHistory,
  visaHistoryForCurrentOrg,
  visaHistoryInPeriod,
  type VisaHistoryApplication,
  type VisaHistoryCard,
  type VisaHistoryRow,
} from "@/lib/visa-history";
import { normalizeOrgEmploymentStarts } from "@/lib/org-employment";
import {
  cardAsOf,
  grantAsOf,
  periodCardKey,
  type CardHistoryRecord,
  type GrantRecord,
  type PeriodCardInput,
} from "@/lib/worker-period-cards";
import { listWorkerPeriodCards } from "@/lib/supabase/queries/worker-period-cards";
import { todayStr } from "@/lib/application-alerts";
import {
  employmentStartInRange,
  printDateMode,
  printEmploymentStart,
} from "@/lib/worker-print-filter";
import type { WorkHistoryRow, Worker } from "@/types/db";

export const dynamic = "force-dynamic";

// 2つの日付のうち早いほう（片方が空ならもう片方）
function earliestDate(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

export default async function WorkersPrintPage({
  searchParams,
}: {
  searchParams: Promise<{
    org?: string;
    worker?: string;
    from?: string;
    to?: string;
    mode?: string;
    date?: string;
  }>;
}) {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const { org, worker: workerParam, from, to, mode, date } = await searchParams;
  const forCompany = mode === "company"; // 会社提出用（MessengerのQRを消す）
  const forList = mode === "list" || mode === "list-company"; // 一覧表
  const listForCompany = mode === "list-company"; // 会社提出用の一覧表（IDを出さない）
  // 期間で絞り込む日付。既定は在留許可日、date=leaving なら退職日、
  // date=employment ならその所属機関での雇用開始日（請求書作成の「当月雇用開始」の印刷）
  const dateMode = printDateMode(date);
  const byLeaving = dateMode === "leaving";
  const byEmployment = dateMode === "employment";
  const dateColumn = byLeaving ? "leaving_on" : "residence_permit_date";
  // 雇用開始日は所属機関別の記録（org_employment_starts）を優先するため、
  // DBの列では絞れない。取ってから手元で絞り込む
  const filterByEmployment = (rows: Worker[]): Worker[] =>
    rows
      .filter((w) => employmentStartInRange(w, org ?? "", from ?? "", to ?? ""))
      .sort((a, b) =>
        printEmploymentStart(a, org ?? "").localeCompare(printEmploymentStart(b, org ?? "")) ||
        a.name.localeCompare(b.name, "ja"),
      );
  const supabase = await createClient();
  const organizations = await listOrganizations(supabase);

  let workers: Worker[] = [];
  if (workerParam) {
    // 個人単位の印刷
    const { data } = await supabase.from("workers").select("*").eq("id", workerParam).maybeSingle();
    if (data) workers = [data as Worker];
  } else if (forList) {
    // 一覧表: 在留許可日または退職日の期間で絞り込み（所属機関は任意）。
    // 支援開始前の人は許可が下りておらず在留許可日が予定のため載せない
    let q = supabase.from("workers").select("*").neq("support", "支援開始前");
    if (org) q = q.eq("current_organization_id", org);
    if (!byEmployment && from) q = q.gte(dateColumn, from);
    if (!byEmployment && to) q = q.lte(dateColumn, to);
    const { data } = await q.order(dateColumn, { ascending: true });
    workers = (data as Worker[]) ?? [];
    if (byEmployment) workers = filterByEmployment(workers);
  } else if (org) {
    // 所属機関 AND 在留許可日または退職日の期間で絞り込み（1人1ページのシート）。
    // こちらも支援開始前の人は載せない（個人単位の印刷では本人を選んでいるので出せる）
    let q = supabase
      .from("workers")
      .select("*")
      .eq("current_organization_id", org)
      .neq("support", "支援開始前");
    if (!byEmployment && from) q = q.gte(dateColumn, from);
    if (!byEmployment && to) q = q.lte(dateColumn, to);
    const { data } = await q.order("name");
    workers = (data as Worker[]) ?? [];
    if (byEmployment) workers = filterByEmployment(workers);
  }

  // 表示する人の職歴（雇用開始日・退職日を、表示している所属機関のものにそろえるために使う）。
  // workers.leaving_on は最新の1件なので、そのままでは前の会社の退職日が出てしまう
  const workerIds = workers.map((w) => w.id);
  let historiesByWorker: Record<string, OrgHistoryRow[]> = {};
  if (workerIds.length > 0) {
    const { data: rows } = await supabase
      .from("work_histories")
      .select("worker_id, org_name, start_date, end_date, visa")
      .in("worker_id", workerIds);
    historiesByWorker = ((rows as (OrgHistoryRow & { worker_id: string })[] | null) ?? []).reduce<
      Record<string, OrgHistoryRow[]>
    >((acc, r) => {
      acc[r.worker_id] = [...(acc[r.worker_id] ?? []), r];
      return acc;
    }, {});
  }

  // 各外国人の顔写真・最新書類の署名付きURL（一覧表では不要なので取得しない）
  const printWorkers: PrintWorker[] = await Promise.all(
    workers.map(async (w) => {
      let photoUrl = "";
      let docs = { residenceCardUrl: "", designationUrl: "" };
      if (!forList) {
        const [p, d] = await Promise.all([
          getWorkerPhotoUrl(w.photo_path),
          getWorkerLatestDocUrls(w.id),
        ]);
        photoUrl = p;
        docs = d;
      }
      const orgId = w.current_organization_id;
      const displayOrgName = orgId ? (organizations.find((o) => o.id === orgId)?.name ?? "") : "";
      // 表示している所属機関の雇用開始日・退職日（在籍中なら退職日は出さない）
      const dates = orgEmploymentDates({
        orgName: displayOrgName,
        histories: historiesByWorker[w.id] ?? [],
        orgStartOn:
          normalizeOrgEmploymentStarts(w.org_employment_starts).find(
            (e) => e.organization_id === orgId && e.start_on,
          )?.start_on ?? null,
        employmentStartOn: w.employment_start_on,
        leavingOn: w.leaving_on,
        leavingOrgName: w.leaving_org_name ?? "",
        // 退職者情報の退職した所属機関が空欄の記録でも、退職・帰国した人の
        // 今の所属機関なら、その退職日はこの機関のもの
        isCurrentOrg: true,
        workerLeft: w.status === "退職" || w.status === "帰国",
        hasCurrentOrg: Boolean(orgId),
      });
      return {
        id: w.id,
        workerCode: w.worker_code ?? "",
        name: w.name,
        kana: w.kana,
        nationality: w.nationality,
        birth: w.birth,
        gender: w.gender,
        residenceCardNo: w.residence_card_no,
        field: w.field,
        specialtyGrade: w.specialty_grade,
        otherQualifications: w.other_qualifications,
        residenceStatus: w.residence_status,
        residencePermitDate: w.residence_permit_date,
        residenceExpiryDate: w.residence_expiry_date,
        employmentStartOn: dates.employmentStartOn,
        leavingOn: dates.leavingOn,
        // 個人票の備考（0211。未適用の環境では空欄）
        printNote: w.print_note ?? "",
        assignedOffice: w.assigned_office,
        // 所属機関の社員コード（0240。未適用の環境では空欄）
        employeeCode: w.employee_code ?? "",
        residenceNote: w.residence_note,
        messengerLink: w.messenger_link,
        orgName: orgId ? (organizations.find((o) => o.id === orgId)?.name ?? "") : "",
        photoUrl,
        residenceCardUrl: docs.residenceCardUrl,
        designationUrl: docs.designationUrl,
      };
    }),
  );

  const orgName = organizations.find((o) => o.id === org)?.name ?? "";

  // 個人単位のときは、過去に在籍していた期間の分も発行できるようにする。
  // 当時の在留カード・指定書の画像（effective_on で期間に振り分け）と、
  // 保存してある当時の在留カード情報（0136）をまとめて渡す
  let periods: PrintPeriod[] = [];
  // 今の所属機関にいる間に受けた許可（在留資格の履歴のうち現在の分）
  let currentHistory: VisaHistoryRow[] = [];
  // 履歴から許可が抜けているときの注意（画面だけに出す）
  let currentHistoryNote: PrintHistoryNote | null = null;
  if (workerParam && workers.length === 1) {
    const [docs, cards, { data: apps }, { data: cardHistory }, manualVisa] = await Promise.all([
      listWorkerDocs(workerParam),
      listWorkerPeriodCards(supabase, workerParam).catch(() => []),
      // 当時の最終版の在留カード（その時点で最後に許可された内容）を出すため、
      // 申請一覧の許可欄を読む
      supabase
        .from("immigration_applications")
        .select(
          "content, approved, granted_card_no, granted_permit_date, granted_expiry_date, visa_at_grant, approval_date",
        )
        .eq("worker_id", workerParam),
      // 在留カードを書き換える前の内容の記録（0137）。当時の内容はこれがいちばん確か
      supabase
        .from("worker_card_history")
        .select(
          "residence_card_no, residence_status, residence_permit_date, residence_expiry_date, recorded_at",
        )
        .eq("worker_id", workerParam),
      // 在留資格の履歴のうち手で入れた分（0138）
      listVisaHistory(supabase, workerParam).catch(() => []),
    ]);
    const cardRecords = (cardHistory as CardHistoryRecord[] | null) ?? [];
    const grants = ((apps as GrantRecord[] | null) ?? []).map((a) => ({
      granted_card_no: a.granted_card_no ?? "",
      granted_permit_date: a.granted_permit_date,
      granted_expiry_date: a.granted_expiry_date,
      visa_at_grant: a.visa_at_grant ?? "",
      approval_date: a.approval_date,
    }));
    // 在留資格の履歴（外国人詳細と同じ組み立て）。個人票にも載せ、当時の在留カードにも使う
    const visaRows = buildVisaHistory({
      apps: ((apps as VisaHistoryApplication[] | null) ?? []).map((a) => ({
        content: a.content ?? "",
        approved: a.approved ?? false,
        approval_date: a.approval_date,
        granted_permit_date: a.granted_permit_date,
        granted_expiry_date: a.granted_expiry_date,
        granted_card_no: a.granted_card_no ?? "",
        visa_at_grant: a.visa_at_grant ?? "",
      })),
      cards: ((cardHistory as VisaHistoryCard[] | null) ?? []).map((c) => ({
        residence_card_no: c.residence_card_no ?? "",
        residence_status: c.residence_status ?? "",
        residence_permit_date: c.residence_permit_date,
        residence_expiry_date: c.residence_expiry_date,
      })),
      manual: manualVisa,
      current: workers[0].residence_permit_date
        ? {
            residence_card_no: workers[0].residence_card_no,
            residence_status: workers[0].residence_status,
            residence_permit_date: workers[0].residence_permit_date,
            residence_expiry_date: workers[0].residence_expiry_date,
            residence_period: workers[0].residence_period ?? "",
          }
        : null,
    });

    const today = todayStr();
    // 職歴は上でまとめて読んだものを使う
    const histories = (historiesByWorker[workerParam] ?? []) as WorkHistoryRow[];
    const past = buildPastPeriods(histories, today);
    const hasOngoing = histories.some(
      (h) => h.visa !== "本国での職歴" && (h.end_date === null || h.end_date >= today),
    );
    // 今の所属機関にいる間に受けた許可（現在の内容の個人票に載せる）
    const currentOrgName = organizations.find((o) => o.id === workers[0].current_organization_id)?.name ?? "";
    // 今の所属機関のひと続きの在籍（更新で行が分かれていてもまとめる）
    const ongoing = currentOrgName ? mergedOrgPeriod(histories, currentOrgName) : null;
    // 在籍のあいだに使っていた許可を拾う範囲。所属機関別の雇用開始日と、
    // つながった職歴の入社日の早いほうを使う（その会社にいた全期間をカバーする）
    const currentOrgStart =
      normalizeOrgEmploymentStarts(workers[0].org_employment_starts).find(
        (e) => e.organization_id === workers[0].current_organization_id && e.start_on,
      )?.start_on ?? "";
    // 職歴も所属機関別の雇用開始日も無い人は、外国人の雇用開始日から数える。
    // それも無ければ在籍期間が分からないので、履歴を全部出す（最後の1件だけにしない）
    const { start: currentStart, source: startSource } = printHistoryStartSource({
      orgStart: currentOrgStart,
      historyStart: ongoing?.start ?? "",
      workerStart: workers[0].employment_start_on ?? "",
    });
    // 在籍の始まりから今までの許可に加え、職歴の上でこの機関にいた日の許可も必ず載せる
    currentHistory = currentStart
      ? visaHistoryForCurrentOrg(
          visaRows,
          histories,
          currentOrgName,
          currentStart,
          (a, b) => normalizeOrgSearchText(a) === normalizeOrgSearchText(b),
        )
      : visaRows;
    // 許可が表から抜けているときは、どこを直せばよいかを画面に出す
    currentHistoryNote = printHistoryNote({
      orgName: currentOrgName,
      allRows: visaRows,
      shownRows: currentHistory,
      histories,
      start: currentStart,
      source: startSource,
    });

    periods = past.map((p) => {
      const forPeriod = docs.filter(
        (d) => periodKeyFor(docPeriodDate(d), past, hasOngoing) === p.key,
      );
      const newest = (kind: string) =>
        forPeriod.find((d) => d.kind === kind)?.url ?? "";
      const saved = cards.find((c) => c.period_key === periodCardKey(p)) ?? null;
      // その機関の雇用開始日（所属機関別の雇用開始日）。職歴の開始日よりこちらを優先する。
      // 在籍期間は機関名で持っているため、機関名から機関を探して突き合わせる
      const periodOrgId = organizations.find(
        (o) => normalizeOrgSearchText(o.name) === normalizeOrgSearchText(p.org),
      )?.id;
      const periodOrgStart =
        normalizeOrgEmploymentStarts(workers[0].org_employment_starts).find(
          (e) => e.organization_id === periodOrgId && e.start_on,
        )?.start_on ?? null;
      // この在籍期間のあいだ使っていた在留カード（期間の前に受けて期間中も使っていた分も含む）。
      // 雇用開始日は所属機関別の日付を優先する（職歴の開始日とずれていることがあるため）
      const periodHistory = visaHistoryInPeriod(
        visaRows,
        earliestDate(periodOrgStart ?? "", p.start),
        p.end,
      );
      const lastGrant = periodHistory[periodHistory.length - 1];
      return {
        key: p.key,
        org: p.org,
        start: p.start,
        end: p.end,
        residenceCardUrl: newest("在留カード"),
        designationUrl: newest("指定書"),
        orgStartOn: periodOrgStart,
        history: periodHistory,
        // 退職日の時点で使っていた在留カードの内容。
        // 在籍中に受けた最後の許可 → 書き換え前の記録 → その時点で最後に許可された内容
        grant: lastGrant
          ? {
              residenceCardNo: lastGrant.cardNo,
              residenceStatus: lastGrant.status,
              residencePermitDate: lastGrant.permitDate,
              residenceExpiryDate: lastGrant.expiryDate || null,
            }
          : (cardAsOf(cardRecords, p.end) ?? grantAsOf(grants, p.end)),
        grantSource: lastGrant
          ? "在留資格の履歴"
          : cardAsOf(cardRecords, p.end)
            ? "在留カードの記録"
            : grantAsOf(grants, p.end)
              ? "申請一覧の許可"
              : "",
        card: saved
          ? ({
              residence_card_no: saved.residence_card_no ?? "",
              residence_status: saved.residence_status ?? "",
              residence_permit_date: saved.residence_permit_date,
              residence_expiry_date: saved.residence_expiry_date,
              employment_start_on: saved.employment_start_on,
              leaving_on: saved.leaving_on,
              note: saved.note ?? "",
            } satisfies PeriodCardInput)
          : null,
      };
    });
  }

  // 所属機関・期間でまとめて出す個人票（請求書作成の「A4印刷（個人票・1人1ページ）」など）でも、
  // 1人ずつ外国人詳細と同じ組み立てで、今の所属機関にいる間の在留資格の履歴を載せる
  const historyById: Record<string, VisaHistoryRow[]> = {};
  if (!workerParam && !forList && workers.length > 0) {
    await Promise.all(
      workers.map(async (w) => {
        historyById[w.id] = await currentVisaHistoryFor(
          supabase,
          w,
          (historiesByWorker[w.id] ?? []) as WorkHistoryRow[],
          organizations,
        ).catch(() => []);
      }),
    );
  }

  return (
    <PrintClient
      organizations={organizations}
      selectedOrg={org ?? ""}
      orgName={orgName}
      individual={Boolean(workerParam)}
      workerId={workerParam ?? ""}
      dateMode={dateMode}
      from={from ?? ""}
      to={to ?? ""}
      forCompany={forCompany}
      forList={forList}
      listForCompany={listForCompany}
      workers={printWorkers}
      periods={periods}
      currentHistory={currentHistory}
      historyById={historyById}
      currentHistoryNote={currentHistoryNote}
      canEdit={me.role !== "viewer"}
    />
  );
}

// 1人分の「今の所属機関にいる間の在留資格の履歴」（個人単位の印刷と同じ組み立て）。
// 申請一覧の許可欄・在留カードの書き換え前の記録・手で入れた分・今の在留カードから履歴を作り、
// 今の所属機関の在籍の始まりから今までの許可を返す
async function currentVisaHistoryFor(
  supabase: Awaited<ReturnType<typeof createClient>>,
  w: Worker,
  histories: WorkHistoryRow[],
  organizations: { id: string; name: string }[],
): Promise<VisaHistoryRow[]> {
  const [{ data: apps }, { data: cardHistory }, manualVisa] = await Promise.all([
    supabase
      .from("immigration_applications")
      .select("content, approved, granted_card_no, granted_permit_date, granted_expiry_date, visa_at_grant, approval_date")
      .eq("worker_id", w.id),
    supabase
      .from("worker_card_history")
      .select("residence_card_no, residence_status, residence_permit_date, residence_expiry_date, recorded_at")
      .eq("worker_id", w.id),
    listVisaHistory(supabase, w.id).catch(() => []),
  ]);
  const visaRows = buildVisaHistory({
    apps: ((apps as VisaHistoryApplication[] | null) ?? []).map((a) => ({
      content: a.content ?? "",
      approved: a.approved ?? false,
      approval_date: a.approval_date,
      granted_permit_date: a.granted_permit_date,
      granted_expiry_date: a.granted_expiry_date,
      granted_card_no: a.granted_card_no ?? "",
      visa_at_grant: a.visa_at_grant ?? "",
    })),
    cards: ((cardHistory as VisaHistoryCard[] | null) ?? []).map((c) => ({
      residence_card_no: c.residence_card_no ?? "",
      residence_status: c.residence_status ?? "",
      residence_permit_date: c.residence_permit_date,
      residence_expiry_date: c.residence_expiry_date,
    })),
    manual: manualVisa,
    current: w.residence_permit_date
      ? {
          residence_card_no: w.residence_card_no,
          residence_status: w.residence_status,
          residence_permit_date: w.residence_permit_date,
          residence_expiry_date: w.residence_expiry_date,
          residence_period: w.residence_period ?? "",
        }
      : null,
  });
  const currentOrgName = organizations.find((o) => o.id === w.current_organization_id)?.name ?? "";
  const ongoing = currentOrgName ? mergedOrgPeriod(histories, currentOrgName) : null;
  const currentOrgStart =
    normalizeOrgEmploymentStarts(w.org_employment_starts).find(
      (e) => e.organization_id === w.current_organization_id && e.start_on,
    )?.start_on ?? "";
  const { start } = printHistoryStartSource({
    orgStart: currentOrgStart,
    historyStart: ongoing?.start ?? "",
    workerStart: w.employment_start_on ?? "",
  });
  return start
    ? visaHistoryForCurrentOrg(
        visaRows,
        histories,
        currentOrgName,
        start,
        (a, b) => normalizeOrgSearchText(a) === normalizeOrgSearchText(b),
      )
    : visaRows;
}

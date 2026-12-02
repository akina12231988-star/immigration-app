import type { SupabaseClient } from "@supabase/supabase-js";
import { formatWage, type PostingSheet, type WageKind } from "@/types/recruiting";
import type { PostingLedgerEntry, SeekerLedgerEntry } from "@/lib/recruit-ledgers";

// ---- 法定帳簿（求人管理簿・求職管理簿・様式30）の元データ取得 ----
// 0079_recruit_ledgers.sql が未適用だと列が無くてエラーになる（呼び出し側で案内する）

interface PostingRow {
  id: string;
  organization_id: string | null;
  acceptance_no: string;
  received_on: string;
  valid_until: string | null;
  openings: number;
  job_type: string;
  work_location: string;
  employment_period: string;
  wage_kind: WageKind;
  wage_amount: number | null;
  note: string;
  contact_person: string | null; // 連絡担当者氏名（0195）
  sheet: Partial<PostingSheet> | null; // 求人票（雇用契約期間の年数を使う）
  organizations: { name: string; address: string; contact: string } | null;
  job_applications: {
    id: string;
    applied_on: string;
    result: string;
    result_on: string | null;
    employment_term: string | null;
    separation_status: string | null;
    separation_checked_on: string | null;
    separation_check_method: string | null;
    workers: { name: string } | null;
  }[];
}

// 求人管理簿の1行分（求人＋紹介の取扱状況）。様式30の元データにもなる
export async function fetchPostingLedger(
  supabase: SupabaseClient,
): Promise<PostingLedgerEntry[]> {
  const { data, error } = await supabase
    .from("job_postings")
    .select(
      "id, organization_id, acceptance_no, received_on, valid_until, openings, job_type, work_location, employment_period, wage_kind, wage_amount, note, contact_person, sheet, " +
        "organizations(name, address, contact), " +
        "job_applications(id, applied_on, result, result_on, employment_term, separation_status, separation_checked_on, separation_check_method, workers(name))",
    )
    .order("received_on", { ascending: true });
  if (error) throw error;

  return ((data as unknown as PostingRow[]) ?? []).map((p) => ({
    id: p.id,
    organization_id: p.organization_id,
    acceptance_no: p.acceptance_no ?? "",
    org_name: p.organizations?.name ?? "",
    org_address: p.organizations?.address ?? "",
    contact: p.organizations?.contact ?? "",
    contact_person: p.contact_person ?? "",
    contract_term: contractTermOf(p.sheet),
    received_on: p.received_on,
    valid_until: p.valid_until ?? "",
    openings: p.openings,
    job_type: p.job_type,
    work_location: p.work_location,
    employment_period: p.employment_period,
    wage: formatWage(p.wage_kind, p.wage_amount),
    note: p.note,
    applications: [...p.job_applications]
      .sort((a, b) => (a.applied_on < b.applied_on ? -1 : 1))
      .map((a) => ({
        id: a.id,
        applied_on: a.applied_on,
        worker_name: a.workers?.name ?? "",
        result: a.result,
        result_on: a.result_on,
        employment_term: a.employment_term ?? "",
        separation_status: a.separation_status ?? "",
        separation_checked_on: a.separation_checked_on,
        separation_check_method: a.separation_check_method ?? "",
      })),
  }));
}

interface SeekerWorkerRow {
  id: string;
  name: string;
  address: string;
  birth: string | null;
  field: string;
  jobseeker_no: string;
  jobseeker_accepted_on: string | null;
  jobseeker_valid_until: string | null;
}

interface SeekerAppRow {
  worker_id: string;
  // この応募の求職受付（0239。未適用・空なら外国人の求職受付）
  jobseeker_no?: string | null;
  jobseeker_accepted_on?: string | null;
  jobseeker_valid_until?: string | null;
  applied_on: string;
  result: string;
  result_on: string | null;
  employment_term: string | null;
  separation_status: string | null;
  separation_checked_on: string | null;
  separation_check_method: string | null;
  organizations: { name: string } | null;
  job_postings: { acceptance_no: string; contact_person: string | null; sheet: Partial<PostingSheet> | null } | null;
}

// 求人票の雇用契約期間（期間の定めありのときの年数。例: 1年）。無ければ空
function contractTermOf(sheet: Partial<PostingSheet> | null | undefined): string {
  return typeof sheet?.contract_term === "string" ? sheet.contract_term.trim() : "";
}

// 求職管理簿の1人分（求職受付＋応募の取扱状況）。
// 応募がある人と、求職受付情報が入っている人を出す。
// 受付年月日が未入力なら最初の応募日で代用する
export async function fetchSeekerLedger(
  supabase: SupabaseClient,
): Promise<SeekerLedgerEntry[]> {
  const [workersRes, appsRes] = await Promise.all([
    supabase
      .from("workers")
      .select(
        "id, name, address, birth, field, jobseeker_no, jobseeker_accepted_on, jobseeker_valid_until",
      )
      .order("name", { ascending: true }),
    (async () => {
      const cols =
        "worker_id, applied_on, result, result_on, employment_term, separation_status, separation_checked_on, separation_check_method, " +
        "organizations(name), job_postings(acceptance_no, contact_person, sheet)";
      // 応募ごとの求職受付（0239）。未適用なら外国人の求職受付だけで作る
      const withReception = await supabase
        .from("job_applications")
        .select(`${cols}, jobseeker_no, jobseeker_accepted_on, jobseeker_valid_until`)
        .order("applied_on", { ascending: true });
      if (!withReception.error) return withReception;
      return supabase.from("job_applications").select(cols).order("applied_on", { ascending: true });
    })(),
  ]);
  if (workersRes.error) throw workersRes.error;
  if (appsRes.error) throw appsRes.error;

  const appsByWorker = new Map<string, SeekerAppRow[]>();
  for (const a of (appsRes.data as unknown as SeekerAppRow[]) ?? []) {
    const list = appsByWorker.get(a.worker_id) ?? [];
    list.push(a);
    appsByWorker.set(a.worker_id, list);
  }

  const entries: SeekerLedgerEntry[] = [];
  for (const w of (workersRes.data as unknown as SeekerWorkerRow[]) ?? []) {
    const apps = appsByWorker.get(w.id) ?? [];
    if (apps.length === 0 && !w.jobseeker_no && !w.jobseeker_accepted_on) continue;
    // 求職受付ごとに分ける（応募に受付が入っていればそれ、無ければ外国人の求職受付）。
    // 退職後の新しい求職は新しい受付として別の行のまとまりになる
    const groups = groupSeekerApps(apps, {
      no: w.jobseeker_no ?? "",
      acceptedOn: w.jobseeker_accepted_on,
      validUntil: w.jobseeker_valid_until,
    });
    for (const g of groups) {
      entries.push({
        jobseeker_no: g.no,
        name: w.name,
        address: w.address ?? "",
        birth: w.birth ?? "",
        desired_job_type: w.field ?? "",
        accepted_on: g.acceptedOn ?? g.apps[0]?.applied_on ?? "",
        valid_until: g.validUntil ?? "",
        note: "",
        applications: g.apps.map((a) => ({
          applied_on: a.applied_on,
          acceptance_no: a.job_postings?.acceptance_no ?? "",
          employer_name: a.organizations?.name ?? "",
          contact_person: a.job_postings?.contact_person ?? "",
          contract_term: contractTermOf(a.job_postings?.sheet),
          result: a.result,
          result_on: a.result_on,
          employment_term: a.employment_term ?? "",
          separation_status: a.separation_status ?? "",
          separation_checked_on: a.separation_checked_on,
          separation_check_method: a.separation_check_method ?? "",
        })),
      });
    }
  }
  return entries;
}

// 1人の応募を求職受付ごとにまとめる（受付年月日の古い順）。応募が無い人は外国人の求職受付だけの1つ
export function groupSeekerApps<
  A extends { jobseeker_no?: string | null; jobseeker_accepted_on?: string | null; jobseeker_valid_until?: string | null; applied_on: string },
>(
  apps: A[],
  worker: { no: string; acceptedOn: string | null; validUntil: string | null },
): { no: string; acceptedOn: string | null; validUntil: string | null; apps: A[] }[] {
  if (apps.length === 0) return [{ ...worker, apps: [] }];
  const out = new Map<string, { no: string; acceptedOn: string | null; validUntil: string | null; apps: A[] }>();
  for (const a of apps) {
    const own = !!(a.jobseeker_no || a.jobseeker_accepted_on);
    const no = own ? (a.jobseeker_no ?? "") : worker.no;
    const key = no || `受付日:${own ? (a.jobseeker_accepted_on ?? "") : (worker.acceptedOn ?? "")}`;
    const g = out.get(key) ?? {
      no,
      acceptedOn: own ? (a.jobseeker_accepted_on ?? null) : worker.acceptedOn,
      validUntil: own ? (a.jobseeker_valid_until ?? null) : worker.validUntil,
      apps: [],
    };
    g.apps.push(a);
    out.set(key, g);
  }
  return [...out.values()].sort((x, y) =>
    (x.acceptedOn ?? x.apps[0]?.applied_on ?? "").localeCompare(y.acceptedOn ?? y.apps[0]?.applied_on ?? ""),
  );
}

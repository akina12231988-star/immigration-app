import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ApplicationExtraRequest,
  ApplicationExtraRequestInput,
} from "@/types/application";
import {
  isSupplementRequestMail,
  planSupplementInserts,
  type ExistingExtraRequest,
  type SupplementApp,
  type SupplementMail,
} from "@/lib/extra-request-mail";

// ---- 追加資料の提出依頼（0083_application_extra_requests.sql） ----
//
// 審査中に入管から来る追加資料の依頼を、申請ごとに記録する。
// 依頼が来た日の新しい順に並べる。

export async function listExtraRequests(
  supabase: SupabaseClient,
  applicationId: string,
): Promise<ApplicationExtraRequest[]> {
  const { data, error } = await supabase
    .from("application_extra_requests")
    .select("*")
    .eq("application_id", applicationId)
    .order("requested_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as ApplicationExtraRequest[]) ?? [];
}

// 申請一覧の「＜入管＞追加資料」タブ用に、全申請ぶんの依頼をまとめて取る。
// 件数が多くないので絞り込みは画面側で行う（完了した分も履歴として出す）。
export async function listAllExtraRequests(
  supabase: SupabaseClient,
): Promise<ApplicationExtraRequest[]> {
  const { data, error } = await supabase
    .from("application_extra_requests")
    .select("*")
    .order("requested_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as ApplicationExtraRequest[]) ?? [];
}

export async function insertExtraRequest(
  supabase: SupabaseClient,
  input: ApplicationExtraRequestInput,
): Promise<ApplicationExtraRequest> {
  const { data, error } = await supabase
    .from("application_extra_requests")
    .insert(input)
    .select()
    .single();
  if (error) throw error;
  return data as ApplicationExtraRequest;
}

export async function updateExtraRequest(
  supabase: SupabaseClient,
  id: string,
  patch: Partial<ApplicationExtraRequestInput>,
): Promise<void> {
  const { error } = await supabase
    .from("application_extra_requests")
    .update(patch)
    .eq("id", id);
  if (error) throw error;
}

export async function deleteExtraRequest(
  supabase: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await supabase.from("application_extra_requests").delete().eq("id", id);
  if (error) throw error;
}

// ---- 追完依頼のメールから登録する（2026-12-11） ----
// 入管メールの「在留諸申請に関するお知らせ（追完依頼）」を、その申請の追加資料の提出依頼（方法: メール）として登録する。
// メールを受け取ったとき（/api/mail/inbound）と、申請詳細を開いたとき（前に届いた分）に呼ぶ。
// 登録した申請人の氏名（無ければ申請のID）を返す
export async function registerSupplementRequestsFromMails(
  supabase: SupabaseClient,
  mails: SupplementMail[],
): Promise<string[]> {
  const target = mails.filter((m) => isSupplementRequestMail(m.subject) && (m.matchedApplicationId || m.matchedWorkerId));
  if (target.length === 0) return [];
  const appIds = [...new Set(target.map((m) => m.matchedApplicationId).filter((x): x is string => !!x))];
  const workerIds = [...new Set(target.map((m) => m.matchedWorkerId).filter((x): x is string => !!x))];
  const cols = "id, worker_id, status";
  const [byId, byWorker] = await Promise.all([
    appIds.length ? supabase.from("immigration_applications").select(cols).in("id", appIds) : Promise.resolve({ data: [], error: null }),
    workerIds.length ? supabase.from("immigration_applications").select(cols).in("worker_id", workerIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (byId.error) throw byId.error;
  if (byWorker.error) throw byWorker.error;
  const apps = new Map<string, SupplementApp>();
  for (const a of [...(byId.data ?? []), ...(byWorker.data ?? [])] as { id: string; worker_id: string | null; status: string }[]) {
    apps.set(a.id, { id: a.id, workerId: a.worker_id, status: a.status });
  }
  if (apps.size === 0) return [];
  // メールのリンクの列（0229）が無い環境でも読めるようにする
  const ids = [...apps.keys()];
  const withLink = await supabase.from("application_extra_requests").select("application_id, requested_on, method, mail_link").in("application_id", ids);
  let existing = (withLink.data ?? []) as ExistingExtraRequest[];
  if (withLink.error) {
    const plain = await supabase.from("application_extra_requests").select("application_id, requested_on, method").in("application_id", ids);
    if (plain.error) throw plain.error;
    existing = (plain.data ?? []) as ExistingExtraRequest[];
  }
  const plan = planSupplementInserts(target, [...apps.values()], existing);
  const done: string[] = [];
  for (const p of plan) {
    const row = {
      application_id: p.application_id,
      requested_on: p.requested_on,
      method: "メール" as const,
      officer: "",
      due_on: p.due_on,
      items: p.items,
      status: "本人へ依頼中" as const,
      worker_reply: "",
      sent_on: null,
      tracking_no: "",
      note: "追完依頼のメールから自動で登録",
    };
    let res = await supabase.from("application_extra_requests").insert({ ...row, mail_link: p.mail_link });
    // 0229 が未適用（メールのリンクの列が無い）なら、リンク無しで登録する
    if (res.error && /mail_link/.test(res.error.message ?? "")) res = await supabase.from("application_extra_requests").insert(row);
    if (res.error) throw res.error;
    done.push(p.applicant || p.application_id);
  }
  return done;
}

// 追完依頼のメール（新しい順）。applicationId・workerId を渡すと、その申請・その外国人に紐づいた分だけ
export async function listSupplementMails(
  supabase: SupabaseClient,
  opts: { applicationId?: string; workerId?: string | null; limit?: number } = {},
): Promise<SupplementMail[]> {
  let q = supabase
    .from("mail_notifications")
    .select("subject, body, received_at, gmail_link, matched_application_id, matched_worker_id")
    .ilike("subject", "%追完依頼%")
    .order("received_at", { ascending: false })
    .limit(opts.limit ?? 200);
  const or = [
    ...(opts.applicationId ? [`matched_application_id.eq.${opts.applicationId}`] : []),
    ...(opts.workerId ? [`matched_worker_id.eq.${opts.workerId}`] : []),
  ];
  if (or.length > 0) q = q.or(or.join(","));
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as {
    subject: string | null;
    body: string | null;
    received_at: string;
    gmail_link: string | null;
    matched_application_id: string | null;
    matched_worker_id: string | null;
  }[]).map((m) => ({
    subject: m.subject ?? "",
    body: m.body ?? "",
    receivedAt: m.received_at,
    gmailLink: m.gmail_link ?? "",
    matchedApplicationId: m.matched_application_id,
    matchedWorkerId: m.matched_worker_id,
  }));
}

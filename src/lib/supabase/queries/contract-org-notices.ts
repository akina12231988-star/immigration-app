import type { SupabaseClient } from "@supabase/supabase-js";

// ---- 契約機関に関する届出（参考様式1の5・新たな契約の締結）の記録（0248）----

export interface ContractOrgNoticeRow {
  id: string;
  worker_id: string;
  application_id: string | null;
  organization_id: string | null;
  org_name: string;
  concluded_on: string | null;
  sign_requested_on: string | null;
  guided_on: string | null;
  posted_on: string | null;
  tracking_no: string;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface ContractOrgNoticeWithWorker extends ContractOrgNoticeRow {
  workers: { id: string; name: string; kana: string; messenger_link: string } | null;
}

export type ContractOrgNoticePatch = Partial<
  Pick<ContractOrgNoticeRow, "sign_requested_on" | "guided_on" | "posted_on" | "tracking_no" | "note">
>;

export async function listContractOrgNotices(
  supabase: SupabaseClient,
): Promise<ContractOrgNoticeWithWorker[]> {
  const { data, error } = await supabase
    .from("contract_org_notices")
    .select("*, workers(id, name, kana, messenger_link)")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as ContractOrgNoticeWithWorker[]) ?? [];
}

export async function getContractOrgNoticeByApplication(
  supabase: SupabaseClient,
  applicationId: string,
): Promise<ContractOrgNoticeRow | null> {
  const { data, error } = await supabase
    .from("contract_org_notices")
    .select("*")
    .eq("application_id", applicationId)
    .maybeSingle();
  if (error) throw error;
  return (data as ContractOrgNoticeRow | null) ?? null;
}

// 申請ごとの記録を用意する（無ければ作る）。Excelを作ったときに呼び、署名依頼中にする
export async function ensureContractOrgNotice(
  supabase: SupabaseClient,
  input: {
    workerId: string;
    applicationId: string;
    organizationId: string | null;
    orgName: string;
    concludedOn: string | null;
    today: string;
  },
): Promise<ContractOrgNoticeRow> {
  const existing = await getContractOrgNoticeByApplication(supabase, input.applicationId);
  if (existing) {
    if (existing.sign_requested_on || existing.guided_on || existing.posted_on) return existing;
    return updateContractOrgNotice(supabase, existing.id, { sign_requested_on: input.today });
  }
  const { data, error } = await supabase
    .from("contract_org_notices")
    .insert({
      worker_id: input.workerId,
      application_id: input.applicationId,
      organization_id: input.organizationId,
      org_name: input.orgName,
      concluded_on: input.concludedOn || null,
      sign_requested_on: input.today,
    })
    .select()
    .single();
  if (error) throw error;
  return data as ContractOrgNoticeRow;
}

export async function updateContractOrgNotice(
  supabase: SupabaseClient,
  id: string,
  patch: ContractOrgNoticePatch,
): Promise<ContractOrgNoticeRow> {
  const { data, error } = await supabase
    .from("contract_org_notices")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data as ContractOrgNoticeRow;
}

export async function deleteContractOrgNotice(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from("contract_org_notices").delete().eq("id", id);
  if (error) throw error;
}

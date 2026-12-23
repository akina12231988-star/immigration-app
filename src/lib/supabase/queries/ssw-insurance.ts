import type { SupabaseClient } from "@supabase/supabase-js";
import {
  SSW_CANCEL_TODO_TITLE,
  SSW_INSURANCE_TODO_KIND,
  SSW_JOIN_TODO_TITLE,
  SSW_TODO_CANCELED_STATUS,
  isSswCancelTodoTitle,
  isSswCancelable,
  isSswStillInsured,
  slashDate,
  sswJoinStatusWarning,
  sswTodosByWorker,
  type SswInsuranceWorker,
  type SswPermitApplication,
  type SswTodoRef,
} from "@/lib/ssw-insurance";
import { todayStr } from "@/lib/ssw/calc";
import { insertTodo, listTodoStatusOptions, type TodoRow } from "@/lib/supabase/queries/todos";

// 特定技能総合保険の読み書き（0139_ssw_insurance.sql）

const COLUMNS = [
  "id",
  "name",
  "kana",
  "nationality",
  "gender",
  "birth",
  "status",
  "support",
  "residence_status",
  "residence_expiry_date",
  "residence_permit_date",
  "residence_period",
  "leaving_on",
  "leaving_org_name",
  "current_organization_id",
  "messenger_link",
  "ssw_insurance_link",
  "ssw_insurance_expiry_date",
  "ssw_insurance_self_join",
  "ssw_insurance_no",
  "ssw_insurance_declined",
  "ssw_insurance_declined_on",
  "ssw_insurance_declined_org_id",
  "ssw_insurance_note",
  // 解約手続きの郵送（0147）: 解約手続きの表に投函日・追跡番号を出す
  "ssw_insurance_cancel_mailed_on",
  "ssw_insurance_cancel_tracking_no",
  // 解約金（返戻金）の金額と解約売上No.（0147）: 解約済み・返戻金の表に出す
  "ssw_insurance_refund_amount",
  "ssw_insurance_refund_sales_no",
].join(", ");

// 解約金（返戻金）の振込日（0225）
const REFUND_PAID_COLUMNS = "ssw_insurance_refund_paid_on";

// 申込サイトに合わせた申込の項目（0171）: 振込日・加入依頼 受付番号・加入依頼日・保険始期
const APPLY_COLUMNS = [
  "ssw_insurance_paid_on",
  "ssw_insurance_request_no",
  "ssw_insurance_requested_on",
  "ssw_insurance_start_on",
].join(", ");

// 手で直した保険期間（0249）
const MONTHS_COLUMNS = "ssw_insurance_months, ssw_insurance_months_start";

// 外国人詳細の「特定技能総合保険」の枠で使う項目（0139・0147）
export const SSW_INSURANCE_DETAIL_COLUMNS = [
  "ssw_insurance_no",
  "ssw_insurance_expiry_date",
  "ssw_insurance_cancel_mailed_on",
  "ssw_insurance_cancel_tracking_no",
  "ssw_insurance_refund_amount",
  "ssw_insurance_refund_sales_no",
  "ssw_insurance_refund_paid_on",
].join(", ");

export async function listSswInsuranceWorkers(
  supabase: SupabaseClient,
): Promise<SswInsuranceWorker[]> {
  // 所属機関名は画面側で機関マスタから引くので、ここでは埋め込まない
  // （workers から organizations への関連が増えると埋め込みがあいまいになるため）。
  // 申込の項目（0171）・返戻金の振込日（0225）は未適用の環境でも読めるよう、失敗したら無しで読み直す
  const withMonths = await supabase
    .from("workers")
    .select(`${COLUMNS}, ${APPLY_COLUMNS}, ${REFUND_PAID_COLUMNS}, ${MONTHS_COLUMNS}`)
    .order("name", { ascending: true });
  if (!withMonths.error) return (withMonths.data as unknown as SswInsuranceWorker[]) ?? [];
  const withAll = await supabase
    .from("workers")
    .select(`${COLUMNS}, ${APPLY_COLUMNS}, ${REFUND_PAID_COLUMNS}`)
    .order("name", { ascending: true });
  if (!withAll.error) return (withAll.data as unknown as SswInsuranceWorker[]) ?? [];
  const withApply = await supabase
    .from("workers")
    .select(`${COLUMNS}, ${APPLY_COLUMNS}`)
    .order("name", { ascending: true });
  if (!withApply.error) return (withApply.data as unknown as SswInsuranceWorker[]) ?? [];
  const { data, error } = await supabase
    .from("workers")
    .select(COLUMNS)
    .order("name", { ascending: true });
  if (error) throw error;
  return (data as unknown as SswInsuranceWorker[]) ?? [];
}

// 意思確認の結果・証明書番号・有効期限の保存
export interface SswInsurancePatch {
  ssw_insurance_no?: string;
  ssw_insurance_expiry_date?: string | null;
  ssw_insurance_self_join?: boolean;
  ssw_insurance_declined?: boolean;
  ssw_insurance_declined_on?: string | null;
  ssw_insurance_declined_org_id?: string | null;
  ssw_insurance_note?: string;
  // 解約手続き・解約金（0147）
  ssw_insurance_cancel_mailed_on?: string | null;
  ssw_insurance_cancel_tracking_no?: string;
  ssw_insurance_refund_amount?: number | null;
  ssw_insurance_refund_sales_no?: string;
  ssw_insurance_refund_paid_on?: string | null; // 返戻金の振込日（0225）
  // 申込（0171）
  ssw_insurance_paid_on?: string | null;
  ssw_insurance_request_no?: string;
  ssw_insurance_requested_on?: string | null;
  ssw_insurance_start_on?: string | null;
  // 手で直した保険期間（0249）
  ssw_insurance_months?: number | null;
  ssw_insurance_months_start?: string | null;
}

export async function updateSswInsurance(
  supabase: SupabaseClient,
  workerId: string,
  patch: SswInsurancePatch,
): Promise<void> {
  const { error } = await supabase.from("workers").update(patch).eq("id", workerId);
  if (error) throw error;
}

// 被保険者証明書（画像・PDFのメタデータ）
export interface SswCertRow {
  id: string;
  worker_id: string;
  cert_no: string;
  expiry_date: string | null;
  file_name: string;
  mime_type: string;
  kind?: string; // 被保険者証 / 解約金（0147。未適用の環境では undefined ＝ 被保険者証）
  invoice_url?: string; // 請求書のリンク先（0170。未適用の環境では undefined）
  created_at: string;
}

export const SSW_CERT_KIND_CERT = "被保険者証";
export const SSW_CERT_KIND_REFUND = "解約金";

export function sswCertKind(row: Pick<SswCertRow, "kind">): string {
  return row.kind || SSW_CERT_KIND_CERT;
}

// 画像・PDFが付いた記録か（番号・有効期限・請求書のリンクだけの記録もある）
export function hasSswCertFile(row: Pick<SswCertRow, "file_name" | "mime_type">): boolean {
  return !!(row.file_name || row.mime_type);
}

export async function listSswCerts(
  supabase: SupabaseClient,
  workerId: string,
): Promise<SswCertRow[]> {
  // kind 列は 0147 で追加。未適用の環境でも読めるように、失敗したら kind なしで読み直す
  const withKind = await supabase
    .from("worker_ssw_insurance_certs")
    .select("id, worker_id, cert_no, expiry_date, file_name, mime_type, kind, created_at")
    .eq("worker_id", workerId)
    .order("created_at", { ascending: false });
  if (!withKind.error) {
    // 請求書のリンク先（0170）。未適用の環境では読めないので、読めたときだけ足す
    const links = await supabase
      .from("worker_ssw_insurance_certs")
      .select("id, invoice_url")
      .eq("worker_id", workerId);
    const byId = new Map(
      ((links.error ? [] : links.data) as { id: string; invoice_url: string }[] | null ?? []).map((r) => [r.id, r.invoice_url]),
    );
    return ((withKind.data as SswCertRow[]) ?? []).map((r) => ({ ...r, invoice_url: byId.get(r.id) ?? "" }));
  }
  const { data, error } = await supabase
    .from("worker_ssw_insurance_certs")
    .select("id, worker_id, cert_no, expiry_date, file_name, mime_type, created_at")
    .eq("worker_id", workerId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data as SswCertRow[]) ?? [];
}

// 加入手続きのTODOの経過を手で変える前の確認。進めてよければ true
// （TODO一覧・特定技能総合保険の画面・外国人詳細のどこから変えても同じ確認を出す）
export async function confirmSswJoinStatus(
  supabase: SupabaseClient,
  todo: { kind: string; title: string; worker_id: string | null },
  status: string,
): Promise<boolean> {
  if (todo.kind !== SSW_INSURANCE_TODO_KIND || isSswCancelTodoTitle(todo.title) || !todo.worker_id) return true;
  const { data, error } = await supabase
    .from("workers")
    .select("name, ssw_insurance_expiry_date, ssw_insurance_request_no, ssw_insurance_requested_on")
    .eq("id", todo.worker_id)
    .maybeSingle();
  if (error || !data) return true; // 確認できないだけで、経過の変更は止めない
  const warning = sswJoinStatusWarning(data as Parameters<typeof sswJoinStatusWarning>[0], status, todayStr());
  return !warning || window.confirm(warning);
}

// 申込の直前に、保存されている有効期限を読み直す（画面を開いたままの間に、ほかの人が記録していることがあるため）。
//  ・expiry: 外国人情報の有効期限
//  ・certExpiry: 被保険者証の記録にある、いちばん新しい有効期限
export async function fetchSswExpiries(
  supabase: SupabaseClient,
  workerIds: string[],
): Promise<Map<string, { expiry: string; certExpiry: string }>> {
  const [ws, cs] = await Promise.all([
    supabase.from("workers").select("id, ssw_insurance_expiry_date").in("id", workerIds),
    supabase.from("worker_ssw_insurance_certs").select("worker_id, expiry_date").in("worker_id", workerIds),
  ]);
  if (ws.error) throw ws.error;
  if (cs.error) throw cs.error;
  const map = new Map<string, { expiry: string; certExpiry: string }>();
  for (const w of (ws.data as { id: string; ssw_insurance_expiry_date: string | null }[]) ?? []) {
    map.set(w.id, { expiry: w.ssw_insurance_expiry_date ?? "", certExpiry: "" });
  }
  for (const c of (cs.data as { worker_id: string; expiry_date: string | null }[]) ?? []) {
    const cur = map.get(c.worker_id);
    if (cur && c.expiry_date && c.expiry_date > cur.certExpiry) cur.certExpiry = c.expiry_date;
  }
  return map;
}

// 特定技能総合保険のTODO（加入手続き・解約手続き）を作る。
// 加入手続きは、保険の期限がまだ残っている人には作らない（どの画面から作っても二重加入を防ぐ）。
// 同じ内容の未完了のTODOがすでにあるときは作らずにその行を返す（二重に増やさない）
export async function ensureSswTodo(
  supabase: SupabaseClient,
  workerId: string,
  title: typeof SSW_JOIN_TODO_TITLE | typeof SSW_CANCEL_TODO_TITLE,
): Promise<{ row: TodoRow | null; created: boolean }> {
  if (title === SSW_JOIN_TODO_TITLE) {
    const { data: w, error } = await supabase
      .from("workers")
      .select("name, ssw_insurance_expiry_date")
      .eq("id", workerId)
      .maybeSingle();
    if (error) throw error;
    const insured = w as { name: string; ssw_insurance_expiry_date: string | null } | null;
    if (insured && isSswStillInsured(insured, todayStr())) {
      throw new Error(
        `${insured.name}さんは特定技能総合保険の期限が${slashDate(insured.ssw_insurance_expiry_date)}まで残っているため、加入手続きのTODOは作りません`,
      );
    }
  }
  const { data } = await supabase
    .from("todos")
    .select("*")
    .eq("kind", SSW_INSURANCE_TODO_KIND)
    .eq("worker_id", workerId)
    .eq("title", title);
  const rows = ((data as TodoRow[] | null) ?? []).filter(
    (r) => !r.deleted_at && r.status !== "完了" && r.status !== SSW_TODO_CANCELED_STATUS,
  );
  if (rows.length > 0) return { row: rows[0], created: false };
  const row = await insertTodo(supabase, {
    kind: SSW_INSURANCE_TODO_KIND,
    worker_id: workerId,
    title,
    status: "未着手",
  });
  return { row, created: true };
}

// 退職の記録を保存したとき・退職の随時届出（様式）を作ったときに、解約手続きのTODOを作る。
// 保険に加入していない人・解約できない人（証明書番号か有効期限が無い、有効期限から4か月以上）には作らない。マイグレーション未適用など失敗しても
// 退職の保存自体は止めない（呼び出し側で握りつぶす）。
// 画面で「作った／すでにある／加入していない」を伝えられるように結果を返す
export interface SswCancelTodoResult {
  outcome: "created" | "exists" | "notInsured";
  todoNo: string; // 作った（またはすでにあった）TODOの番号。notInsured のときは空
}

export async function ensureSswCancelTodoOnLeaving(
  supabase: SupabaseClient,
  workerId: string,
): Promise<SswCancelTodoResult> {
  const { data, error } = await supabase
    .from("workers")
    .select("ssw_insurance_no, ssw_insurance_expiry_date")
    .eq("id", workerId)
    .maybeSingle();
  if (error) throw error;
  const w = data as { ssw_insurance_no: string | null; ssw_insurance_expiry_date: string | null } | null;
  // 証明書番号と有効期限が入っていて、有効期限から4か月たっていない人だけ（それ以外は解約できない）
  if (!w || !isSswCancelable({ ssw_insurance_no: w.ssw_insurance_no ?? "", ssw_insurance_expiry_date: w.ssw_insurance_expiry_date }, todayStr())) {
    return { outcome: "notInsured", todoNo: "" };
  }
  const { row, created } = await ensureSswTodo(supabase, workerId, SSW_CANCEL_TODO_TITLE);
  return { outcome: created ? "created" : "exists", todoNo: row?.todo_no ?? "" };
}

// 請求書作成の「当月退職者リスト」「当月許可者リスト」用: その人たちの加入の記録（証明書番号・有効期限）と、
// 加入手続き・解約手続きのTODO（最新の1件ずつ）を、その人たちの分だけ読む
export interface SswBillingInfo {
  worker: Pick<SswInsuranceWorker, "ssw_insurance_no" | "ssw_insurance_expiry_date">;
  joinTodo?: SswTodoRef;
  cancelTodo?: SswTodoRef;
}

export async function listSswBillingInfo(
  supabase: SupabaseClient,
  workerIds: string[],
): Promise<Map<string, SswBillingInfo>> {
  const map = new Map<string, SswBillingInfo>();
  if (workerIds.length === 0) return map;
  const [ws, ts, options] = await Promise.all([
    supabase
      .from("workers")
      .select("id, ssw_insurance_no, ssw_insurance_expiry_date")
      .in("id", workerIds),
    supabase
      .from("todos")
      .select("id, todo_no, kind, worker_id, title, status, deleted_at, created_at")
      .eq("kind", SSW_INSURANCE_TODO_KIND)
      .in("worker_id", workerIds)
      .order("created_at", { ascending: false }),
    listTodoStatusOptions(supabase).catch(() => []),
  ]);
  if (ws.error) throw ws.error;
  if (ts.error) throw ts.error;
  const todos = sswTodosByWorker(
    (ts.data as { id: string; todo_no: string; kind: string; worker_id: string | null; title: string; status: string; deleted_at?: string | null }[]) ?? [],
    options,
  );
  for (const w of (ws.data as { id: string; ssw_insurance_no: string | null; ssw_insurance_expiry_date: string | null }[]) ?? []) {
    map.set(w.id, {
      worker: { ssw_insurance_no: w.ssw_insurance_no ?? "", ssw_insurance_expiry_date: w.ssw_insurance_expiry_date },
      joinTodo: todos.get(w.id)?.join,
      cancelTodo: todos.get(w.id)?.cancel,
    });
  }
  return map;
}

// 特定技能総合保険の売上（保険No.）。請求を立てた人の番号を一覧に出し、
// その番号に対して「保険に加入した」記録を残せるようにする（0142）
export interface SswSalesRow {
  id: string;
  worker_id: string;
  freee_no: string;
  amount: number;
  registered_on: string | null;
  insurance_joined_on: string | null;
  created_at: string;
}

export async function listSswInsuranceSales(
  supabase: SupabaseClient,
): Promise<SswSalesRow[]> {
  const { data, error } = await supabase
    .from("sales_entries")
    .select("id, worker_id, freee_no, amount, registered_on, insurance_joined_on, created_at")
    .eq("kind", "保険")
    .order("created_at", { ascending: false });
  // 0142 が未適用でも画面が開けるように、列が無いときは番号だけ取り直す
  if (error) {
    const { data: fallback, error: err2 } = await supabase
      .from("sales_entries")
      .select("id, worker_id, freee_no, amount, registered_on, created_at")
      .eq("kind", "保険")
      .order("created_at", { ascending: false });
    if (err2) throw error;
    return ((fallback as Omit<SswSalesRow, "insurance_joined_on">[] | null) ?? []).map((r) => ({
      ...r,
      insurance_joined_on: null,
    }));
  }
  return (data as SswSalesRow[]) ?? [];
}

// 売上（保険No.）に、保険へ加入した日を記録する（null で取り消し）
export async function setSalesInsuranceJoined(
  supabase: SupabaseClient,
  salesEntryId: string,
  joinedOn: string | null,
): Promise<void> {
  const { error } = await supabase
    .from("sales_entries")
    .update({ insurance_joined_on: joinedOn })
    .eq("id", salesEntryId);
  if (error) throw error;
}

// 特定技能1号の許可が下りているかを見るための、入管申請の記録（全員分）
export async function listSswPermitApplications(supabase: SupabaseClient): Promise<SswPermitApplication[]> {
  const { data, error } = await supabase
    .from("immigration_applications")
    .select(
      "worker_id, content, approved, approval_date, granted_permit_date, visa_at_grant, withdrawn_on, organization_id, status, application_date",
    );
  if (error) throw error;
  return (data as SswPermitApplication[] | null) ?? [];
}

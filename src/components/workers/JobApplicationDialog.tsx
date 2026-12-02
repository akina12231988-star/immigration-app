"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { createClient } from "@/lib/supabase/client";
import { insertWorker } from "@/lib/supabase/queries/workers";
import { blankWorkerInput } from "@/lib/worker-defaults";
import { defaultReceptionMode, jobseekerNoPrefix, nextJobseekerNo } from "@/lib/jobseeker-no";
import { dbErrorMessage } from "@/lib/errors";
import {
  APPLICATION_RESULTS,
  type ApplicationResult,
} from "@/types/recruiting";
import type { ApplicationWithRefs } from "@/lib/supabase/queries/jobs";
import type { PostingWithStats } from "@/lib/supabase/queries/postings";
import type { Organization } from "@/types/db";
import { postingDisplayName } from "@/lib/posting-output";

export interface JobApplicationValues {
  job_posting_id: string | null;
  organization_id: string;
  applied_on: string;
  interview_on: string | null;
  result_on: string | null;
  result: ApplicationResult;
  note: string;
  // この応募の求職受付（新規登録のときだけ入れる。0239）
  jobseeker_no?: string;
  jobseeker_accepted_on?: string | null;
  jobseeker_valid_until?: string | null;
}

export interface NameOption {
  id: string;
  name: string;
}

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

function toValues(a: ApplicationWithRefs | null): JobApplicationValues {
  return {
    job_posting_id: a?.job_posting_id ?? "",
    organization_id: a?.organization_id ?? "",
    applied_on: a?.applied_on ?? new Date().toISOString().slice(0, 10),
    interview_on: a?.interview_on ?? null,
    result_on: a?.result_on ?? null,
    result: (a?.result as ApplicationResult) ?? "選考中",
    note: a?.note ?? "",
  };
}

// 応募の追加・編集。求人を選ぶと所属機関が自動で決まる。
// workers / organizations を渡すと名前入力のコンボボックスが出て、
// 候補に無ければその場で新規登録できる（求職一覧からの新規登録用。
// 外国人詳細から開くときは本人が決まっているため workers は渡さない）
export function JobApplicationDialog({
  initial,
  postings,
  workers,
  organizations,
  fixedWorkerId,
  onClose,
  onSubmit,
  onWorkerCreated,
  onOrganizationCreated,
}: {
  initial: ApplicationWithRefs | null;
  postings: PostingWithStats[];
  workers?: NameOption[];
  organizations?: NameOption[];
  fixedWorkerId?: string; // 外国人詳細から開くとき（本人が決まっている）の外国人ID
  onClose: () => void;
  onSubmit: (values: JobApplicationValues, workerId?: string) => Promise<void>;
  onWorkerCreated?: (worker: NameOption) => void;
  onOrganizationCreated?: (organization: Organization) => void;
}) {
  const [form, setForm] = useState<JobApplicationValues>(() => toValues(initial));
  const [workerId, setWorkerId] = useState(initial?.worker_id ?? "");

  // ---- 求職受付（求職管理簿。応募（求職）ごと。0239） ----
  // 新規の応募登録のとき、前の求職受付のまま続けるか、新しい求職受付にするかを選ぶ。
  // 退職して次の転職先を探すときなどは新しい受付（新しい番号・受付年月日）にして、求職管理簿に別に載せる。
  // 編集のときは求職一覧の「帳簿情報」で直す（この画面には出さない）
  const receptionWorkerId = workers ? workerId : (fixedWorkerId ?? "");
  const [prevReception, setPrevReception] = useState<{ no: string; acceptedOn: string | null; validUntil: string | null } | null>(null);
  const [prevApps, setPrevApps] = useState<{ result: string; result_on: string | null; applied_on: string }[]>([]);
  const [modeOverride, setModeOverride] = useState<"same" | "new" | null>(null);
  const [jsAcceptedOn, setJsAcceptedOn] = useState("");
  // 保存に失敗してやり直したとき、二重に採番しないよう控える
  const [issuedNo, setIssuedNo] = useState("");
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setPrevReception(null);
      setPrevApps([]);
      setModeOverride(null);
      setIssuedNo("");
    });
    if (initial || !receptionWorkerId) {
      return () => {
        cancelled = true;
      };
    }
    const supabase = createClient();
    void Promise.all([
      supabase
        .from("workers")
        .select("jobseeker_no, jobseeker_accepted_on, jobseeker_valid_until")
        .eq("id", receptionWorkerId)
        .maybeSingle(),
      supabase.from("job_applications").select("result, result_on, applied_on").eq("worker_id", receptionWorkerId),
    ]).then(([w, a]) => {
      if (cancelled) return;
      const row = w.data as { jobseeker_no: string | null; jobseeker_accepted_on: string | null; jobseeker_valid_until: string | null } | null;
      setPrevReception(
        row && (row.jobseeker_no || row.jobseeker_accepted_on)
          ? { no: row.jobseeker_no ?? "", acceptedOn: row.jobseeker_accepted_on, validUntil: row.jobseeker_valid_until }
          : null,
      );
      setPrevApps((a.data as { result: string; result_on: string | null; applied_on: string }[] | null) ?? []);
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [receptionWorkerId, initial]);
  const receptionMode = modeOverride ?? defaultReceptionMode(prevReception, prevApps, form.applied_on);

  // 登録済みの求職受付番号（外国人・応募の両方。0239 未適用なら外国人の分だけ）
  const existingJobseekerNos = async (): Promise<string[]> => {
    const supabase = createClient();
    const [w, a] = await Promise.all([
      supabase.from("workers").select("jobseeker_no").neq("jobseeker_no", ""),
      supabase.from("job_applications").select("jobseeker_no").neq("jobseeker_no", ""),
    ]);
    if (w.error) throw w.error;
    return [
      ...((w.data as { jobseeker_no: string | null }[] | null) ?? []),
      ...((a.error ? [] : (a.data as { jobseeker_no: string | null }[] | null)) ?? []),
    ].map((r) => r.jobseeker_no ?? "");
  };

  // 応募の保存前に、この応募の求職受付を決め、外国人の「いちばん新しい求職受付」にも保存する。
  // 番号が要るときは「R{令和の年}KS-{連番}」で自動採番する（同じ年の最大+1）
  const saveJobseekerReception = async (): Promise<{ no: string; acceptedOn: string | null; validUntil: string | null } | null> => {
    if (initial || !receptionWorkerId) return null;
    const same = receptionMode === "same" && prevReception;
    const acceptedOn = same ? prevReception.acceptedOn || jsAcceptedOn || form.applied_on : jsAcceptedOn || form.applied_on;
    let no = same ? prevReception.no : "";
    if (!no) no = issuedNo || nextJobseekerNo(await existingJobseekerNos(), acceptedOn);
    setIssuedNo(no);
    const reception = { no, acceptedOn: acceptedOn || null, validUntil: same ? prevReception.validUntil : null };
    const { error: err } = await createClient()
      .from("workers")
      .update({
        jobseeker_no: reception.no,
        jobseeker_accepted_on: reception.acceptedOn,
        jobseeker_valid_until: reception.validUntil,
      })
      .eq("id", receptionWorkerId);
    if (err) throw err;
    return reception;
  };
  // その場で新規登録した外国人・企業も候補に出すための追加分
  const [extraWorkers, setExtraWorkers] = useState<NameOption[]>([]);
  const [extraOrgs, setExtraOrgs] = useState<NameOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const workerOptions = useMemo(
    () => [...(workers ?? []), ...extraWorkers],
    [workers, extraWorkers],
  );
  const orgOptions = useMemo(
    () => [...(organizations ?? []), ...extraOrgs],
    [organizations, extraOrgs],
  );

  const set = <K extends keyof JobApplicationValues>(key: K, value: JobApplicationValues[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const selectPosting = (postingId: string) => {
    const posting = postings.find((p) => p.id === postingId);
    setForm((f) => ({
      ...f,
      job_posting_id: postingId || null,
      organization_id: posting?.organization_id ?? f.organization_id,
    }));
  };

  // 企業を選び直したら、別の企業の求人が残らないようにする
  const selectOrganization = (orgId: string) => {
    setForm((f) => {
      const posting = postings.find((p) => p.id === f.job_posting_id);
      const keepPosting = posting && posting.organization_id === orgId;
      return {
        ...f,
        organization_id: orgId,
        job_posting_id: keepPosting ? f.job_posting_id : null,
      };
    });
  };

  // 名前だけで外国人を新規登録する（詳細は外国人詳細であとから入力する）。
  // insertWorker を通すことで外国人ID（国籍が未入力なので X-1。
  // 国籍を登録すると C-5 のように振り直される）も採番される
  const createWorker = async (name: string) => {
    setCreating(true);
    setError(null);
    try {
      const created = await insertWorker(createClient(), blankWorkerInput(name));
      const w: NameOption = { id: created.id, name: created.name };
      setExtraWorkers((prev) => [...prev, w]);
      setWorkerId(w.id);
      onWorkerCreated?.(w);
    } catch (err) {
      setError(dbErrorMessage(err, "0175_worker_spouse.sql", "外国人の新規登録に失敗しました"));
    } finally {
      setCreating(false);
    }
  };

  // 名前だけで企業（所属機関）を新規登録する
  const createOrganization = async (name: string) => {
    setCreating(true);
    setError(null);
    try {
      const { data, error: err } = await createClient()
        .from("organizations")
        .insert({ name })
        .select("*")
        .single();
      if (err) throw err;
      const o = data as Organization;
      setExtraOrgs((prev) => [...prev, { id: o.id, name: o.name }]);
      selectOrganization(o.id);
      onOrganizationCreated?.(o);
    } catch (err) {
      setError(dbErrorMessage(err, "0003_core.sql", "企業の新規登録に失敗しました"));
    } finally {
      setCreating(false);
    }
  };

  // 選んだ企業の求人だけを候補にする（企業未選択なら全求人）
  const postingOptions = useMemo(
    () =>
      form.organization_id
        ? postings.filter((p) => p.organization_id === form.organization_id)
        : postings,
    [postings, form.organization_id],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (workers && !workerId) {
      setError("外国人を選択してください（名前を入力すると候補、無ければ新規登録が出ます）");
      return;
    }
    if (!form.organization_id) {
      setError(
        organizations
          ? "応募先の企業を選択してください（企業名を入力すると候補、無ければ新規登録が出ます）"
          : "求人を選択してください（応募先の機関が必要です）",
      );
      return;
    }
    // 結果が選考中以外なら結果日を必須にする（DB制約と一致）
    if (form.result !== "選考中" && !form.result_on) {
      setError("結果が確定した場合は結果日を入力してください");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // 先に求職受付（番号の自動採番・受付年月日）を保存する。
      // ここで失敗したら応募は登録せず、エラーを見てやり直せるようにする
      const reception = await saveJobseekerReception();
      await onSubmit(
        reception
          ? {
              ...form,
              jobseeker_no: reception.no,
              jobseeker_accepted_on: reception.acceptedOn,
              jobseeker_valid_until: reception.validUntil,
            }
          : form,
        workerId || undefined,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
      setBusy(false);
    }
  };

  return (
    <Modal open title={initial ? "応募を編集" : "応募を登録"} onClose={onClose}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
            {error}
          </p>
        )}

        {workers &&
          (initial ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-muted">外国人</span>
              <p className="text-sm font-bold">{initial.workers?.name ?? "（不明）"}</p>
            </div>
          ) : (
            // 名前を入力すると下に候補が出る。候補に無ければ「新規登録」で名前だけ登録する。
            // label の中に入れると候補のクリックが input に取られるため div で包む
            <div className="flex flex-col gap-1">
              <span className="text-xs font-bold text-muted">外国人（必須）</span>
              <Combobox
                options={workerOptions.map((w) => ({ id: w.id, label: w.name }))}
                value={workerId}
                onChange={setWorkerId}
                onCreate={(name) => void createWorker(name)}
                placeholder="名前を入力して検索（無ければ新規登録）"
              />
              <span className="text-[11px] text-muted">
                新規登録した外国人の詳細（国籍・生年月日など）は外国人詳細であとから入力できます
              </span>
            </div>
          ))}

        {organizations && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">応募先の企業（必須）</span>
            <Combobox
              options={orgOptions.map((o) => ({ id: o.id, label: o.name }))}
              value={form.organization_id}
              onChange={selectOrganization}
              onCreate={(name) => void createOrganization(name)}
              placeholder="企業名を入力して検索（無ければ新規登録）"
            />
          </div>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">
            応募先の求人{organizations ? "（任意・選ぶと企業も自動で入ります）" : ""}
          </span>
          {organizations && form.organization_id && (
            <span className="text-[11px] text-muted">
              選んでいる企業の求人だけを出しています。別の会社に直すときは、上の「応募先の企業」を変えてください。
            </span>
          )}
          <select
            value={form.job_posting_id ?? ""}
            onChange={(e) => selectPosting(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">求人を選択</option>
            {/* 同じ会社に同じ職種の求人が並ぶことがあるため、受付年月日も出して見分けられるようにする */}
            {postingOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {postingDisplayName(p, p.organizations?.name)}
                {p.job_type ? `（${p.job_type}）` : ""}
                {p.received_on ? ` 受付 ${p.received_on}` : ""}
                {p.acceptance_no ? ` / ${p.acceptance_no}` : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">紹介年月日（応募日）</span>
          <input
            type="date"
            required
            value={form.applied_on}
            onChange={(e) => set("applied_on", e.target.value)}
            className={INPUT_CLASS}
          />
          <span className="text-[11px] leading-relaxed text-muted">
            面接日は紹介年月日と同じ日付になるため、欄をなくしました。
          </span>
        </label>

        {/* 求職受付（新規の応募登録のときだけ）。前の受付のまま続けるか、新しい受付にするかを選ぶ */}
        {!initial && receptionWorkerId && (
          <div className="rounded-lg border border-border bg-background px-3 py-2">
            <p className="text-xs font-bold text-muted">求職受付（求職管理簿・求職ごと）</p>
            {prevReception && (
              <div role="radiogroup" aria-label="求職受付" className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                {(
                  [
                    {
                      v: "same",
                      label: "前の求職受付のまま",
                      hint: `${prevReception.no || "番号なし"}・受付 ${prevReception.acceptedOn ?? "未入力"}`,
                    },
                    {
                      v: "new",
                      label: "新しい求職受付にする",
                      hint: "退職して次の転職先を探すときなど。新しい番号を振ります",
                    },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={receptionMode === o.v}
                    onClick={() => setModeOverride(o.v)}
                    className={`flex min-h-[48px] flex-col justify-center rounded-xl border-2 px-3 py-1 text-left ${
                      receptionMode === o.v ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface"
                    }`}
                  >
                    <span className="text-sm font-bold">
                      {receptionMode === o.v ? "✓ " : ""}
                      {o.label}
                    </span>
                    <span className={`text-[11px] ${receptionMode === o.v ? "text-brand-foreground/85" : "text-muted"}`}>{o.hint}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="mt-1.5 grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-bold text-muted">求職受付番号</span>
                {receptionMode === "same" && prevReception?.no ? (
                  <p className="flex min-h-[44px] items-center text-sm font-bold tabular-nums">
                    {prevReception.no}
                    <span className="ml-1.5 text-[10px] font-normal text-muted">前の受付のまま</span>
                  </p>
                ) : (
                  <p className="flex min-h-[44px] items-center text-[11px] leading-relaxed text-muted">
                    保存時に新しい番号を自動で振ります（例:{" "}
                    {jobseekerNoPrefix(jsAcceptedOn || form.applied_on) || "R8KS"}-◯）
                  </p>
                )}
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-bold text-muted">求職受付年月日</span>
                {receptionMode === "same" && prevReception?.acceptedOn ? (
                  <p className="flex min-h-[44px] items-center text-sm font-bold tabular-nums">{prevReception.acceptedOn}</p>
                ) : (
                  <input
                    type="date"
                    value={jsAcceptedOn || form.applied_on}
                    onChange={(e) => setJsAcceptedOn(e.target.value)}
                    className={INPUT_CLASS}
                  />
                )}
              </label>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">
              {receptionMode === "new" && prevReception
                ? "前の求職（前の受付の応募）はそのまま残り、求職管理簿には新しい受付として別に載ります。"
                : "番号・受付年月日は、あとから求職一覧の「帳簿情報」で直せます。"}
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">採否結果（結果）</span>
            <select
              value={form.result}
              onChange={(e) => set("result", e.target.value as ApplicationResult)}
              className={INPUT_CLASS}
            >
              {APPLICATION_RESULTS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">採用年月日（結果日）</span>
            <input
              type="date"
              value={form.result_on ?? ""}
              onChange={(e) => set("result_on", e.target.value || null)}
              className={INPUT_CLASS}
            />
          </label>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-bold text-muted">備考（帳簿には出ません）</span>
          <input
            value={form.note}
            onChange={(e) => set("note", e.target.value)}
            className={INPUT_CLASS}
          />
        </label>

        {form.result === "採用" && (
          <p className="rounded-lg bg-brand/10 px-3 py-2 text-xs text-brand">
            保存後、続けて「採用記録」を登録すると現在の所属機関が自動更新されます。
          </p>
        )}

        {/* どの欄が帳簿のどの項目になるかを、この画面で分かるようにする */}
        <div className="rounded-lg bg-background px-3 py-2 text-[11px] leading-relaxed text-muted">
          <p className="font-bold">求職管理簿の日付との対応</p>
          <ul className="mt-0.5 list-disc pl-4">
            <li>
              <span className="font-bold">受付年月日</span> … 上の「求職受付年月日」
              （外国人ごとに1つ。有効期間とあわせて、あとから求職一覧の「帳簿情報」で直せます）
            </li>
            <li>
              <span className="font-bold">紹介年月日</span> … 上の「紹介年月日（応募日）」
            </li>
            <li>
              <span className="font-bold">採用年月日</span> … 上の「採用年月日（結果日）」。
              結果が「採用」のときだけ帳簿に出ます（不採用・辞退のときは空欄になります）。
            </li>
          </ul>
          <p className="mt-1">求人管理簿の「紹介年月日・採否結果・採用年月日」も同じ欄を使います。</p>
        </div>

        <Button type="submit" fullWidth disabled={busy || creating} className="mt-1">
          {busy ? "保存中…" : creating ? "新規登録中…" : initial ? "更新する" : "登録する"}
        </Button>
      </form>
    </Modal>
  );
}

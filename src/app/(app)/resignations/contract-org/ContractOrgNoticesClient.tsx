"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  deleteContractOrgNotice,
  updateContractOrgNotice,
  type ContractOrgNoticePatch,
  type ContractOrgNoticeWithWorker,
} from "@/lib/supabase/queries/contract-org-notices";
import { SELF_FILING_MIGRATION, selfFilingState } from "@/lib/self-filing";
import { dbErrorMessage } from "@/lib/errors";
import { SelfFilingStatusBox, type SelfFilingPatch } from "@/components/SelfFilingStatusBox";

const isDone = (r: ContractOrgNoticeWithWorker) =>
  selfFilingState({ signRequestedOn: r.sign_requested_on, guidedOn: r.guided_on, postedOn: r.posted_on }).done;

const slash = (d: string | null) => (d ? d.replaceAll("-", "/") : "—");

export function ContractOrgNoticesClient({
  records: initial,
  canEdit,
  canDelete,
  focusId,
  migrationMissing,
}: {
  records: ContractOrgNoticeWithWorker[];
  canEdit: boolean;
  canDelete: boolean;
  focusId: string | null;
  migrationMissing: boolean;
}) {
  const [records, setRecords] = useState(initial);
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 完了したものは隠す（作成直後に移ってきた記録だけは完了でも出す）
  const rows = useMemo(
    () => records.filter((r) => showDone || r.id === focusId || !isDone(r)),
    [records, showDone, focusId],
  );
  const doneCount = records.filter(isDone).length;

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(`notice-${focusId}`)?.scrollIntoView({ block: "center" });
  }, [focusId]);

  const save = async (id: string, p: SelfFilingPatch) => {
    const patch: ContractOrgNoticePatch = {};
    if (p.guidedOn !== undefined) patch.guided_on = p.guidedOn;
    if (p.postedOn !== undefined) patch.posted_on = p.postedOn;
    if (p.trackingNo !== undefined) patch.tracking_no = p.trackingNo;
    try {
      const updated = await updateContractOrgNotice(createClient(), id, patch);
      setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, ...updated } : r)));
    } catch (err) {
      throw new Error(dbErrorMessage(err, SELF_FILING_MIGRATION, "保存に失敗しました"));
    }
  };

  const remove = async (r: ContractOrgNoticeWithWorker) => {
    if (!window.confirm(`${r.workers?.name ?? "この人"}さんの記録を削除しますか？`)) return;
    setError(null);
    try {
      await deleteContractOrgNotice(createClient(), r.id);
      setRecords((rs) => rs.filter((x) => x.id !== r.id));
    } catch (err) {
      setError(dbErrorMessage(err, SELF_FILING_MIGRATION, "削除に失敗しました"));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl border border-border bg-surface p-3 text-xs leading-relaxed text-muted">
        <p className="font-bold text-foreground">契約機関に関する届出（参考様式1の5・新たな契約の締結）</p>
        <p>
          申請詳細で「届出のExcelを作成」を押すと、ここに記録ができます（署名依頼中）。
          届出者は本人なので、本人に案内したら「本人に案内済み」を押して完了にしてください。
          本人の代わりに弊社で投函したときは、投函した日も入れてください。
        </p>
      </div>
      {migrationMissing && (
        <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm font-bold text-seal">
          データベースの更新（{SELF_FILING_MIGRATION}）がまだ適用されていないため、記録を表示できません。
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}
      <label className="flex items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
        完了したものも表示する
        {!showDone && doneCount > 0 && <span className="text-xs font-normal text-muted">（完了 {doneCount}件）</span>}
      </label>
      {rows.length === 0 && !migrationMissing && (
        <p className="rounded-xl border border-border bg-surface p-4 text-center text-sm text-muted">
          {records.length === 0 ? "まだ記録がありません" : "未完了の届出はありません"}
        </p>
      )}
      {rows.map((r) => (
        <div
          key={r.id}
          id={`notice-${r.id}`}
          className={`flex flex-col gap-2 rounded-xl border bg-surface p-3 ${
            r.id === focusId ? "border-brand ring-2 ring-brand/40" : "border-border"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              {r.workers ? (
                <Link href={`/workers/${r.workers.id}`} className="text-base font-bold text-brand underline">
                  {r.workers.name}
                </Link>
              ) : (
                <span className="text-base font-bold">（削除された外国人）</span>
              )}
              <span className="text-xs text-muted">
                新しい契約先：{r.org_name || "—"}／契約締結日：{slash(r.concluded_on)}
              </span>
              {r.application_id && (
                <Link href={`/applications/${r.application_id}`} className="text-xs text-brand underline">
                  申請詳細を開く
                </Link>
              )}
            </div>
            {canDelete && (
              <button
                type="button"
                onClick={() => void remove(r)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-seal"
              >
                <Trash2 size={14} />
                削除
              </button>
            )}
          </div>
          <SelfFilingStatusBox
            dates={{ signRequestedOn: r.sign_requested_on, guidedOn: r.guided_on, postedOn: r.posted_on }}
            trackingNo={r.tracking_no ?? ""}
            canEdit={canEdit}
            onSave={(p) => save(r.id, p)}
            compact
          />
        </div>
      ))}
    </div>
  );
}

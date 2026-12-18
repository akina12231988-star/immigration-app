"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { downloadContractOrgForm } from "@/lib/contract-org-form";
import { createClient } from "@/lib/supabase/client";
import {
  ensureContractOrgNotice,
  getContractOrgNoticeByApplication,
  type ContractOrgNoticeRow,
} from "@/lib/supabase/queries/contract-org-notices";
import { SELF_FILING_MIGRATION, selfFilingState } from "@/lib/self-filing";
import { todayStr } from "@/lib/application-alerts";
import { dbErrorMessage } from "@/lib/errors";
import type { Application } from "@/types/application";

// 契約機関に関する届出（参考様式1の5・新たな契約の締結）。
// 在留カード受領後に本人が入管へ提出する届出を、外国人情報＋所属機関の情報から作成する。
// 外国人詳細の入社書類からも同じ届出を作れる（src/lib/contract-org-form.ts）。
// 作成すると随時報告書の「契約機関の届出（1の5）の記録」に記録ができ（署名依頼中）、そのページに移る（0248）。
export function ContractOrgFormSection({ app }: { app: Application }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ContractOrgNoticeRow | null>(null);

  useEffect(() => {
    // 0248 が未適用なら状況は出さない
    getContractOrgNoticeByApplication(createClient(), app.id)
      .then(setNotice)
      .catch(() => {});
  }, [app.id]);

  const download = async () => {
    if (!app.workerId) return;
    setBusy(true);
    setError(null);
    try {
      await downloadContractOrgForm({
        workerId: app.workerId,
        concludedOn: app.employmentStartOn ?? "",
        fallbackOrgId: app.organizationId,
        fallbackOrgName: app.organizationName ?? "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "作成に失敗しました");
      setBusy(false);
      return;
    }
    try {
      const row = await ensureContractOrgNotice(createClient(), {
        workerId: app.workerId,
        applicationId: app.id,
        organizationId: app.organizationId ?? null,
        orgName: app.organizationName ?? "",
        concludedOn: app.employmentStartOn ?? null,
        today: todayStr(),
      });
      router.push(`/resignations/contract-org?focus=${row.id}`);
    } catch (err) {
      // Excelはできているので、記録だけ失敗したことを伝える
      setError(
        `Excelは作成しました。${dbErrorMessage(err, SELF_FILING_MIGRATION, "随時報告書への記録に失敗しました")}`,
      );
      setBusy(false);
    }
  };

  const state = notice
    ? selfFilingState({
        signRequestedOn: notice.sign_requested_on,
        guidedOn: notice.guided_on,
        postedOn: notice.posted_on,
      })
    : null;

  return (
    <div className="rounded-xl border border-border p-3">
      <h4 className="mb-1 text-sm font-bold">契約機関に関する届出（参考様式1の5・新たな契約の締結）</h4>
      <p className="mb-3 text-[11px] leading-relaxed text-muted">
        新しい所属機関との契約について、本人が入管へ提出する届出です。
        外国人情報と所属機関の情報を転記したExcelを作成します（新たな契約を締結した年月日＝雇用開始日）。
        従前の機関・③署名・④連絡先・⑤提出者・⑥届出年月日は空欄のままなので、
        必要に応じてExcelの編集または手書きで記入してください。
        作成すると随時報告書のページに移り、署名依頼中・完了の状況を記録できます。
      </p>
      {notice && state && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`rounded-full px-2.5 py-0.5 font-bold ${
              state.done
                ? "bg-status-approved-bg text-status-approved-fg"
                : "bg-status-notice-bg text-status-notice-fg"
            }`}
          >
            {state.label}
          </span>
          <Link href={`/resignations/contract-org?focus=${notice.id}`} className="text-brand underline">
            随時報告書の記録を開く
          </Link>
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}
      <Button fullWidth icon={<FileSpreadsheet size={18} />} onClick={download} disabled={busy}>
        {busy ? "作成中…" : "届出のExcelを作成"}
      </Button>
    </div>
  );
}

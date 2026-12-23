"use client";

import { effectiveResidencePeriod } from "@/lib/residence-card";
import { listSupportEnds } from "@/lib/supabase/queries/support-end";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { buildMailTable, mailFeeForWorker, type MailTableRow } from "@/lib/immigration-mail-table";
import { listMailsForTable } from "@/lib/supabase/queries/mail-notifications";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  Loader2,
  MailWarning,
  Printer,
  Search,
  ShieldCheck,
  Square,
  TriangleAlert,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import {
  SSW_CANCEL_TODO_TITLE,
  SSW_JOIN_TODO_TITLE,
  isSswInsuranceTarget,
  isSswLeaverInsured,
  slashDate,
  sswInsuranceExpiryState,
  isSswStillInsured,
  sswLeaverCancelState,
  sswInsuranceMonths,
  sswPremium,
  sswApplyMaxMonths,
  sswBilledPremium,
  type SswLeaverCancelState,
} from "@/lib/ssw-insurance";
import {
  ensureSswTodo,
  listSswBillingInfo,
  type SswBillingInfo,
} from "@/lib/supabase/queries/ssw-insurance";
import { displayTodoNo } from "@/lib/todo";
import { estimateHref, pickEstimateChecklist } from "@/lib/estimate-summary";
import { listPrepChecklistBriefs, type PrepChecklistBrief } from "@/lib/supabase/queries/application-prep";
import { CopyButton } from "@/components/ui/CopyButton";
import { PermitInvoiceCell } from "@/components/sales/PermitInvoiceCell";
import { buildPermitInvoice } from "@/lib/permit-invoice";
import { stampFeePayerLabel } from "@/lib/stamp-fee";
import { normalizeOrganizationIntake } from "@/lib/organization-intake";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { setWorkerRecurringSalesNo, updateWorker } from "@/lib/supabase/queries/workers";
import { updateOrganization } from "@/lib/supabase/queries/organizations";
import {
  listPermitHistory,
  listInReviewWorkerIds,
  listPermitContentsByMonth,
  listPermitStampAppsByMonth,
  updateApplicationRow,
  type GrantedPermit,
  type PermitStampApp,
} from "@/lib/supabase/queries/applications";
import { effectivePermitForMonth } from "@/lib/billing-permits";
import {
  createSalesNoEntry,
  listWorkerSalesNos,
  setSalesEntryFreeeNo,
  setSalesEntryFreeeSalesRegistered,
  type WorkerSalesNos,
} from "@/lib/supabase/queries/sales";
import {
  createReferralFeeForSalesNo,
  listWorkerReferralFees,
  updateReferralFee,
  type WorkerReferralFee,
} from "@/lib/supabase/queries/referrals";
import { listApplicationWorkerOrgKeys } from "@/lib/supabase/queries/jobs";
import { referralWorkerOrgKey } from "@/lib/referral-ledger-status";
import {
  addMonthlySupportRegistration,
  clearMonthlySupportRegistration,
  deleteMonthlySupportRegistration,
  listMonthlySupportRegistrations,
  upsertMonthlySupportNoCharge,
  upsertMonthlySupportNote,
} from "@/lib/supabase/queries/sales";
import {
  deleteOrgInvoice,
  listOrgInvoices,
  listOrgInvoicesByMonth,
  listUnpaidInvoiceOrgIds,
  listPaidOrgInvoices,
  stampOrgInvoice,
  updateOrgInvoice,
  upsertOrgInvoice,
} from "@/lib/supabase/queries/org-invoices";
import {
  countInvoicesCreated,
  countRemindersSent,
  invoiceCreatedMap,
  isInvoiceCreated,
  reminderSentMap,
} from "@/lib/invoice-status";
import { dbErrorMessage, errorMessage } from "@/lib/errors";
import type { MonthlySupportRegistration, OrgInvoice } from "@/types/db";
import {
  dailyFee,
  formatSalesYen,
  mdText,
  monthEnd,
  taxBreakdownMatches,
  taxFromExcl,
  ymdText,
} from "@/lib/sales";
import { reminderTotal, type ReminderInvoiceRow } from "@/lib/reminder-letter";
import {
  billingExclusionReason,
  isSupportScopeMissing,
  supportScopeFixPatch,
  currentMonth,
  daysText,
  invoiceBilledOn,
  referralBilledOnPatch,
  referralPaidOnFromInvoices,
  invoiceDueOn,
  isMonthStr,
  leftThisMonthRows,
  monthLabel,
  monthRange,
  markBeforeSsw2,
  permittedThisMonthRows,
  periodText,
  prevDay,
  recurringSalesNoForRow,
  ssw2SupportEndOnFirstDay,
  summarizeMonthlyBilling,
  supportedBeforeSsw2,
  type BillingOrg,
  employmentStartForOrg,
  implausibleDateNote,
  sortRowsByEmploymentStart,
  type BillingWorker,
  type MonthlyBillingOrg,
  type MonthlyBillingRow,
} from "@/lib/monthly-billing";
import {
  billingFileName,
  monthlyBillingSheets,
  orgBillingSheets,
  type StampFeeSheetRow,
} from "@/lib/monthly-billing-sheets";
import { buildXlsx, downloadBlob } from "@/lib/xlsx-export";
import { InvoicePdfCheck } from "./InvoicePdfCheck";
import { employmentStartInRange, employmentStartPrintUrl, leavingPrintUrl } from "@/lib/worker-print-filter";
import { formatAmountInput, formatAmountWhileTyping } from "@/lib/amount-format";
import { openCaseWindow } from "@/lib/case-window";

// 月末の請求書作成。年月を選ぶと、その月に1日でも在籍していた支援対象者を
// 所属機関ごとに並べ、支援費の請求額（満額・日割り）を出す。
// 所属機関へ在籍名簿をメールで送るため、エクセルで書き出せる。

// 選んだ対象の年月の保存キー（タブ内で保持し、ページを離れて戻っても選択が消えないように）
const MONTH_STORE_KEY = "monthly-billing-month";
// 名簿の並び替えの保存キー（毎回指定し直さなくて済むよう、ブラウザに保存して次回も同じ並びで開く）
const SORT_STORE_KEY = "monthly-billing-sort";
type SortDir = "asc" | "desc" | null;
interface SortPrefs {
  employment: SortDir; // 雇用開始日の並び順（既定）
  recurring: SortDir; // 定期売上No.の並び順
  permit: SortDir; // 許可売上No.の並び順
  daily: boolean; // 日割り計算の人を先頭にまとめるか
}
export function MonthlyBillingSection({
  workers,
  organizations,
  today,
  canEdit,
}: {
  workers: BillingWorker[];
  organizations: BillingOrg[];
  today: string;
  canEdit: boolean;
}) {
  const [month, setMonth] = useState(() => currentMonth(today));
  const [openOrgId, setOpenOrgId] = useState<string | null>(null);

  // 選んだ年月はタブを閉じるまで保持する（ページを離れて戻っても今月に戻らないように）。
  // 新しいタブ・ブラウザを開き直したときは今月に戻る
  useEffect(() => {
    // レンダー中の同期setStateを避けるため、反映はマイクロタスクで行う
    void Promise.resolve().then(() => {
      const saved = window.sessionStorage.getItem(MONTH_STORE_KEY);
      if (saved && isMonthStr(saved)) setMonth(saved);
    });
  }, []);
  const changeMonth = (value: string) => {
    setMonth(value);
    try {
      window.sessionStorage.setItem(MONTH_STORE_KEY, value);
    } catch {
      /* プライベートブラウズなどで保存できなくても画面は動かす */
    }
  };
  const [salesNos, setSalesNos] = useState<Record<string, string>>({});
  // 在籍名簿の既定の並び順は雇用開始日の古い順（asc）。null=氏名順・desc=新しい順
  const [employmentSort, setEmploymentSort] = useState<SortDir>("asc");
  // 定期売上No.の並び順（null=氏名順・asc=昇順・desc=降順）
  const [salesNoSort, setSalesNoSort] = useState<SortDir>(null);
  // 許可売上No.の並び順（降順は「これから入力する人」が先頭に来る）
  const [permitNoSort, setPermitNoSort] = useState<SortDir>(null);
  // 日割り計算の人を先頭にまとめて表示するか（freeeの定期売上の調整をまとめて確認する用）
  const [groupDaily, setGroupDaily] = useState(false);
  // 保存しておいた並び替えを次回も使う（毎回指定し直さなくて済むように）
  useEffect(() => {
    // レンダー中の同期setStateを避けるため、反映はマイクロタスクで行う
    void Promise.resolve().then(() => {
      try {
        const raw = window.localStorage.getItem(SORT_STORE_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<Record<keyof SortPrefs, unknown>>;
        if (saved.recurring === "asc" || saved.recurring === "desc") {
          setSalesNoSort(saved.recurring);
          setEmploymentSort(null);
        } else if (saved.permit === "asc" || saved.permit === "desc") {
          setPermitNoSort(saved.permit);
          setEmploymentSort(null);
        } else if (saved.employment === null) {
          // 氏名順を選んで保存していたときはそのまま
          setEmploymentSort(null);
        } else if (saved.employment === "desc") {
          setEmploymentSort("desc");
        }
        if (saved.daily === true) setGroupDaily(true);
      } catch {
        /* 壊れた保存値は無視して氏名順で出す */
      }
    });
  }, []);
  const saveSortPrefs = (prefs: SortPrefs) => {
    try {
      window.localStorage.setItem(SORT_STORE_KEY, JSON.stringify(prefs));
    } catch {
      /* プライベートブラウズなどで保存できなくても並び替え自体は動かす */
    }
  };
  // 雇用開始日・定期売上No.・許可売上No.の並び替えは同時には使えない（後から押したほうを使う）
  const cycleEmploymentSort = () => {
    const next: SortDir =
      employmentSort === "asc" ? "desc" : employmentSort === "desc" ? null : "asc";
    setEmploymentSort(next);
    setSalesNoSort(null);
    setPermitNoSort(null);
    saveSortPrefs({ employment: next, recurring: null, permit: null, daily: groupDaily });
  };
  const cycleSalesNoSort = () => {
    const next: SortDir = salesNoSort === null ? "asc" : salesNoSort === "asc" ? "desc" : null;
    setSalesNoSort(next);
    setPermitNoSort(null);
    setEmploymentSort(next === null ? "asc" : null);
    saveSortPrefs({
      employment: next === null ? "asc" : null,
      recurring: next,
      permit: null,
      daily: groupDaily,
    });
  };
  // 許可売上No.は降順から始める（未入力の人が先頭に来て、入力漏れに気づけるように）
  const cyclePermitNoSort = () => {
    const next: SortDir = permitNoSort === null ? "desc" : permitNoSort === "desc" ? "asc" : null;
    setPermitNoSort(next);
    setSalesNoSort(null);
    setEmploymentSort(next === null ? "asc" : null);
    saveSortPrefs({
      employment: next === null ? "asc" : null,
      recurring: null,
      permit: next,
      daily: groupDaily,
    });
  };
  const toggleGroupDaily = () => {
    const next = !groupDaily;
    setGroupDaily(next);
    saveSortPrefs({
      employment: employmentSort,
      recurring: permitNoSort ? null : salesNoSort,
      permit: permitNoSort,
      daily: next,
    });
  };
  // このページで登録した支援代（月額）。organization_id → 数字だけの文字列
  const [orgFees, setOrgFees] = useState<Record<string, string>>({});
  const [feeDraft, setFeeDraft] = useState("");
  // 案件のリンク（freee販売の機関の案件ページ）。このページで登録した内容を優先して出す
  const [orgCaseUrls, setOrgCaseUrls] = useState<Record<string, string>>({});
  const [feeSaving, setFeeSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 在留許可の履歴（外国人ごと）。更新許可で許可日が進んでも過去の月が変わらないようにする
  const [permitHistory, setPermitHistory] = useState<Record<string, GrantedPermit[]>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      // 在留資格の履歴で「削除」した許可は外す
      listPermitHistory(createClient())
        .then((rows) => {
          if (cancelled) return;
          const byWorker: Record<string, GrantedPermit[]> = {};
          for (const r of rows) (byWorker[r.workerId] ??= []).push(r);
          setPermitHistory(byWorker);
        })
        .catch((err) => {
          // 取れないと更新許可の人が過去の月から抜け落ちるため、黙って続けずに知らせる
          // （集計自体は現在の許可日で続ける）
          if (cancelled) return;
          setPermitHistory({});
          setError(
            errorMessage(
              err,
              "在留許可の履歴を読み込めませんでした（更新許可の方が過去の月の名簿から抜ける場合があります）",
            ),
          );
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 審査中の申請（受付済みでまだ許可・取下げになっていない）がある外国人。
  // 対応状況の欄が「審査中」になっていなくても、入管申請の記録から審査中のマークを出す
  const [inReviewIds, setInReviewIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listInReviewWorkerIds(createClient())
        .then((ids) => {
          if (!cancelled) setInReviewIds(ids);
        })
        .catch(() => {
          // 取れなくても名簿は使える（その場合は対応状況の欄だけで判定する）
          if (!cancelled) setInReviewIds(new Set());
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 未入金（対象の年月より前の請求で残額があるもの）が残っている機関。
  // 機関名の横に「未入金あり」を出す。入金を記録したら読み込み直す
  const [unpaidOrgIds, setUnpaidOrgIds] = useState<Set<string>>(new Set());
  const [unpaidReloadKey, setUnpaidReloadKey] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listUnpaidInvoiceOrgIds(createClient(), month)
        .then((ids) => {
          if (!cancelled) setUnpaidOrgIds(ids);
        })
        .catch(() => {
          // 台帳が未作成でも名簿は使えるようにする
          if (!cancelled) setUnpaidOrgIds(new Set());
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [month, unpaidReloadKey]);

  // 随時報告書の「支援委託終了の記録」の終了年月日（外国人ごとにいちばん新しいもの）。
  // 終了年月日までの支援代を請求するため、集計に渡す
  const [supportEndedOn, setSupportEndedOn] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listSupportEnds(createClient())
        .then((rows) => {
          const map: Record<string, string> = {};
          for (const r of rows) {
            if (!r.worker_id || !r.ended_on) continue;
            if (!map[r.worker_id] || r.ended_on > map[r.worker_id]) map[r.worker_id] = r.ended_on;
          }
          if (!cancelled) setSupportEndedOn(map);
        })
        .catch(() => {
          // 記録が読めなくても名簿は使えるようにする
          if (!cancelled) setSupportEndedOn({});
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 支援区分の変え忘れをこの画面で直した人（保存した内容を名簿にすぐ反映する）
  const [supportFixes, setSupportFixes] = useState<Record<string, ReturnType<typeof supportScopeFixPatch>>>({});
  const [supportFixBusy, setSupportFixBusy] = useState<string | null>(null);

  // 定期売上No. は画面で編集した内容を優先して集計に反映する
  const merged = useMemo(
    () =>
      workers.map((w0) => {
        const w = supportFixes[w0.id] ? { ...w0, ...supportFixes[w0.id] } : w0;
        const withNo =
          salesNos[w.id] === undefined ? w : { ...w, recurring_sales_no: salesNos[w.id] };
        const next = supportEndedOn[w.id] ? { ...withNo, support_ended_on: supportEndedOn[w.id] } : withNo;
        // 特定技能2号（移行準備を含む）になった人で、2号の許可日が対象月より後なら、
        // その月はまだ1号として支援していたので支援対象として載せる（支援委託の終了は許可日の前日）。
        // ただし、その月の時点の在留資格が履歴（申請一覧の許可欄・在留資格の履歴・在留カードの記録）から
        // 分かるときだけ。分からない（2号のまま）なら載せず、「名簿に載っていない人」に理由を出す
        const beforeSsw2 = supportedBeforeSsw2(w, month);
        const withSsw2 = (v: BillingWorker): BillingWorker => {
          if (!beforeSsw2) return v;
          return markBeforeSsw2(v) ?? { ...v, before_ssw2_unknown: true };
        };
        // 現在の許可日が対象月より後なら、その月の時点で有効だった許可に置き換える。
        // 更新許可で日付が進んだ人が、過去の月の名簿から消えないようにする
        const permits = permitHistory[w.id];
        if (!permits || (next.residence_permit_date ?? "") <= monthEnd(`${month}-01`)) {
          return withSsw2(next);
        }
        const asOf = effectivePermitForMonth(permits, month);
        if (!asOf) return withSsw2(next);
        // あとの更新許可から在籍を割り出しただけのときは、在留許可日は実際の値のまま。
        // 名簿・エクセル・当月許可者リストに実際の許可日を出すため、在籍の印だけ立てる
        if (asOf.estimated) return withSsw2({ ...next, resident_before_month: true });
        return withSsw2({
          ...next,
          residence_permit_date: asOf.permitDate,
          residence_status: asOf.visa || next.residence_status,
        });
      }),
    [workers, supportFixes, salesNos, permitHistory, month, supportEndedOn],
  );
  // 支援代（月額）もこのページで登録した内容を優先して集計に反映する
  const mergedOrgs = useMemo(
    () =>
      organizations.map((o) =>
        orgFees[o.id] === undefined
          ? o
          : { ...o, intake: { ...(o.intake ?? {}), support_fee: orgFees[o.id] } },
      ),
    [organizations, orgFees],
  );
  // ◯月分の支援代をfreeeに登録した記録（worker_id → 記録）。対象の年月ごとに読み込む。
  // 集計（billing）が「請求しない」の記録を参照するため、ここで先に宣言する
  const [regs, setRegs] = useState<Record<string, MonthlySupportRegistration>>({});

  // 「この月の支援代を請求しない」と記録した外国人（0円・区分「請求しない」で集計する）
  const noChargeIds = useMemo(
    () =>
      new Set(
        Object.values(regs)
          .filter((r) => r.no_charge)
          .map((r) => r.worker_id),
      ),
    [regs],
  );
  const billing = useMemo(
    () => summarizeMonthlyBilling(merged, mergedOrgs, month, noChargeIds),
    [merged, mergedOrgs, month, noChargeIds],
  );

  // 支援対象なのに名簿に載っていない人と、その理由（「なぜ出てこない？」をここで確認できる）
  // 特定技能総合保険の負担（会社負担 / 外国人負担）。保険No.の出し分けに使う
  const insuranceBurdenOf = (organizationId: string): string =>
    mergedOrgs.find((o) => o.id === organizationId)?.intake?.ssw_insurance_burden ?? "";

  // 案件のリンク（freee販売のその機関の案件ページ。所属機関の決算・売上タブと同じ内容）
  const caseUrlOf = (organizationId: string): string =>
    (
      orgCaseUrls[organizationId] ??
      organizations.find((o) => o.id === organizationId)?.intake?.freee_case_url ??
      ""
    ).trim();

  const orgNameById = useMemo(
    () => new Map(mergedOrgs.map((o) => [o.id, o.name])),
    [mergedOrgs],
  );
  const excluded = useMemo(
    () =>
      merged
        .map((w) => ({ worker: w, reason: billingExclusionReason(w, month) }))
        .filter((x): x is { worker: BillingWorker; reason: string } => x.reason !== null)
        .sort((a, b) => {
          const ao = orgNameById.get(a.worker.current_organization_id ?? "") ?? "";
          const bo = orgNameById.get(b.worker.current_organization_id ?? "") ?? "";
          return ao.localeCompare(bo, "ja") || a.worker.name.localeCompare(b.worker.name, "ja");
        }),
    [merged, month, orgNameById],
  );
  const [showExcluded, setShowExcluded] = useState(false);
  // 変え忘れの一覧はふだん閉じておき、見出し（人数）だけ出す
  const [showSupportMissing, setShowSupportMissing] = useState(false);
  // 支援区分（申請準備中の状態）の変え忘れで名簿に載っていない人。請求漏れになるので目立つ枠で出す（一覧は開閉できる）
  const supportMissing = useMemo(
    () => excluded.filter(({ worker }) => isSupportScopeMissing(worker, month)),
    [excluded, month],
  );
  async function fixSupportScope(worker: BillingWorker) {
    const patch = supportScopeFixPatch(worker);
    const what = patch.status ? "状態を「在籍中」・支援区分を「支援対象」" : "支援区分を「支援対象」";
    if (!window.confirm(`${worker.name} さんの${what}にします。よろしいですか？`)) return;
    setSupportFixBusy(worker.id);
    try {
      await updateWorker(createClient(), worker.id, patch);
      setSupportFixes((prev) => ({ ...prev, [worker.id]: patch }));
    } catch (err) {
      setError(errorMessage(err, "状態・支援区分の保存に失敗しました"));
    } finally {
      setSupportFixBusy(null);
    }
  }

  // 当月に在留許可が下りた人・当月に退職した人（所属機関をまたいだ一覧）。
  // エクセルの「当月許可者」「当月退職者」シートと同じ中身を画面でも見られるようにする
  const permittedRows = useMemo(() => permittedThisMonthRows(billing), [billing]);
  const leftRows = useMemo(() => leftThisMonthRows(billing), [billing]);
  const [showPermitted, setShowPermitted] = useState(false);
  const [showLeft, setShowLeft] = useState(false);

  // 当月許可者リストの所属機関の並び替え（押すたびに 機関順 → 機関の逆順 → 許可日順）。
  // 機関順のときも、同じ機関の中は許可日の古い順のまま
  const [permittedOrgSort, setPermittedOrgSort] = useState<SortDir>(null);
  const cyclePermittedOrgSort = () =>
    setPermittedOrgSort((v) => (v === null ? "asc" : v === "asc" ? "desc" : null));
  const sortedPermittedRows = useMemo(() => {
    if (!permittedOrgSort) return permittedRows;
    const dir = permittedOrgSort === "asc" ? 1 : -1;
    return [...permittedRows].sort(
      (a, b) =>
        dir * a.org.organizationName.localeCompare(b.org.organizationName, "ja") ||
        (a.row.worker.residence_permit_date ?? "").localeCompare(
          b.row.worker.residence_permit_date ?? "",
        ) ||
        a.row.worker.name.localeCompare(b.row.worker.name, "ja"),
    );
  }, [permittedRows, permittedOrgSort]);

  // 当月退職者・当月許可者の特定技能総合保険（加入の記録と、加入手続き・解約手続きのTODO）。
  // それぞれのリストを開いたときに、その人たちの分だけ読む。TODOを作ったら読み直す
  const [sswInfo, setSswInfo] = useState<Map<string, SswBillingInfo>>(new Map());
  const [sswInfoKey, setSswInfoKey] = useState(0);
  const [sswTodoBusy, setSswTodoBusy] = useState<string | null>(null);
  const sswWorkerIds = useMemo(() => {
    const ids = new Set<string>();
    if (showLeft) for (const { row } of leftRows) ids.add(row.worker.id);
    if (showPermitted) for (const { row } of permittedRows) ids.add(row.worker.id);
    return [...ids].sort().join(",");
  }, [showLeft, leftRows, showPermitted, permittedRows]);
  useEffect(() => {
    if (!sswWorkerIds) return;
    let cancelled = false;
    void Promise.resolve().then(() =>
      listSswBillingInfo(createClient(), sswWorkerIds.split(","))
        .then((map) => {
          if (!cancelled) setSswInfo(map);
        })
        .catch((err) => {
          if (cancelled) return;
          setError(
            dbErrorMessage(err, "0139_ssw_insurance.sql", "特定技能総合保険の加入状況を読み込めませんでした"),
          );
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [sswWorkerIds, sswInfoKey]);
  // 退職した人ごとの解約手続きの状態（未加入／解約できる／TODOあり など）
  const leaverStates = useMemo(() => {
    const map = new Map<string, SswLeaverCancelState>();
    for (const { row } of leftRows) {
      const info = sswInfo.get(row.worker.id);
      if (!info) continue;
      map.set(row.worker.id, sswLeaverCancelState(info.worker, info.cancelTodo, today));
    }
    return map;
  }, [leftRows, sswInfo, today]);
  const leaverInsuredCount = useMemo(
    () => [...leaverStates.values()].filter(isSswLeaverInsured).length,
    [leaverStates],
  );
  // 解約TODOをまだ作っていない加入者（「加入者全員の解約TODOを作る」の対象）
  const leaverCancelableIds = useMemo(
    () => [...leaverStates.entries()].filter(([, st]) => st.kind === "cancelable").map(([id]) => id),
    [leaverStates],
  );
  // 当月許可者のうち、所属機関が会社負担で加入手続きのTODOがまだ無い（または完了済みの）人。
  // 特定技能2号は加入できないので対象にしない
  const burdenByOrg = useMemo(
    () => new Map(mergedOrgs.map((o) => [o.id, o.intake?.ssw_insurance_burden ?? ""])),
    [mergedOrgs],
  );
  const permittedJoinableIds = useMemo(
    () =>
      permittedRows
        .filter(({ org, row }) => {
          // 加入TODOを作るのは在留資格が「特定技能1号」「特定技能1号更新」の人だけ
          // （特定活動（特定技能1号移行準備）・特定技能2号は対象外）
          if (!isSswInsuranceTarget(row.worker.residence_status ?? "")) return false;
          if (burdenByOrg.get(org.organizationId) !== "会社負担") return false;
          const info = sswInfo.get(row.worker.id);
          // 保険の期限がまだ残っている人（更新許可の人に多い）は、作ると二重加入になるので除く
          return !!info && !isSswStillInsured(info.worker, today) && (!info.joinTodo || info.joinTodo.done);
        })
        .map(({ row }) => row.worker.id),
    [permittedRows, sswInfo, burdenByOrg, today],
  );
  // 特定技能総合保険のTODO（加入手続き・解約手続き）を作る（同じ内容の未完了のTODOがあれば増やさない）
  const makeSswTodos = async (
    workerIds: string[],
    title: typeof SSW_JOIN_TODO_TITLE | typeof SSW_CANCEL_TODO_TITLE,
  ) => {
    if (workerIds.length === 0) return;
    setError(null);
    setSswTodoBusy(workerIds.length === 1 ? workerIds[0] : "all");
    try {
      const supabase = createClient();
      for (const id of workerIds) await ensureSswTodo(supabase, id, title);
      setSswInfoKey((k) => k + 1);
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0139_ssw_insurance.sql",
          title === SSW_CANCEL_TODO_TITLE ? "解約手続きのTODOを作れませんでした" : "加入手続きのTODOを作れませんでした",
        ),
      );
    } finally {
      setSswTodoBusy(null);
    }
  };
  const makeLeaverCancelTodos = (workerIds: string[]) => makeSswTodos(workerIds, SSW_CANCEL_TODO_TITLE);
  const makePermittedJoinTodos = (workerIds: string[]) => makeSswTodos(workerIds, SSW_JOIN_TODO_TITLE);

  // 月末の作業の進み具合（organization_id → 日付）。対象の年月ごとに読み込む。
  // 請求書は「この機関のみ」でエクセルを出したとき、督促状は印刷を開いたときに
  // 自動で記録され、どちらもボタンで手直しできる
  const [invoiceCreatedOn, setInvoiceCreatedOn] = useState<Record<string, string>>({});
  const [reminderSentOn, setReminderSentOn] = useState<Record<string, string>>({});
  const [createdBusyId, setCreatedBusyId] = useState<string | null>(null);
  const [reminderBusyId, setReminderBusyId] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      // 前の月の状態が残らないよう、読み込み前に空にする
      if (!cancelled) {
        setInvoiceCreatedOn({});
        setReminderSentOn({});
      }
      return listOrgInvoicesByMonth(createClient(), month)
        .then((rows) => {
          if (cancelled) return;
          setInvoiceCreatedOn(invoiceCreatedMap(rows));
          setReminderSentOn(reminderSentMap(rows));
        })
        .catch((err) => {
          if (cancelled) return;
          setError(
            dbErrorMessage(
              err,
              "0075_org_invoice_created_on.sql / 0076_org_invoice_reminder_sent_on.sql",
              errorMessage(err, "請求書・督促状の状況の読み込みに失敗しました"),
            ),
          );
        });
    });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const invoiceProgress = useMemo(
    () => countInvoicesCreated(billing.orgs.map((o) => o.organizationId), invoiceCreatedOn),
    [billing.orgs, invoiceCreatedOn],
  );
  const reminderCount = useMemo(
    () => countRemindersSent(billing.orgs.map((o) => o.organizationId), reminderSentOn),
    [billing.orgs, reminderSentOn],
  );

  // 請求書を作成した／取り消した、を記録する
  const markInvoiceCreated = async (organizationId: string, created: boolean) => {
    if (!organizationId) return;
    setCreatedBusyId(organizationId);
    setError(null);
    try {
      const row = await stampOrgInvoice(createClient(), {
        organization_id: organizationId,
        month,
        billed_on: invoiceBilledOn(month),
        due_on: invoiceDueOn(month),
        invoice_created_on: created ? today : null,
      });
      setInvoiceCreatedOn((prev) => {
        const next = { ...prev };
        if (row.invoice_created_on) next[organizationId] = row.invoice_created_on;
        else delete next[organizationId];
        return next;
      });
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0075_org_invoice_created_on.sql",
          errorMessage(err, "請求書の作成状況の保存に失敗しました"),
        ),
      );
    } finally {
      setCreatedBusyId(null);
    }
  };

  // 督促状を発行した／取り消した、を記録する
  const markReminderSent = async (organizationId: string, sent: boolean) => {
    if (!organizationId) return;
    setReminderBusyId(organizationId);
    setError(null);
    try {
      const row = await stampOrgInvoice(createClient(), {
        organization_id: organizationId,
        month,
        billed_on: invoiceBilledOn(month),
        due_on: invoiceDueOn(month),
        reminder_sent_on: sent ? today : null,
      });
      setReminderSentOn((prev) => {
        const next = { ...prev };
        if (row.reminder_sent_on) next[organizationId] = row.reminder_sent_on;
        else delete next[organizationId];
        return next;
      });
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0076_org_invoice_reminder_sent_on.sql",
          errorMessage(err, "督促状の発行状況の保存に失敗しました"),
        ),
      );
    } finally {
      setReminderBusyId(null);
    }
  };

  // 所属機関名での絞り込み（空白の有無・大文字小文字は無視して部分一致）
  const [orgQuery, setOrgQuery] = useState("");
  // 請求書がまだの機関だけを出す（月末に残りを片づけるとき用）
  const [onlyUncreated, setOnlyUncreated] = useState(false);
  // 督促状を出した機関だけを出す（未入金の追いかけ用）
  const [onlyReminded, setOnlyReminded] = useState(false);
  const visibleOrgs = useMemo(() => {
    const normalize = (s: string) => s.replace(/[\s　]/g, "").toLowerCase();
    const q = normalize(orgQuery);
    let orgs = billing.orgs;
    if (q) orgs = orgs.filter((o) => normalize(o.organizationName).includes(q));
    if (onlyUncreated) orgs = orgs.filter((o) => !isInvoiceCreated(invoiceCreatedOn, o.organizationId));
    if (onlyReminded) orgs = orgs.filter((o) => Boolean(reminderSentOn[o.organizationId]));
    return orgs;
  }, [billing.orgs, orgQuery, onlyUncreated, onlyReminded, invoiceCreatedOn, reminderSentOn]);

  // 名簿の並び替え。既定は雇用開始日の古い順で、雇用開始日・定期売上No.
  // （転職者の行は表示している過去の番号）・許可売上No. のどれかで並べ替える。
  // 「日割りを上へ」を選んだら日割りの行を先頭に寄せる。未登録は常に最後
  const sortRows = (rows: MonthlyBillingRow[], organizationId: string): MonthlyBillingRow[] => {
    const byName = (a: MonthlyBillingRow, b: MonthlyBillingRow) =>
      a.worker.name.localeCompare(b.worker.name, "ja");
    let sorted = [...rows];
    if (employmentSort) {
      // 既定の並び。雇用開始日の古い順（未登録は最後・同じ日は氏名順）
      sorted = sortRowsByEmploymentStart(sorted, organizationId, employmentSort);
    } else if (salesNoSort) {
      sorted.sort((a, b) => {
        const av = recurringSalesNoForRow(a, organizationId) || "";
        const bv = recurringSalesNoForRow(b, organizationId) || "";
        if (!av && !bv) return byName(a, b);
        if (!av) return 1;
        if (!bv) return -1;
        const cmp = av.localeCompare(bv, "ja");
        return salesNoSort === "asc" ? cmp : -cmp;
      });
    } else if (permitNoSort) {
      // 0=当月許可なのに未入力（これから入れる人）→ 1=番号あり → 2=それ以外
      const rank = (r: MonthlyBillingRow): number => {
        if (salesNos2[r.worker.id]?.permit?.freeeNo) return 1;
        return permitInMonth(r.worker.residence_permit_date) && !r.transferredOut ? 0 : 2;
      };
      sorted.sort((a, b) => {
        const ra = rank(a);
        const rb = rank(b);
        if (ra !== rb) return ra - rb;
        if (ra !== 1) return byName(a, b);
        const av = salesNos2[a.worker.id]?.permit?.freeeNo ?? "";
        const bv = salesNos2[b.worker.id]?.permit?.freeeNo ?? "";
        const cmp = av.localeCompare(bv, "ja");
        return permitNoSort === "asc" ? cmp : -cmp;
      });
    }
    if (groupDaily) {
      // 選んだ並び順は保ったまま、日割りの行だけ先頭へ寄せる
      sorted = [
        ...sorted.filter((r) => r.kind.includes("日割")),
        ...sorted.filter((r) => !r.kind.includes("日割")),
      ];
    }
    return sorted;
  };

  // 対象月に許可が下りた申請の「申請内容」（worker_id → 在留資格の変更許可／在留期間の更新許可）。
  // 備考で新規と更新を書き分けるために使う
  const [permitContents, setPermitContents] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listPermitContentsByMonth(createClient(), month)
        .then((map) => {
          if (!cancelled) setPermitContents(map);
        })
        .catch(() => {
          // 取れなくても備考は作れる（その場合はすべて新規側に並ぶ）
          if (!cancelled) setPermitContents({});
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [month]);

  // 対象月に許可が下りた申請の、許可のときに入れた収入印紙代（worker_id → 円）。
  // null は印紙代の列（0213）が読めなかったとき
  // 申請ID も持っておき、当月許可者リストで印紙代をその場で入れて保存できるようにする
  const [permitStampApps, setPermitStampApps] = useState<Record<string, PermitStampApp> | null>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listPermitStampAppsByMonth(createClient(), month)
        .then((map) => {
          if (!cancelled) setPermitStampApps(map);
        })
        .catch(() => {
          if (!cancelled) setPermitStampApps(null);
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [month]);
  const permitStampFees = useMemo<Record<string, number | null> | null>(
    () =>
      permitStampApps === null
        ? null
        : Object.fromEntries(Object.entries(permitStampApps).map(([k, v]) => [k, v.amount])),
    [permitStampApps],
  );
  // 入管メール通知を申請ごとにまとめた表（手数料＝収入印紙代を当月許可者リストに出すため）。
  // 読めなくても名簿は使える（手数料が出ないだけ）
  const [mailRows, setMailRows] = useState<MailTableRow[]>([]);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listMailsForTable(createClient())
        .then((mails) => {
          if (!cancelled) setMailRows(buildMailTable(mails));
        })
        .catch(() => undefined),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  // 当月許可者リストで入れた収入印紙代を、許可の申請に保存する（申請詳細の「許可後の印紙代」と同じ欄）
  const saveStampFee = async (workerId: string, amount: number | null) => {
    const app = permitStampApps?.[workerId];
    if (!app) return;
    setPermitStampApps((prev) => (prev ? { ...prev, [workerId]: { ...app, amount } } : prev));
    try {
      await updateApplicationRow(createClient(), app.appId, { stampFeeAmount: amount ?? undefined });
    } catch (err) {
      setPermitStampApps((prev) => (prev ? { ...prev, [workerId]: app } : prev));
      setError(dbErrorMessage(err, "0213_application_stamp_fee_amount.sql", "印紙代の保存に失敗しました"));
    }
  };

  // 許可売上No.・保険No.（売上明細の伝票番号を1人1つにまとめたもの）。
  // 番号の実体は sales_entries なので、ここでの編集はその行を書き換える
  const [salesNos2, setSalesNos2] = useState<Record<string, WorkerSalesNos>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listWorkerSalesNos(createClient())
        .then((map) => {
          if (!cancelled) setSalesNos2(map);
        })
        .catch(() => {
          // 売上明細が未作成でも名簿は使えるようにする
          if (!cancelled) setSalesNos2({});
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 名簿から伝票番号を直したときは、その売上明細の行を書き換える。
  // 書き換える行がまだ無いとき（更新申請などで売上登録を通していない人）は、
  // 番号だけの明細をここで作ってから入れる
  const saveEntryNo = async (
    workerId: string,
    key: "permit" | "insurance",
    entryId: string,
    value: string,
    row: MonthlyBillingRow,
    organizationId: string,
  ) => {
    if (!entryId) {
      if (!value) return; // 空欄のまま離れただけなら何も作らない
      try {
        const itemName = key === "insurance" ? "特定技能総合保険" : "申請";
        const created = await createSalesNoEntry(createClient(), {
          workerId,
          organizationId: organizationId || null,
          kind: key === "insurance" ? "保険" : "申請",
          itemName,
          description: `${row.worker.name}さん　${itemName}`,
          freeeNo: value,
          registeredOn: today,
        });
        setSalesNos2((prev) => {
          const cur = prev[workerId] ?? { permit: null, insurance: null };
          return { ...prev, [workerId]: { ...cur, [key]: created } };
        });
      } catch (err) {
        setError(errorMessage(err, "売上No.の保存に失敗しました"));
        throw err; // セル側で「未保存」と出し、入力した番号を消さないため
      }
      return;
    }
    setSalesNos2((prev) => {
      const cur = prev[workerId];
      if (!cur?.[key]) return prev;
      return { ...prev, [workerId]: { ...cur, [key]: { ...cur[key], freeeNo: value } } };
    });
    try {
      await setSalesEntryFreeeNo(createClient(), entryId, value);
    } catch (err) {
      setError(errorMessage(err, "売上No.の保存に失敗しました"));
      throw err; // セル側で「未保存」と出し、入力した番号を消さないため
    }
  };

  // 許可売上No.・保険No.の「freee売上登録」ボタン（押した日を売上明細に記録。取消で消す）
  const toggleEntryRegistered = async (
    workerId: string,
    key: "permit" | "insurance",
    entryId: string,
    next: boolean,
  ) => {
    const on = next ? today : null;
    setError(null);
    try {
      await setSalesEntryFreeeSalesRegistered(createClient(), entryId, on);
      setSalesNos2((prev) => {
        const cur = prev[workerId];
        if (!cur?.[key]) return prev;
        return { ...prev, [workerId]: { ...cur, [key]: { ...cur[key], freeeSalesRegisteredOn: on } } };
      });
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0242_sales_entry_freee_sales_registered.sql",
          errorMessage(err, "freee売上登録の記録に失敗しました"),
        ),
      );
      throw err;
    }
  };

  // 紹介手数料No.（紹介手数料台帳 referral_fees の行と1対1）。
  // 「外国人|所属機関」の鍵で持ち、その機関の行にはその機関のあっせんの手数料だけを出す
  // （転職した人の前の機関の手数料が、新しい機関の行に出ないようにする）。
  // 名簿から番号を入れ、入金があったら入金年月日を記録する
  const [referralFees, setReferralFees] = useState<Record<string, WorkerReferralFee>>({});
  const [referralBusyKey, setReferralBusyKey] = useState<string | null>(null);
  // 申請準備のリストの要点（外国人ID → 新しい順）。収入印紙代の負担が決まっている人に見積書のリンクを出す
  const [prepBriefs, setPrepBriefs] = useState<Record<string, PrepChecklistBrief[]>>({});
  const [prepBriefsError, setPrepBriefsError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listPrepChecklistBriefs(createClient())
        .then((map) => {
          if (!cancelled) {
            setPrepBriefs(map);
            setPrepBriefsError("");
          }
        })
        .catch((err) => {
          // 読めなくても名簿は使えるようにする（リンクが出ないだけ）。
          // ただし印紙代の負担が「未設定」に見えてしまうので、読めなかった理由は当月許可者リストに出す
          if (!cancelled) {
            setPrepBriefs({});
            setPrepBriefsError(errorMessage(err, "申請準備のリストを読めませんでした"));
          }
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  // あっせん（応募）の記録がある「外国人|応募先の機関」の鍵。
  // null = 読み込み前・読めなかった（案内を出さない）
  const [appOrgKeys, setAppOrgKeys] = useState<Set<string> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listWorkerReferralFees(createClient())
        .then((map) => {
          if (!cancelled) setReferralFees(map);
        })
        .catch(() => {
          // 台帳が未作成でも名簿は使えるようにする
          if (!cancelled) setReferralFees({});
        }),
    );
    void Promise.resolve().then(() =>
      listApplicationWorkerOrgKeys(createClient())
        .then((keys) => {
          if (!cancelled) setAppOrgKeys(keys);
        })
        .catch(() => undefined),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 申請準備の「あっせんについて」で「無し」と理由を登録した人（todos.assen / assen_note）。
  // この人たちは求職一覧であっせんを記録する流れではないので、
  // 紹介手数料のマスには求職一覧への案内の代わりにその理由を出す
  const [assenNoneNotes, setAssenNoneNotes] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      createClient()
        .from("todos")
        .select("worker_id, assen_note, updated_at")
        .eq("assen", "なし")
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .then(({ data, error }) => {
          // 読めなくても名簿は使えるようにする（その場合は従来どおり求職一覧への案内を出す）
          if (cancelled || error) return;
          const map: Record<string, string> = {};
          for (const r of (data ?? []) as { worker_id: string | null; assen_note: string | null }[]) {
            const id = r.worker_id ?? "";
            const note = (r.assen_note ?? "").trim();
            if (!id || !note || map[id]) continue;
            map[id] = note; // いちばん新しい申請準備の理由を使う
          }
          setAssenNoneNotes(map);
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // その機関の行に出す紹介手数料（機関が合う行 → 無ければ機関未設定の古い行）
  const feeFor = (workerId: string, orgId: string): WorkerReferralFee | null =>
    referralFees[referralWorkerOrgKey(workerId, orgId)] ??
    referralFees[referralWorkerOrgKey(workerId, null)] ??
    null;
  // その手数料が入っている鍵（無ければ、これから作るときの機関つきの鍵）
  const feeKeyFor = (workerId: string, orgId: string): string => {
    if (referralFees[referralWorkerOrgKey(workerId, orgId)]) {
      return referralWorkerOrgKey(workerId, orgId);
    }
    if (referralFees[referralWorkerOrgKey(workerId, null)]) {
      return referralWorkerOrgKey(workerId, null);
    }
    return referralWorkerOrgKey(workerId, orgId);
  };

  // 紹介手数料No.を入れたとき。台帳に行が無ければ作り、あれば番号を書き換える
  // 番号を入れた＝freee販売に登録したので、台帳の請求年月日が空ならこの対象月の請求日を自動で入れる
  const saveReferralNo = async (row: MonthlyBillingRow, organizationId: string, value: string) => {
    const workerId = row.worker.id;
    const cur = feeFor(workerId, organizationId);
    const key = feeKeyFor(workerId, organizationId);
    if (!cur) {
      if (!value) return;
      try {
        const created = await createReferralFeeForSalesNo(createClient(), {
          workerId,
          organizationId: organizationId || null,
          workerName: row.worker.name,
          salesNo: value,
          billedOn: referralBilledOnPatch(null, month),
        });
        setReferralFees((prev) => ({ ...prev, [key]: created }));
      } catch (err) {
        setError(errorMessage(err, "紹介手数料No.の保存に失敗しました"));
      }
      return;
    }
    const billedOn = value ? referralBilledOnPatch(cur.billedOn, month) : cur.billedOn;
    setReferralFees((prev) => ({ ...prev, [key]: { ...cur, salesNo: value, billedOn } }));
    try {
      await updateReferralFee(createClient(), cur.feeId, {
        sales_no: value,
        ...(billedOn !== cur.billedOn ? { billed_on: billedOn } : {}),
      });
    } catch (err) {
      setError(errorMessage(err, "紹介手数料No.の保存に失敗しました"));
    }
  };

  // 紹介手数料の入金日を記録する（null で取り消し）。
  // 手数料管理簿（紹介手数料台帳）の入金年月日にそのまま入る
  const recordReferralPaid = async (
    workerId: string,
    organizationId: string,
    paidOn: string | null,
  ) => {
    const cur = feeFor(workerId, organizationId);
    if (!cur) return;
    const key = feeKeyFor(workerId, organizationId);
    setReferralBusyKey(key);
    // 請求年月日が空のまま入金を記録したときは、入金日を請求年月日にも入れる（未請求のままにしない）
    const billedOn = paidOn ? referralBilledOnPatch(cur.billedOn, month, paidOn) : cur.billedOn;
    setReferralFees((prev) => ({ ...prev, [key]: { ...cur, paidOn, billedOn } }));
    try {
      await updateReferralFee(createClient(), cur.feeId, {
        paid_on: paidOn,
        ...(billedOn !== cur.billedOn ? { billed_on: billedOn } : {}),
      });
    } catch (err) {
      setReferralFees((prev) => ({ ...prev, [key]: cur })); // 失敗したら戻す
      setError(errorMessage(err, "紹介手数料の入金の記録に失敗しました"));
    } finally {
      setReferralBusyKey(null);
    }
  };

  // 紹介手数料の請求年月日と同じ請求日の、その機関の請求（請求・入金の記録）が全額入金済みなら、
  // その入金日を紹介手数料の入金年月日として自動で記録する（2026-12-06）。
  // 入金を記録したら（unpaidReloadKey）読み込み直す
  const [paidInvoices, setPaidInvoices] = useState<Awaited<ReturnType<typeof listPaidOrgInvoices>> | null>(null);
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() =>
      listPaidOrgInvoices(createClient())
        .then((rows) => {
          if (!cancelled) setPaidInvoices(rows);
        })
        .catch(() => undefined), // 読めなくても名簿は使える（自動で入らないだけ）
    );
    return () => {
      cancelled = true;
    };
  }, [unpaidReloadKey]);
  const autoPaidTried = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!paidInvoices) return;
    const matches = Object.entries(referralPaidOnFromInvoices(referralFees, paidInvoices)).filter(
      ([key, paidOn]) => !autoPaidTried.current.has(`${key}|${paidOn}`),
    );
    if (matches.length === 0) return;
    for (const [key, paidOn] of matches) autoPaidTried.current.add(`${key}|${paidOn}`); // 失敗しても繰り返さない
    setReferralFees((prev) => {
      const next = { ...prev };
      for (const [key, paidOn] of matches) if (next[key]) next[key] = { ...next[key], paidOn };
      return next;
    });
    for (const [key, paidOn] of matches) {
      const fee = referralFees[key];
      if (!fee) continue;
      void updateReferralFee(createClient(), fee.feeId, { paid_on: paidOn }).catch((err) => {
        setReferralFees((prev) => ({ ...prev, [key]: fee })); // 失敗したら戻す
        setError(errorMessage(err, "紹介手数料の入金の自動記録に失敗しました"));
      });
    }
  }, [paidInvoices, referralFees]);

  const [regBusyId, setRegBusyId] = useState<string | null>(null);

  // メモ（請求しない理由）だけを取り出したもの（worker_id → メモ）。請求書PDFの照合で使う
  const regNotes = useMemo(
    () =>
      Object.fromEntries(
        Object.values(regs)
          .filter((r) => r.note.trim())
          .map((r) => [r.worker_id, r.note]),
      ),
    [regs],
  );

  useEffect(() => {
    let cancelled = false;
    // レンダー中の同期setStateを避けるため、読み込みはマイクロタスクで開始する
    void Promise.resolve().then(() =>
      listMonthlySupportRegistrations(createClient(), month)
        .then((rows) => {
          if (!cancelled) setRegs(Object.fromEntries(rows.map((r) => [r.worker_id, r])));
        })
        .catch(() => {
          // テーブル未作成（マイグレーション未実行）でも画面は使えるようにする
          if (!cancelled) setRegs({});
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [month]);

  // 在留資格が特定活動なら「サポート代」、それ以外は「支援代」
  const feeNameFor = (residenceStatus: string | null | undefined): string =>
    (residenceStatus ?? "").includes("特定活動") ? "サポート代" : "支援代";
  const monthNum = Number(month.slice(5, 7)) || 0;
  // 許可日が対象の年月内か（名前の横に「許可日◯月◯日」のバッジを出す）
  const permitInMonth = (permit: string | null): boolean =>
    Boolean(permit && permit.startsWith(month));

  // 請求書（freee）の備考欄に貼る文章を自動で作る。
  // ＜許可おりた人＞（在留資格ごと）と＜退職者＞をその機関の名簿から組み立てる
  const orgRemarks = (org: MonthlyBillingOrg): string => {
    // 転職した人の前の機関側の行（退職精算）は、許可は新しい機関のことなので許可の欄に出さない
    const permitted: { worker: BillingWorker; ssw2EndOn: string }[] = org.rows
      .filter((r) => !r.transferredOut && permitInMonth(r.worker.residence_permit_date))
      .map((r) => ({
        worker: r.worker,
        // 2号への移行で支援が終わった人（2号移行の日割り、または支援委託終了の記録での日割り）
        ssw2EndOn:
          r.kind === "2号移行前日まで日割" ||
          (r.kind === "支援委託終了日まで日割" && (r.worker.residence_status ?? "").normalize("NFKC").includes("特定技能2号"))
            ? r.periodTo
            : "",
      }));
    // 2号の許可日が1日の人は名簿の行が無い（支援委託は前月末で終了）が、許可と支援終了は備考欄に書く
    for (const w of merged) {
      if ((w.current_organization_id ?? "") !== org.organizationId) continue;
      if (!ssw2SupportEndOnFirstDay(w, month)) continue;
      if (permitted.some((p) => p.worker.id === w.id)) continue;
      permitted.push({ worker: w, ssw2EndOn: prevDay(w.residence_permit_date ?? "") });
    }
    const left = org.rows.filter((r) => r.leftThisMonth);
    const lines: string[] = [];
    // 新規（在留資格の変更・認定）と更新（在留期間の更新）を分けて書く。
    // 判定は申請の「申請内容」を正とし、申請が見つからない人は新規側に置く
    const isRenewal = (p: { worker: BillingWorker }) =>
      (permitContents[p.worker.id] ?? "").includes("更新");
    // 在留資格の見出しは、外国人情報の在留資格から「更新」「変更」などを取ってそろえ、
    // 更新許可の側では「更新」を付ける（外国人情報の在留資格が「特定技能1号」のままの人も
    // 「特定技能1号更新ビザ」にまとめる。2026-12-06）
    const pushVisaGroups = (items: { worker: BillingWorker; ssw2EndOn: string }[], renewal: boolean) => {
      const byVisa = new Map<string, { worker: BillingWorker; ssw2EndOn: string }[]>();
      for (const p of items) {
        const base = visaLabelOf(p.worker.residence_status);
        const visa = base ? `${base}${renewal ? "更新" : ""}` : "在留資格未設定";
        if (!byVisa.has(visa)) byVisa.set(visa, []);
        byVisa.get(visa)!.push(p);
      }
      for (const [visa, group] of byVisa) {
        lines.push(`${visa}ビザ`);
        for (const p of group) {
          const base = `${p.worker.name}さん　許可日：${mdText(p.worker.residence_permit_date ?? "")}`;
          // 特定技能2号の許可は、許可日の前日で支援委託が終わることも書き添える
          lines.push(
            p.ssw2EndOn
              ? `${base}→特定技能２号へ資格変更のため、${mdText(p.ssw2EndOn)}をもって支援委託終了となります。`
              : base,
          );
        }
      }
    };
    const newly = permitted.filter((r) => !isRenewal(r));
    const renewed = permitted.filter(isRenewal);
    if (newly.length > 0) {
      lines.push("＜許可おりた人＞");
      pushVisaGroups(newly, false);
    }
    if (renewed.length > 0) {
      if (newly.length > 0) lines.push("");
      lines.push("＜更新許可＞");
      pushVisaGroups(renewed, true);
    }
    // 支援委託終了の記録の終了年月日がこの月の人（2号への移行の人は許可の欄に書いているので除く）
    const ended = org.rows.filter(
      (r) => r.kind === "支援委託終了日まで日割" && !permitted.some((p) => p.worker.id === r.worker.id && p.ssw2EndOn),
    );
    if (ended.length > 0) {
      if (lines.length > 0) lines.push("");
      lines.push("＜支援委託終了＞");
      for (const r of ended) {
        lines.push(`${r.worker.name}さん　${mdText(r.periodTo)}をもって支援委託終了となります。`);
      }
    }
    // 収入印紙代を会社立替にした人（会社にいったん請求し、本人の給与から徴収してもらう）
    const orgIntake = normalizeOrganizationIntake(mergedOrgs.find((o) => o.id === org.organizationId)?.intake);
    const tatekae = permitted
      .map((p) =>
        buildPermitInvoice({
          briefs: prepBriefs[p.worker.id] ?? [],
          orgName: org.organizationName,
          intake: orgIntake,
          stampFeeAmount: permitStampFees?.[p.worker.id] ?? null,
          workerName: p.worker.name,
        }).stamp,
      )
      .filter((st) => st.payer === "会社立替" && st.billed && st.note);
    if (tatekae.length > 0) {
      if (lines.length > 0) lines.push("");
      lines.push("＜収入印紙代（会社立替）＞");
      for (const st of tatekae) lines.push(st.note);
    }
    if (left.length > 0) {
      if (lines.length > 0) lines.push("");
      lines.push("＜退職者＞");
      for (const r of left) {
        lines.push(`${r.worker.name}さん　退職日：${mdText(r.worker.leaving_on ?? "")}`);
      }
    }
    return lines.join("\n");
  };

  // 請求・入金の記録（org_invoices）。督促状のもとになる台帳で、
  // 月ごとの請求書番号・実際の請求金額と入金を保存して積み上げていく
  const [showReminder, setShowReminder] = useState(false);
  const [orgInvoices, setOrgInvoices] = useState<OrgInvoice[]>([]);
  const [invLoading, setInvLoading] = useState(false);
  const [invBusy, setInvBusy] = useState(false);
  const [currentInvoiceNo, setCurrentInvoiceNo] = useState("");
  // 請求金額は税抜・消費税・税込の3つを持つ（領収書に内消費税を正しく書くため）
  const [currentAmountExcl, setCurrentAmountExcl] = useState("");
  const [currentTax, setCurrentTax] = useState("");
  const [currentTaxFree, setCurrentTaxFree] = useState("");
  const [currentAmount, setCurrentAmount] = useState("");
  // 過去分（対象月より前の未入金など）をあとから登録するための入力
  const [showPastForm, setShowPastForm] = useState(false);
  const [pastMonth, setPastMonth] = useState("");
  const [pastInvoiceNo, setPastInvoiceNo] = useState("");
  const [pastAmountExcl, setPastAmountExcl] = useState("");
  const [pastTax, setPastTax] = useState("");
  const [pastTaxFree, setPastTaxFree] = useState("");
  const [pastAmount, setPastAmount] = useState("");
  const [pastPaid, setPastPaid] = useState("");
  const [pastPaidOn, setPastPaidOn] = useState("");

  // 金額欄の値を数字だけにする。先頭のマイナス（値引き・返金など）は残す（「-」だけの打ちかけも残す）
  const digits = (v: string) => {
    const neg = /^\s*[-－−ー‐]/.test(v);
    const d = v.replace(/[^0-9０-９]/g, "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    return neg ? `-${d}` : d;
  };

  // 税込金額 = 税抜（課税対象）＋ 消費税 ＋ 非課税
  const totalOf = (excl: string, tax: string, taxFree: string) =>
    (Number(excl) || 0) + (Number(tax) || 0) + (Number(taxFree) || 0);

  // 税抜を入れたら消費税（10%・切り捨て）と税込を自動で埋める。
  // 消費税・非課税・税込はあとから直せるので、端数が違う請求書にも合わせられる
  const setExclAndFill = (
    value: string,
    taxFree: string,
    setExcl: (v: string) => void,
    setTaxValue: (v: string) => void,
    setTotal: (v: string) => void,
  ) => {
    const v = digits(value);
    setExcl(v);
    const t = v ? String(taxFromExcl(Number(v) || 0)) : "";
    setTaxValue(t);
    setTotal(v || taxFree ? String(totalOf(v, t, taxFree)) : "");
  };

  // 消費税・非課税を直したら税込を入れ直す
  const setTaxAndFill = (
    value: string,
    excl: string,
    taxFree: string,
    setTaxValue: (v: string) => void,
    setTotal: (v: string) => void,
  ) => {
    const v = digits(value);
    setTaxValue(v);
    setTotal(String(totalOf(excl, v, taxFree)));
  };

  const setTaxFreeAndFill = (
    value: string,
    excl: string,
    tax: string,
    setTaxFreeValue: (v: string) => void,
    setTotal: (v: string) => void,
  ) => {
    const v = digits(value);
    setTaxFreeValue(v);
    setTotal(String(totalOf(excl, tax, v)));
  };

  // 記録は古い月から順に並べる（上から下へ年月が流れるように見せる）
  const sortInvoices = (rows: OrgInvoice[]): OrgInvoice[] =>
    [...rows].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));

  const resetPastForm = () => {
    setPastMonth("");
    setPastInvoiceNo("");
    setPastAmountExcl("");
    setPastTax("");
    setPastTaxFree("");
    setPastAmount("");
    setPastPaid("");
    setPastPaidOn("");
  };

  // 督促状セクションを開いたら保存済みの記録を読み込み、今回分の入力に反映する
  const toggleReminder = async (org: MonthlyBillingOrg) => {
    const opening = !showReminder;
    setShowReminder(opening);
    if (!opening) return;
    setInvLoading(true);
    setError(null);
    try {
      const rows = await listOrgInvoices(createClient(), org.organizationId);
      setOrgInvoices(sortInvoices(rows));
      const cur = rows.find((r) => r.month === month);
      setCurrentInvoiceNo(cur?.invoice_no ?? "");
      if (cur) {
        setCurrentAmountExcl(String(cur.amount_excl || ""));
        setCurrentTax(String(cur.tax || ""));
        setCurrentTaxFree(String(cur.tax_free || ""));
        setCurrentAmount(String(cur.amount || ""));
      } else {
        // 未保存なら集計（税抜）から税込までを下書きしておく
        setCurrentTaxFree("");
        setExclAndFill(
          String(org.total || ""),
          "",
          setCurrentAmountExcl,
          setCurrentTax,
          setCurrentAmount,
        );
      }
    } catch (err) {
      setError(
        dbErrorMessage(err, "0070_org_invoices.sql", errorMessage(err, "請求記録の読み込みに失敗しました")),
      );
    } finally {
      setInvLoading(false);
    }
  };

  // 今回（対象月）の請求書番号・実際の請求金額を保存する（同じ月なら上書き）
  const saveCurrentInvoice = async (org: MonthlyBillingOrg) => {
    setInvBusy(true);
    setError(null);
    try {
      const row = await upsertOrgInvoice(createClient(), {
        organization_id: org.organizationId,
        month,
        billed_on: invoiceBilledOn(month),
        invoice_no: currentInvoiceNo.trim(),
        amount_excl: Number(currentAmountExcl) || 0,
        tax: Number(currentTax) || 0,
        tax_free: Number(currentTaxFree) || 0,
        amount: Number(currentAmount) || 0,
        due_on: invoiceDueOn(month),
      });
      setOrgInvoices((prev) => sortInvoices([row, ...prev.filter((r) => r.id !== row.id)]));
      // 請求書番号を入れたということは請求書を作ったということなので、作成済みにしておく
      if (row.invoice_no && !isInvoiceCreated(invoiceCreatedOn, org.organizationId)) {
        await markInvoiceCreated(org.organizationId, true);
      }
    } catch (err) {
      setError(
        dbErrorMessage(err, "0070_org_invoices.sql", errorMessage(err, "請求記録の保存に失敗しました")),
      );
    } finally {
      setInvBusy(false);
    }
  };

  // 過去分の請求をあとから登録する（未入金のまま残っている過去の請求を督促状に載せるため）。
  // 入金済み額・入金日も同時に入れられる（一部入金・入金済みの記録もそのまま残せる）
  const savePastInvoice = async (org: MonthlyBillingOrg) => {
    if (!isMonthStr(pastMonth)) {
      setError("対象の年月を選んでください");
      return;
    }
    setInvBusy(true);
    setError(null);
    try {
      const row = await upsertOrgInvoice(createClient(), {
        organization_id: org.organizationId,
        month: pastMonth,
        billed_on: invoiceBilledOn(pastMonth),
        invoice_no: pastInvoiceNo.trim(),
        amount_excl: Number(pastAmountExcl) || 0,
        tax: Number(pastTax) || 0,
        tax_free: Number(pastTaxFree) || 0,
        amount: Number(pastAmount) || 0,
        due_on: invoiceDueOn(pastMonth),
        paid: Number(pastPaid) || 0,
        paid_on: pastPaidOn || null,
      });
      setOrgInvoices((prev) => sortInvoices([row, ...prev.filter((r) => r.id !== row.id)]));
      // 対象月と同じ月を入れた場合は「今回分」の入力欄にも反映しておく
      if (row.month === month) {
        setCurrentInvoiceNo(row.invoice_no);
        setCurrentAmountExcl(String(row.amount_excl || ""));
        setCurrentTax(String(row.tax || ""));
        setCurrentTaxFree(String(row.tax_free || ""));
        setCurrentAmount(String(row.amount || ""));
      }
      resetPastForm();
      // 過去分は未入金の元になるので「未入金あり」の表示も読み込み直す
      setUnpaidReloadKey((k) => k + 1);
    } catch (err) {
      setError(
        dbErrorMessage(err, "0070_org_invoices.sql", errorMessage(err, "過去分の請求の保存に失敗しました")),
      );
    } finally {
      setInvBusy(false);
    }
  };

  // 入金の記録（入金済み額・入金日）などの部分更新
  const patchInvoice = async (
    id: string,
    patch: Partial<
      Pick<
        OrgInvoice,
        | "invoice_no"
        | "amount_excl"
        | "tax"
        | "tax_free"
        | "amount"
        | "paid"
        | "paid_on"
        | "note"
      >
    >,
  ) => {
    setOrgInvoices((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    // 対象月の行を書き換えたときは「今回分」の入力欄にも合わせる
    if (orgInvoices.find((r) => r.id === id)?.month === month) {
      if (patch.invoice_no !== undefined) setCurrentInvoiceNo(patch.invoice_no);
      if (patch.amount_excl !== undefined) setCurrentAmountExcl(String(patch.amount_excl || ""));
      if (patch.tax !== undefined) setCurrentTax(String(patch.tax || ""));
      if (patch.tax_free !== undefined) setCurrentTaxFree(String(patch.tax_free || ""));
      if (patch.amount !== undefined) setCurrentAmount(String(patch.amount || ""));
    }
    try {
      await updateOrgInvoice(createClient(), id, patch);
      // 入金や金額を書き換えたら「未入金あり」の表示も読み込み直す
      // （入金日を変えたときも、紹介手数料の入金日の自動記録のために読み込み直す）
      if (patch.paid !== undefined || patch.amount !== undefined || patch.paid_on !== undefined) {
        setUnpaidReloadKey((k) => k + 1);
      }
    } catch (err) {
      setError(errorMessage(err, "入金記録の保存に失敗しました"));
    }
  };

  const removeInvoice = async (id: string) => {
    if (!window.confirm("この請求の記録を削除します。よろしいですか？")) return;
    try {
      await deleteOrgInvoice(createClient(), id);
      setOrgInvoices((prev) => prev.filter((r) => r.id !== id));
      setUnpaidReloadKey((k) => k + 1);
    } catch (err) {
      setError(errorMessage(err, "削除に失敗しました"));
    }
  };

  // 保存済みの記録のうち、残額が残っている過去の請求（督促状の一覧に自動で載る）
  const savedUnpaidRows = (): ReminderInvoiceRow[] =>
    orgInvoices
      .filter((r) => r.month !== month && r.amount - r.paid > 0)
      .map((r) => ({
        // 請求日・支払期限は対象月から決まる（古い記録も画面と督促状で同じ日付になる）
        billedOn: invoiceBilledOn(r.month),
        invoiceNo: r.invoice_no,
        amount: r.amount,
        paid: r.paid,
        dueOn: invoiceDueOn(r.month),
      }));

  // 今回（対象月）の請求分。金額は保存内容（未保存なら入力値か集計の機関合計）
  const currentInvoiceFor = (org: MonthlyBillingOrg): ReminderInvoiceRow => ({
    billedOn: invoiceBilledOn(month),
    invoiceNo: currentInvoiceNo.trim(),
    amount: Number(currentAmount) || org.total,
    paid: 0,
    dueOn: invoiceDueOn(month),
  });

  // 督促状はA4の印刷用ページで開く（文面と一覧表をそのまま印字できる）
  const reminderHref = (org: MonthlyBillingOrg): string =>
    `/sales/reminder?org=${encodeURIComponent(org.organizationId)}&month=${month}`;

  const [copiedOrgId, setCopiedOrgId] = useState<string | null>(null);
  const copyRemarks = async (org: MonthlyBillingOrg) => {
    const text = orgRemarks(org);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedOrgId(org.organizationId);
      setTimeout(() => setCopiedOrgId(null), 2000);
    } catch {
      /* クリップボード非対応時は何もしない */
    }
  };

  // メモ（この月に請求しない理由など）。外国人×対象の年月ごとに保存する
  const saveNote = async (
    workerId: string,
    residenceStatus: string | null,
    note: string,
  ) => {
    setError(null);
    try {
      const row = await upsertMonthlySupportNote(createClient(), {
        worker_id: workerId,
        month,
        fee_name: feeNameFor(residenceStatus),
        note: note.trim(),
      });
      setRegs((prev) => ({ ...prev, [workerId]: row }));
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0069_monthly_support_note.sql",
          errorMessage(err, "メモの保存に失敗しました"),
        ),
      );
    }
  };

  // 「freee売上登録」ボタン: ◯月分の支援代を登録した記録を残す
  // 「この月の支援代を請求しない」の切り替え（病欠・帰国など）。
  // 押すとその月の支援費請求額が0円・区分「請求しない」になり、合計からも外れる
  const [noChargeBusyId, setNoChargeBusyId] = useState<string | null>(null);
  const toggleNoCharge = async (workerId: string, residenceStatus: string | null) => {
    const next = !regs[workerId]?.no_charge;
    setNoChargeBusyId(workerId);
    setError(null);
    try {
      const row = await upsertMonthlySupportNoCharge(createClient(), {
        worker_id: workerId,
        month,
        fee_name: feeNameFor(residenceStatus),
        no_charge: next,
      });
      setRegs((prev) => ({ ...prev, [workerId]: row }));
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0077_monthly_support_no_charge.sql",
          errorMessage(err, "請求しないの記録に失敗しました"),
        ),
      );
    } finally {
      setNoChargeBusyId(null);
    }
  };

  const registerMonthly = async (workerId: string, residenceStatus: string | null) => {
    setRegBusyId(workerId);
    setError(null);
    try {
      const row = await addMonthlySupportRegistration(createClient(), {
        worker_id: workerId,
        month,
        fee_name: feeNameFor(residenceStatus),
        registered_on: today,
      });
      setRegs((prev) => ({ ...prev, [workerId]: row }));
    } catch (err) {
      setError(
        dbErrorMessage(
          err,
          "0066_monthly_support_registrations.sql",
          errorMessage(err, "登録記録の保存に失敗しました"),
        ),
      );
    } finally {
      setRegBusyId(null);
    }
  };

  const unregisterMonthly = async (workerId: string) => {
    const reg = regs[workerId];
    if (!reg) return;
    setRegBusyId(workerId);
    setError(null);
    try {
      if (reg.note) {
        // メモが書かれている行は消さず、登録記録だけを取り消す
        await clearMonthlySupportRegistration(createClient(), reg.id);
        setRegs((prev) => ({ ...prev, [workerId]: { ...reg, registered_on: null } }));
      } else {
        await deleteMonthlySupportRegistration(createClient(), reg.id);
        setRegs((prev) => {
          const next = { ...prev };
          delete next[workerId];
          return next;
        });
      }
    } catch (err) {
      setError(errorMessage(err, "登録記録の取り消しに失敗しました"));
    } finally {
      setRegBusyId(null);
    }
  };

  // 支援代（月額）をこのページから所属機関に登録する（数字だけ）
  const saveOrgFee = async (orgId: string) => {
    const digits = feeDraft.replace(/[^0-9]/g, "");
    if (!digits || Number(digits) <= 0) {
      setError("支援代（月額）は数字だけで入力してください");
      return;
    }
    setFeeSaving(true);
    setError(null);
    try {
      const org = organizations.find((o) => o.id === orgId);
      await updateOrganization(createClient(), orgId, {
        intake: { ...(org?.intake ?? {}), support_fee: digits },
      });
      setOrgFees((prev) => ({ ...prev, [orgId]: digits }));
      setFeeDraft("");
    } catch (err) {
      setError(errorMessage(err, "支援代（月額）の保存に失敗しました"));
    } finally {
      setFeeSaving(false);
    }
  };

  // 案件のリンクを請求書作成の画面から所属機関に登録する（当月許可者リストの「案件」用。
  // 保存先は所属機関の決算・売上タブの「案件のリンク」と同じ欄）
  const saveOrgCaseUrl = async (orgId: string, url: string): Promise<boolean> => {
    setError(null);
    try {
      const org = organizations.find((o) => o.id === orgId);
      await updateOrganization(createClient(), orgId, {
        intake: { ...(org?.intake ?? {}), freee_case_url: url },
      });
      setOrgCaseUrls((prev) => ({ ...prev, [orgId]: url }));
      return true;
    } catch (err) {
      setError(errorMessage(err, "案件のリンクの保存に失敗しました"));
      return false;
    }
  };

  // 当月許可者のうち、この機関の人の収入印紙代（金額・負担・会社へ請求するか）。「この機関のみ」のエクセルの別シートに出す
  const permitInvoiceOf = (row: MonthlyBillingRow, org: MonthlyBillingOrg) =>
    buildPermitInvoice({
      briefs: prepBriefs[row.worker.id] ?? [],
      orgName: org.organizationName,
      intake: normalizeOrganizationIntake(mergedOrgs.find((o) => o.id === org.organizationId)?.intake),
      stampFeeAmount: permitStampFees?.[row.worker.id] ?? null,
      workerName: row.worker.name,
    });
  const stampSheetRows = (org: MonthlyBillingOrg): StampFeeSheetRow[] =>
    permittedRows
      .filter((p) => p.org.organizationId === org.organizationId)
      .map(({ org: o, row }) => {
        const inv = permitInvoiceOf(row, o);
        return {
          permitDate: row.worker.residence_permit_date ?? "",
          workerName: row.worker.name,
          content: permitStampApps?.[row.worker.id]?.content ?? "",
          amount: inv.stamp.amount,
          payer: inv.stamp.payer || "",
          billed: inv.stamp.billed,
          note: inv.stamp.note,
        };
      });

  const download = async (org?: MonthlyBillingOrg) => {
    setBusy(true);
    setError(null);
    try {
      const sheets = org ? orgBillingSheets(org, billing, stampSheetRows(org)) : monthlyBillingSheets(billing);
      const blob = await buildXlsx(sheets);
      downloadBlob(blob, billingFileName(billing, org?.organizationName));
      // 機関ごとに書き出したら、その機関の請求書は作成したものとして記録する
      // （全機関のエクセルは下書き用なので印はつけない）
      if (canEdit && org?.organizationId && !isInvoiceCreated(invoiceCreatedOn, org.organizationId)) {
        await markInvoiceCreated(org.organizationId, true);
      }
    } catch (err) {
      setError(errorMessage(err, "エクセルの書き出しに失敗しました"));
    } finally {
      setBusy(false);
    }
  };

  const saveSalesNo = async (workerId: string, value: string) => {
    setSalesNos((prev) => ({ ...prev, [workerId]: value }));
    try {
      await setWorkerRecurringSalesNo(createClient(), workerId, value.trim());
    } catch (err) {
      setError(errorMessage(err, "定期売上No.の保存に失敗しました"));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="status" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-bold text-muted">対象の年月</span>
            <input
              type="month"
              value={month}
              onChange={(e) => changeMonth(e.target.value)}
              className="min-h-[44px] rounded-xl border border-border bg-background px-3 text-sm"
            />
          </label>
          <Button
            icon={busy ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
            disabled={busy || billing.orgs.length === 0}
            onClick={() => void download()}
          >
            全機関のエクセル
          </Button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-muted">
          {monthLabel(month)}に1日でも在籍していた支援対象の1号特定技能外国人（特定活動（特定技能1号移行準備）を含む）を、
          所属機関ごとに並べています。 支援費は所属機関の「毎月の支援代」から計算し、
          その月に支援が始まった人は在留許可日から、退職した人は退職日までを日割りします（1日あたり＝月額÷その月の日数を小数点以下切り捨てで出してから、日数を掛けます）。
        </p>

        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div className="rounded-xl bg-background p-3">
            <dt className="text-xs text-muted">基準日</dt>
            <dd className="text-lg font-bold">{billing.monthEndOn}</dd>
          </div>
          <div className="rounded-xl bg-background p-3">
            <dt className="text-xs text-muted">掲載人数</dt>
            <dd className="text-lg font-bold">{billing.totalPeople}名</dd>
          </div>
          <div className="rounded-xl bg-background p-3">
            <dt className="text-xs text-muted">うち当月退職</dt>
            <dd className="text-lg font-bold">{billing.totalLeft}名</dd>
          </div>
          <div className="rounded-xl bg-background p-3">
            <dt className="text-xs text-muted">支援費請求額合計</dt>
            <dd className="text-lg font-bold text-brand">{formatSalesYen(billing.totalAmount)}</dd>
          </div>
        </dl>

        {billing.unpriced.length > 0 && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              所属機関に「毎月の支援代」が未登録のため、{billing.unpriced.length}名の請求額が0円になっています（
              {[...new Set(billing.unpriced.map((r) => r.worker.name))].slice(0, 5).join("・")}
              {billing.unpriced.length > 5 && " ほか"}）。 所属機関の情報に支援代を登録してください。
            </span>
          </p>
        )}

        {/* 支援区分の変え忘れ（申請準備中・支援開始前のまま）で名簿に載っていない人。
            在留資格・許可日は名簿に載る条件を満たしているので、請求漏れにならないよう目立たせてその場で直せるようにする */}
        {supportMissing.length > 0 && (
          <div className="mt-3 rounded-xl border border-status-notice-fg/30 bg-status-notice-bg p-3 text-xs text-status-notice-fg">
            <button
              type="button"
              onClick={() => setShowSupportMissing((v) => !v)}
              aria-expanded={showSupportMissing}
              className="flex w-full items-center gap-1 text-left font-bold"
            >
              {showSupportMissing ? <ChevronDown size={14} className="shrink-0" /> : <ChevronRight size={14} className="shrink-0" />}
              ⚠ 状態・支援区分の変え忘れで名簿に載っていない人が {supportMissing.length}名います（{monthLabel(month)}に在留していて、請求の対象になる在留資格の人です）
              <span className="ml-auto shrink-0 font-normal underline">{showSupportMissing ? "閉じる" : "開く"}</span>
            </button>
            {showSupportMissing && (
              <ul className="mt-2 space-y-1.5">
                {supportMissing.map(({ worker, reason }) => (
                  <li key={worker.id} className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/workers/${worker.id}`}
                      className="font-bold underline-offset-2 hover:underline"
                    >
                      {worker.name}
                    </Link>
                    <span>
                      （{orgNameById.get(worker.current_organization_id ?? "") ?? "所属機関未設定"}）… {reason}
                    </span>
                    <button
                      type="button"
                      disabled={supportFixBusy === worker.id}
                      onClick={() => void fixSupportScope(worker)}
                      className="rounded-lg border border-current px-2 py-0.5 font-bold disabled:opacity-50"
                    >
                      {supportFixBusy === worker.id
                        ? "保存中…"
                        : worker.status === "申請準備中"
                          ? "在籍中・支援対象にする"
                          : "支援対象にする"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* 支援対象なのに名簿に載っていない人（理由つき）。「なぜ出てこない？」の確認用 */}
        {excluded.length > 0 && (
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setShowExcluded((v) => !v)}
              className="flex items-center gap-1 text-xs font-bold text-brand"
            >
              {showExcluded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              名簿に載っていない人 {excluded.length}名（理由を見る）
            </button>
            {showExcluded && (
              <ul className="mt-2 space-y-1.5 rounded-xl bg-background p-3 text-xs">
                {excluded.map(({ worker, reason }) => (
                  <li key={worker.id}>
                    <Link
                      href={`/workers/${worker.id}`}
                      className="font-bold underline-offset-2 hover:text-brand hover:underline"
                    >
                      {worker.name}
                    </Link>
                    <span className="text-muted">
                      （{orgNameById.get(worker.current_organization_id ?? "") ?? "所属機関未設定"}）
                      … {reason}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* 当月許可者・当月退職者（エクセルの同名シートと同じ中身） */}
        <div className="mt-3 space-y-2">
          <div>
            <button
              type="button"
              onClick={() => setShowPermitted((v) => !v)}
              className="flex items-center gap-1 text-xs font-bold text-brand"
            >
              {showPermitted ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              当月許可者リスト {permittedRows.length}名（在留許可日が{monthLabel(month)}の方）
            </button>
            {showPermitted && (
              <div className="mt-2 overflow-x-auto rounded-xl bg-background p-3">
                {permittedRows.length === 0 ? (
                  <p className="text-xs text-muted">当月に在留許可が下りた方はいません。</p>
                ) : (
                  <>
                    {/* 会社負担の機関の人には加入手続きのTODOを作る（TODO ＞ 特定技能総合保険 ＞ 加入手続き に出る） */}
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <ShieldCheck size={13} className="text-brand" />
                      <span>
                        特定技能総合保険が会社負担で、加入TODOがまだの人 {permittedJoinableIds.length}名
                      </span>
                      {canEdit && permittedJoinableIds.length > 0 && (
                        <button
                          type="button"
                          disabled={sswTodoBusy !== null}
                          onClick={() => void makePermittedJoinTodos(permittedJoinableIds)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 font-bold text-brand hover:border-brand disabled:opacity-50"
                        >
                          {sswTodoBusy === "all" && <Loader2 size={12} className="animate-spin" />}
                          会社負担の人全員の加入TODOを作る
                        </button>
                      )}
                      <Link href="/todos/ssw-insurance" className="font-bold text-brand hover:underline">
                        特定技能総合保険の画面を開く
                      </Link>
                    </div>
                  <table className="w-full min-w-[1700px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-muted">
                        <th className="py-1.5 pr-2 font-bold">許可日</th>
                        <th className="py-1.5 pr-2 font-bold">氏名</th>
                        <th className="py-1.5 pr-2 font-bold">個人票</th>
                        <th className="py-1.5 pr-2 font-bold">
                          {/* 既定は許可日の古い順。押すと所属機関ごとにまとめて並べられる */}
                          <button
                            type="button"
                            onClick={cyclePermittedOrgSort}
                            title="クリックで 所属機関順 → 所属機関の逆順 → 許可日順 に切り替え"
                            className="inline-flex items-center gap-1 font-bold hover:text-brand"
                          >
                            所属機関
                            {permittedOrgSort === "asc" ? (
                              <ArrowUp size={12} />
                            ) : permittedOrgSort === "desc" ? (
                              <ArrowDown size={12} />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="py-1.5 pr-2 font-bold">定期売上No.</th>
                        <th className="py-1.5 pr-2 font-bold">在留資格</th>
                        <th className="py-1.5 pr-2 font-bold">在留期限</th>
                        <th className="py-1.5 pr-2 font-bold" title="許可された在留期間（許可日と在留期限から計算）">許可の期間</th>
                        <th className="py-1.5 pr-2 font-bold">区分</th>
                        <th className="py-1.5 pr-2 text-right font-bold">支援費請求額</th>
                        <th className="py-1.5 pr-2 font-bold">案件</th>
                        <th className="py-1.5 pr-2 font-bold" title="許可のときにかかった収入印紙代。ここで入れると申請の記録に保存されます">
                          収入印紙代・負担
                        </th>
                        <th className="py-1.5 pr-2 font-bold" title="申請準備で登録した明細と、許可のときに入れた収入印紙代">
                          許可の明細（freee登録用）
                        </th>
                        <th className="py-1.5 pr-2 font-bold">許可売上No.</th>
                        <th className="py-1.5 pr-2 font-bold">紹介手数料No.</th>
                        <th className="py-1.5 pr-2 font-bold">保険No.</th>
                        <th className="py-1.5 font-bold">特定技能総合保険</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedPermittedRows.map(({ org, row }) => (
                        <tr key={row.worker.id} className="border-b border-border/60">
                          <td className="py-1.5 pr-2 tabular-nums">
                            {row.worker.residence_permit_date ?? "—"}
                          </td>
                          <td className="py-1.5 pr-2">
                            <Link
                              href={`/workers/${row.worker.id}`}
                              className="font-bold underline-offset-2 hover:text-brand hover:underline"
                            >
                              {row.worker.name}
                            </Link>
                            {/* 氏名を freee の検索やメールに貼りやすいようにコピーできる */}
                            <CopyButton
                              value={row.worker.name}
                              label="氏名をコピー"
                              size={12}
                              className="ml-0.5 align-middle"
                            />
                          </td>
                          {/* 個人票（A4印刷）。許可の確認や会社のファイルに挟む印刷をここから開ける */}
                          <td className="py-1.5 pr-2">
                            <Link
                              href={`/workers/print?worker=${row.worker.id}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-brand hover:border-brand"
                              title="この人の個人票（A4印刷）を別のタブで開く"
                            >
                              <Printer size={12} />
                              個人票
                            </Link>
                          </td>
                          <td className="py-1.5 pr-2">{org.organizationName}</td>
                          <td className="py-1.5 pr-2 tabular-nums">
                            {/* 定期売上No.: コピーできる。未記入・直したいときはその場で記入して保存 */}
                            <RecurringSalesNoCell
                              value={row.worker.recurring_sales_no}
                              canEdit={canEdit}
                              onSave={(v) => saveSalesNo(row.worker.id, v)}
                            />
                          </td>
                          {/* 在留資格は「特定技能1号」ときれいに出し、更新許可の人には「更新」のバッジを付ける。
                              判定は在留資格の文字ではなく、その月に許可が下りた申請の「申請内容」を正とする
                              （備考の＜更新許可＞の仕分けと同じ判定。申請の登録が無い人には付かない） */}
                          <td className="py-1.5 pr-2">
                            <span className="inline-flex items-center gap-1 whitespace-nowrap">
                              {visaLabelOf(row.worker.residence_status)}
                              {(permitContents[row.worker.id] ?? "").includes("更新") && (
                                <span
                                  className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand"
                                  title="在留期間の更新許可です（申請の「申請内容」で判定）"
                                >
                                  更新
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums">
                            {row.worker.residence_expiry_date ?? "—"}
                          </td>
                          {/* 許可された在留期間（許可日と在留期限から。1年・3年・6月 など） */}
                          <td className="whitespace-nowrap py-1.5 pr-2 font-bold">
                            {effectiveResidencePeriod({
                              residence_permit_date: row.worker.residence_permit_date,
                              residence_expiry_date: row.worker.residence_expiry_date,
                            }) || <span className="font-normal text-muted">—</span>}
                          </td>
                          <td className="py-1.5 pr-2">{row.kind}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">
                            {formatSalesYen(row.amount)}
                          </td>
                          {/* 案件（freee販売のこの機関の案件ページ）。許可売上No.を登録しに行くときにここから開ける。
                              リンクがまだ無い機関は、ここで貼り付けて保存できる（所属機関にも保存される） */}
                          <CaseLinkCell
                            url={caseUrlOf(org.organizationId)}
                            canEdit={canEdit}
                            onSave={(v) => saveOrgCaseUrl(org.organizationId, v)}
                          />
                          {/* 収入印紙代（ここで入れて保存できる）と、誰の負担か（本人負担・会社負担・会社立替） */}
                          <StampFeeCell
                            app={permitStampApps?.[row.worker.id] ?? null}
                            workerId={row.worker.id}
                            mailFee={mailFeeForWorker(mailRows, row.worker.id, permitStampApps?.[row.worker.id]?.appId)}
                            columnReady={permitStampApps !== null}
                            payer={permitInvoiceOf(row, org).stamp.payer}
                            billed={permitInvoiceOf(row, org).stamp.billed}
                            canEdit={canEdit}
                            onSave={(v) => void saveStampFee(row.worker.id, v)}
                          />
                          {/* 許可の明細（申請準備で登録した明細＋許可のときの収入印紙代）。
                              本人負担なら印紙代は入れず「印紙代は本人負担です。」を備考に出す */}
                          <PermitInvoiceCell
                            workerId={row.worker.id}
                            workerName={row.worker.name}
                            prepCount={(prepBriefs[row.worker.id] ?? []).length}
                            prepLoadError={prepBriefsError}
                            stampColumnReady={permitStampFees !== null}
                            invoice={buildPermitInvoice({
                              briefs: prepBriefs[row.worker.id] ?? [],
                              orgName: org.organizationName,
                              intake: normalizeOrganizationIntake(
                                mergedOrgs.find((o) => o.id === org.organizationId)?.intake,
                              ),
                              stampFeeAmount: permitStampFees?.[row.worker.id] ?? null,
                              workerName: row.worker.name,
                            })}
                          />
                          {/* 許可売上No.・保険No.。下の所属機関ごとの名簿と同じ売上明細の番号なので、
                              ここで入れると名簿・外国人詳細にも同じ番号が出る */}
                          <SalesNoCell
                            entry={salesNos2[row.worker.id]?.permit ?? null}
                            monthNum={monthNum}
                            onToggleRegistered={(entryId, next) =>
                              toggleEntryRegistered(row.worker.id, "permit", entryId, next)
                            }
                            canEdit={canEdit}
                            active
                            placeholder="許可売上No."
                            onSave={(v, entryId) =>
                              saveEntryNo(row.worker.id, "permit", entryId, v, row, org.organizationId)
                            }
                          />
                          {/* 紹介手数料No.（あっせんが「あり」の人）。下の所属機関ごとの名簿と同じ
                              紹介手数料台帳の行なので、どちらで入れても同じ番号が出る。
                              更新許可の月はあっせんではないので対象外（判定は申請の「申請内容」を正とする） */}
                          <ReferralNoCell
                            fee={feeFor(row.worker.id, org.organizationId)}
                            canEdit={canEdit}
                            active
                            assenNoneReason={assenNoneNotes[row.worker.id]}
                            renewal={
                              (permitContents[row.worker.id] ?? "").includes("更新") ||
                              /更新$/.test((row.worker.residence_status ?? "").trim())
                            }
                            busy={
                              referralBusyKey ===
                              referralWorkerOrgKey(row.worker.id, org.organizationId)
                            }
                            applicationState={
                              appOrgKeys === null
                                ? "unknown"
                                : appOrgKeys.has(
                                      referralWorkerOrgKey(row.worker.id, org.organizationId),
                                    )
                                  ? "has"
                                  : "none"
                            }
                            today={today}
                            onSave={(v) => void saveReferralNo(row, org.organizationId, v)}
                            onRecordPaid={(paidOn) =>
                              void recordReferralPaid(row.worker.id, org.organizationId, paidOn)
                            }
                          />
                          <SalesNoCell
                            entry={salesNos2[row.worker.id]?.insurance ?? null}
                            monthNum={monthNum}
                            onToggleRegistered={(entryId, next) =>
                              toggleEntryRegistered(row.worker.id, "insurance", entryId, next)
                            }
                            canEdit={canEdit}
                            active
                            placeholder="保険No."
                            disabledText={
                              isSsw2Row(row) || insuranceBurdenOf(org.organizationId) === "外国人負担" ? "❌" : null
                            }
                            disabledTitle={
                              isSsw2Row(row)
                                ? "特定技能2号は特定技能総合保険に加入できないため、保険No.はありません"
                                : "特定技能総合保険が外国人負担のため、保険No.はありません"
                            }
                            onSave={(v, entryId) =>
                              saveEntryNo(row.worker.id, "insurance", entryId, v, row, org.organizationId)
                            }
                            // 特定技能総合保険の保険料。振込日（または保険始期希望日）があれば特定技能総合保険の画面と同じ計算の金額、
                            // まだ無ければ許可の期間からの見込み（加入タイプA・100％補償期間なし）
                            footer={
                              sswBilledPremium(row.worker) ? (
                                <SswBilledPremiumNote worker={row.worker} />
                              ) : (
                                <PermitPremiumNote permitOn={row.worker.residence_permit_date} expiryOn={row.worker.residence_expiry_date} />
                              )
                            }
                          />
                          <td className="py-1.5">
                            <PermittedInsuranceCell
                              info={sswInfo.get(row.worker.id)}
                              burden={insuranceBurdenOf(org.organizationId)}
                              ssw2={isSsw2Row(row)}
                              target={isSswInsuranceTarget(row.worker.residence_status ?? "")}
                              residenceStatus={row.worker.residence_status ?? ""}
                              today={today}
                              canEdit={canEdit}
                              busy={sswTodoBusy === row.worker.id || sswTodoBusy === "all"}
                              onMakeTodo={() => void makePermittedJoinTodos([row.worker.id])}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </>
                )}
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowLeft((v) => !v)}
              className="flex items-center gap-1 text-xs font-bold text-brand"
            >
              {showLeft ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              当月退職者リスト {leftRows.length}名（退職日が{monthLabel(month)}の方）
            </button>
            {showLeft && (
              <div className="mt-2 overflow-x-auto rounded-xl bg-background p-3">
                {leftRows.length === 0 ? (
                  <p className="text-xs text-muted">当月に退職された方はいません。</p>
                ) : (
                  <>
                    {/* 特定技能総合保険の加入者には解約手続きのTODOを作る（TODO ＞ 特定技能総合保険 ＞ 解約手続き と同じTODO） */}
                    <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                      <ShieldCheck size={13} className="text-brand" />
                      <span>
                        特定技能総合保険の加入者 {leaverInsuredCount}名
                        {leaverCancelableIds.length > 0 && `（うち解約TODOがまだの人 ${leaverCancelableIds.length}名）`}
                      </span>
                      {canEdit && leaverCancelableIds.length > 0 && (
                        <button
                          type="button"
                          disabled={sswTodoBusy !== null}
                          onClick={() => void makeLeaverCancelTodos(leaverCancelableIds)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 font-bold text-brand hover:border-brand disabled:opacity-50"
                        >
                          {sswTodoBusy === "all" && <Loader2 size={12} className="animate-spin" />}
                          加入者全員の解約TODOを作る
                        </button>
                      )}
                      <Link href="/todos/ssw-insurance" className="font-bold text-brand hover:underline">
                        特定技能総合保険の画面を開く
                      </Link>
                    </div>
                  <table className="w-full min-w-[880px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-muted">
                        <th className="py-1.5 pr-2 font-bold">退職日</th>
                        <th className="py-1.5 pr-2 font-bold">氏名</th>
                        <th className="py-1.5 pr-2 font-bold">所属機関</th>
                        <th className="py-1.5 pr-2 font-bold">定期売上No.</th>
                        <th className="py-1.5 pr-2 font-bold">在留資格</th>
                        <th className="py-1.5 pr-2 font-bold">支援費算定期間</th>
                        <th className="py-1.5 pr-2 font-bold">日数</th>
                        <th className="py-1.5 pr-2 text-right font-bold">支援費請求額</th>
                        <th className="py-1.5 font-bold">特定技能総合保険</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leftRows.map(({ org, row }) => (
                        <tr key={row.worker.id} className="border-b border-border/60">
                          <td className="py-1.5 pr-2 tabular-nums">{row.worker.leaving_on ?? "—"}</td>
                          <td className="py-1.5 pr-2">
                            <Link
                              href={`/workers/${row.worker.id}`}
                              className="font-bold underline-offset-2 hover:text-brand hover:underline"
                            >
                              {row.worker.name}
                            </Link>
                            {/* 氏名を freee の検索やメールに貼りやすいようにコピーできる */}
                            <CopyButton
                              value={row.worker.name}
                              label="氏名をコピー"
                              size={12}
                              className="ml-0.5 align-middle"
                            />
                          </td>
                          <td className="py-1.5 pr-2">{org.organizationName}</td>
                          {/* 転職者は当時の機関の番号（過去の定期売上No.）を出す。freeeの定期売上の停止の突き合わせ用 */}
                          <td className="py-1.5 pr-2 tabular-nums">
                            {recurringSalesNoForRow(row, org.organizationId) || "—"}
                            {recurringSalesNoForRow(row, org.organizationId) && (
                              <CopyButton
                                value={recurringSalesNoForRow(row, org.organizationId)}
                                label="定期売上No.をコピー"
                                size={12}
                                className="ml-1 align-middle"
                              />
                            )}
                          </td>
                          <td className="py-1.5 pr-2">{row.worker.residence_status}</td>
                          <td className="py-1.5 pr-2 tabular-nums">{periodText(row)}</td>
                          <td className="py-1.5 pr-2 tabular-nums">{daysText(row)}</td>
                          <td className="py-1.5 pr-2 text-right tabular-nums">
                            {formatSalesYen(row.amount)}
                          </td>
                          <td className="py-1.5">
                            <LeaverInsuranceCell
                              workerId={row.worker.id}
                              state={leaverStates.get(row.worker.id)}
                              canEdit={canEdit}
                              busy={sswTodoBusy === row.worker.id || sswTodoBusy === "all"}
                              onMakeTodo={() => void makeLeaverCancelTodos([row.worker.id])}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* 請求書をどこまで作ったかの確認（機関ごとの「作成済み」の数） */}
      {billing.orgs.length > 0 && (
        <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
          <p className="flex items-center gap-2 text-sm">
            <FileCheck2 size={18} className="text-brand" />
            <span className="font-bold">請求書</span>
            <span className="tabular-nums">
              作成済み {invoiceProgress.created} / {invoiceProgress.total}機関
            </span>
            {invoiceProgress.remaining > 0 ? (
              <span className="rounded-full bg-seal/10 px-2 py-0.5 text-xs font-bold text-seal tabular-nums">
                残り {invoiceProgress.remaining}機関
              </span>
            ) : (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs font-bold text-brand">
                すべて作成済み
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => setOnlyUncreated((v) => !v)}
            className={`min-h-[36px] rounded-lg border px-3 text-xs font-bold ${
              onlyUncreated ? "border-brand bg-brand text-brand-foreground" : "border-border text-brand"
            }`}
          >
            {onlyUncreated ? "すべての機関を表示" : "未作成のみ表示"}
          </button>
          <p className="w-full text-xs text-muted">
            「この機関のみ」でエクセルを出すと自動で作成済みになります。freeeで直接作った分は、
            機関ごとの「未作成」を押して作成済みにできます。
          </p>

          {/* 督促状を出した機関（未入金の追いかけ用。出していない機関のほうが多いので数だけ出す） */}
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3">
            <p className="flex items-center gap-2 text-sm">
              <MailWarning size={18} className="text-seal" />
              <span className="font-bold">督促状</span>
              <span className="tabular-nums">発行済み {reminderCount}機関</span>
            </p>
            {reminderCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyReminded((v) => !v)}
                className={`min-h-[36px] rounded-lg border px-3 text-xs font-bold ${
                  onlyReminded ? "border-seal bg-seal text-white" : "border-border text-seal"
                }`}
              >
                {onlyReminded ? "すべての機関を表示" : "督促状を出した機関のみ"}
              </button>
            )}
            <p className="w-full text-xs text-muted">
              「督促状を印刷」を開くと自動で発行済みになります。押し直せば取り消せます。
            </p>
          </div>
        </Card>
      )}

      {/* 所属機関名で絞り込む（機関が増えても目的の会社にすぐ行けるように） */}
      {billing.orgs.length > 0 && (
        <div className="relative">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={orgQuery}
            onChange={(e) => setOrgQuery(e.target.value)}
            placeholder="所属機関名で検索（例: 國崎）"
            className="min-h-[44px] w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm"
          />
          {orgQuery && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted">
              {visibleOrgs.length}件
            </span>
          )}
        </div>
      )}

      {billing.orgs.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted">
          {monthLabel(month)}に在籍していた支援対象者がいません。
        </Card>
      ) : visibleOrgs.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted">
          {orgQuery
            ? `「${orgQuery}」に一致する所属機関はありません。`
            : "請求書が未作成の所属機関はありません（すべて作成済みです）。"}
        </Card>
      ) : (
        visibleOrgs.map((org) => {
          const open = openOrgId === org.organizationId;
          return (
            <Card key={org.organizationId || "none"} className="p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpenOrgId(open ? null : org.organizationId);
                    setFeeDraft("");
                    // 請求・入金の記録は機関ごとの内容なので切り替え時に閉じて消す
                    setShowReminder(false);
                    setOrgInvoices([]);
                    setCurrentInvoiceNo("");
                    setCurrentAmountExcl("");
                    setCurrentTax("");
                    setCurrentTaxFree("");
                    setCurrentAmount("");
                    setShowPastForm(false);
                    resetPastForm();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                  {open ? (
                    <ChevronDown size={16} className="shrink-0 text-muted" />
                  ) : (
                    <ChevronRight size={16} className="shrink-0 text-muted" />
                  )}
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-sm font-bold">{org.organizationName}</span>
                      {/* 請求書を作ったかどうか。名前の横に出して一覧で確認できるようにする */}
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          invoiceCreatedOn[org.organizationId]
                            ? "bg-brand/10 text-brand"
                            : "bg-seal/10 text-seal"
                        }`}
                      >
                        {invoiceCreatedOn[org.organizationId] ? "請求書 作成済み" : "請求書 未作成"}
                      </span>
                      {/* 督促状は出した機関だけ印をつける（出していない機関のほうが多いため） */}
                      {reminderSentOn[org.organizationId] && (
                        <span className="shrink-0 rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-bold text-seal">
                          督促状 発行済み
                        </span>
                      )}
                      {/* 過去の請求に残額が残っている機関のアラート（追いかけ漏れの防止） */}
                      {unpaidOrgIds.has(org.organizationId) && (
                        <span
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-bold text-seal"
                          title="支払残がある過去の請求があります。機関を開いて「請求・入金の記録」で確認してください"
                        >
                          <AlertTriangle size={11} />
                          未入金あり
                        </span>
                      )}
                    </span>
                    <span className="block text-xs text-muted">
                      {org.rows.length}名
                      {org.leftCount > 0 && `（うち当月退職 ${org.leftCount}名）`} ・{" "}
                      <span className="font-bold text-brand">{formatSalesYen(org.total)}</span>
                      {invoiceCreatedOn[org.organizationId] && (
                        <span className="text-muted">
                          {" "}
                          ・ 請求書作成 {invoiceCreatedOn[org.organizationId]}
                        </span>
                      )}
                      {reminderSentOn[org.organizationId] && (
                        <span className="text-seal">
                          {" "}
                          ・ 督促状 {reminderSentOn[org.organizationId]}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-1.5">
                  {/* 請求書を作成したかどうかの手入力（freeeで直接作った分もここで印をつけられる） */}
                  {canEdit && org.organizationId && (
                    <button
                      type="button"
                      disabled={createdBusyId === org.organizationId}
                      onClick={() =>
                        void markInvoiceCreated(
                          org.organizationId,
                          !invoiceCreatedOn[org.organizationId],
                        )
                      }
                      title={
                        invoiceCreatedOn[org.organizationId]
                          ? `${invoiceCreatedOn[org.organizationId]}に作成済みにしました。押すと未作成に戻します`
                          : "請求書を作成したら押してください"
                      }
                      className={`flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold disabled:opacity-50 ${
                        invoiceCreatedOn[org.organizationId]
                          ? "border-brand bg-brand/10 text-brand"
                          : "border-border text-muted"
                      }`}
                    >
                      {createdBusyId === org.organizationId ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : invoiceCreatedOn[org.organizationId] ? (
                        <FileCheck2 size={14} />
                      ) : (
                        <Square size={14} />
                      )}
                      {invoiceCreatedOn[org.organizationId] ? "作成済み" : "未作成"}
                    </button>
                  )}
                  {/* 請求書（freee）の備考欄に貼る文章のコピー（許可おりた人・退職者） */}
                  {orgRemarks(org) && (
                    <button
                      type="button"
                      onClick={() => void copyRemarks(org)}
                      title="請求書の備考欄に貼る文章（許可おりた人・退職者）をコピーします"
                      className="flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-brand"
                    >
                      {copiedOrgId === org.organizationId ? <Check size={14} /> : <Copy size={14} />}
                      {copiedOrgId === org.organizationId ? "コピーしました" : "備考欄"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void download(org)}
                    className="flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-brand disabled:opacity-50"
                  >
                    <Download size={14} />
                    この機関のみ
                  </button>
                </div>
                {/* 請求書PDFをアップロードして名簿と照合し、No.付きPDFを作る。
                    ボタンは「この機関のみ」の横に並び、結果は下の行いっぱいに折り返して出る。
                    メモ（請求しない理由）がある人は漏れではなく「請求しない人」として出す */}
                <InvoicePdfCheck org={org} notes={regNotes} />
              </div>

              {open && canEdit && org.organizationId && (org.rows[0]?.monthlyFee ?? 0) <= 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span className="font-bold">支援代（月額）が未登録です。ここから登録できます:</span>
                  <input
                    value={formatAmountInput(feeDraft)}
                    onChange={(e) => setFeeDraft(e.target.value.replace(/[^0-9]/g, ""))}
                    inputMode="numeric"
                    placeholder="例: 12,000"
                    className="min-h-[32px] w-28 rounded-lg border border-border bg-surface px-2 text-xs text-foreground focus:border-brand focus:outline-none"
                  />
                  <span>円</span>
                  <button
                    type="button"
                    disabled={feeSaving || !feeDraft}
                    onClick={() => void saveOrgFee(org.organizationId)}
                    className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground disabled:opacity-50"
                  >
                    {feeSaving ? "保存中…" : "保存"}
                  </button>
                  <span className="text-[10px]">所属機関の「毎月の支援代」に保存され、集計にすぐ反映されます</span>
                </div>
              )}

              {/* 請求・入金の記録と督促状の作成。記録は月ごとに保存され積み上がっていく */}
              {open && canEdit && (
                <div className="mt-2 rounded-xl border border-border p-3">
                  <button
                    type="button"
                    onClick={() => void toggleReminder(org)}
                    className="flex items-center gap-1 text-xs font-bold text-brand"
                  >
                    {showReminder ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    請求・入金の記録と督促状（未入金のご確認）
                  </button>
                  {showReminder && (
                    <div className="mt-2 space-y-3">
                      <p className="text-[11px] leading-relaxed text-muted">
                        今回の請求書番号と実際の請求金額を保存すると、月ごとの記録として残ります。
                        入金があったら入金済み額・入金日を記録してください（「全額入金」で一括記録）。
                        残額が残っている請求は督促状の一覧に自動で載り、参考合計は今回のご請求と合算した金額になります。
                        請求日は対象月の翌月1日、支払期限はその月末です（例: 対象月2026年6月 → 請求日2026年7月1日）。
                        金額は<b>税抜（課税対象）・消費税・非課税</b>に分けて入れてください（上の集計・名簿は税抜です）。
                        非課税は特定技能総合保険など消費税がかからない項目です。
                        入金日を入れると、その入金に対する領収書を発行できます。
                        過去の未入金分は「過去分の請求を追加」から対象の年月を選んで登録できます。
                        表の請求書番号・請求金額はあとから直接直せます（欄から離れると保存されます）。
                      </p>

                      {/* 今回（対象月）の請求の保存 */}
                      <div className="flex flex-wrap items-end gap-2 rounded-lg bg-background p-2.5">
                        <div className="leading-tight">
                          <span className="text-xs font-bold">{monthLabel(month)}分の請求</span>
                          <span className="block text-[10px] text-muted">
                            請求日 {ymdText(invoiceBilledOn(month))}
                          </span>
                        </div>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-bold text-muted">請求書番号</span>
                          <input
                            value={currentInvoiceNo}
                            onChange={(e) => setCurrentInvoiceNo(e.target.value)}
                            placeholder="INV-…"
                            className="min-h-[36px] w-40 rounded-lg border border-border bg-surface px-2 text-xs"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-bold text-muted">
                            税抜金額（集計 {formatSalesYen(org.total)}）
                          </span>
                          <input
                            value={formatAmountInput(currentAmountExcl)}
                            onChange={(e) =>
                              setExclAndFill(
                                e.target.value,
                                currentTaxFree,
                                setCurrentAmountExcl,
                                setCurrentTax,
                                setCurrentAmount,
                              )
                            }
                            inputMode="numeric"
                            className="min-h-[36px] w-28 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-bold text-muted">消費税額</span>
                          <input
                            value={formatAmountInput(currentTax)}
                            onChange={(e) =>
                              setTaxAndFill(
                                e.target.value,
                                currentAmountExcl,
                                currentTaxFree,
                                setCurrentTax,
                                setCurrentAmount,
                              )
                            }
                            inputMode="numeric"
                            className="min-h-[36px] w-24 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-bold text-muted">非課税額</span>
                          <input
                            value={formatAmountInput(currentTaxFree)}
                            onChange={(e) =>
                              setTaxFreeAndFill(
                                e.target.value,
                                currentAmountExcl,
                                currentTax,
                                setCurrentTaxFree,
                                setCurrentAmount,
                              )
                            }
                            inputMode="numeric"
                            placeholder="0"
                            title="特定技能総合保険など消費税がかからない項目"
                            className="min-h-[36px] w-24 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] font-bold text-muted">税込金額（請求額）</span>
                          <input
                            value={formatAmountInput(currentAmount)}
                            onChange={(e) => setCurrentAmount(digits(e.target.value))}
                            inputMode="numeric"
                            className="min-h-[36px] w-28 rounded-lg border border-border bg-surface px-2 text-right text-xs font-bold tabular-nums"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={invBusy}
                          onClick={() => void saveCurrentInvoice(org)}
                          className="min-h-[36px] rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
                        >
                          {invBusy ? "保存中…" : "保存"}
                        </button>
                        {orgInvoices.some((r) => r.month === month) && (
                          <span className="text-[11px] font-bold text-status-approved-fg">保存済み</span>
                        )}
                        {currentAmount &&
                          !taxBreakdownMatches(
                            Number(currentAmountExcl) || 0,
                            Number(currentTax) || 0,
                            Number(currentTaxFree) || 0,
                            Number(currentAmount) || 0,
                          ) && (
                            <span className="w-full text-[11px] font-bold text-seal">
                              税抜 {formatSalesYen(Number(currentAmountExcl) || 0)} ＋ 消費税{" "}
                              {formatSalesYen(Number(currentTax) || 0)} ＋ 非課税{" "}
                              {formatSalesYen(Number(currentTaxFree) || 0)} が税込{" "}
                              {formatSalesYen(Number(currentAmount) || 0)} と合いません。請求書の金額をご確認ください。
                            </span>
                          )}
                      </div>

                      {/* 過去分の請求をあとから登録する（過去の未入金を督促状に載せるため） */}
                      <div className="rounded-lg border border-dashed border-border p-2.5">
                        <button
                          type="button"
                          onClick={() => setShowPastForm((v) => !v)}
                          className="flex items-center gap-1 text-xs font-bold text-brand"
                        >
                          {showPastForm ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          過去分の請求を追加（未入金の記録を入れる）
                        </button>
                        {showPastForm && (
                          <div className="mt-2 space-y-2">
                            <p className="text-[11px] leading-relaxed text-muted">
                              このシステムを使う前に請求した分など、過去の請求をあとから登録できます。
                              入金がまだなら入金済み額は空のままにしてください（残額がそのまま督促状に載ります）。
                              一部だけ入金があった場合は、その金額と入金日を入れてください。
                            </p>
                            <div className="flex flex-wrap items-end gap-2">
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">対象の年月</span>
                                <input
                                  type="month"
                                  value={pastMonth}
                                  max={month}
                                  onChange={(e) => setPastMonth(e.target.value)}
                                  className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs"
                                />
                              </label>
                              <div className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">請求日</span>
                                <span className="flex min-h-[36px] items-center text-xs tabular-nums">
                                  {isMonthStr(pastMonth) ? ymdText(invoiceBilledOn(pastMonth)) : "—"}
                                </span>
                              </div>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">請求書番号</span>
                                <input
                                  value={pastInvoiceNo}
                                  onChange={(e) => setPastInvoiceNo(e.target.value)}
                                  placeholder="INV-…"
                                  className="min-h-[36px] w-40 rounded-lg border border-border bg-surface px-2 text-xs"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">税抜金額</span>
                                <input
                                  value={formatAmountInput(pastAmountExcl)}
                                  onChange={(e) =>
                                    setExclAndFill(
                                      e.target.value,
                                      pastTaxFree,
                                      setPastAmountExcl,
                                      setPastTax,
                                      setPastAmount,
                                    )
                                  }
                                  inputMode="numeric"
                                  placeholder="0"
                                  className="min-h-[36px] w-28 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">消費税額</span>
                                <input
                                  value={formatAmountInput(pastTax)}
                                  onChange={(e) =>
                                    setTaxAndFill(
                                      e.target.value,
                                      pastAmountExcl,
                                      pastTaxFree,
                                      setPastTax,
                                      setPastAmount,
                                    )
                                  }
                                  inputMode="numeric"
                                  placeholder="0"
                                  className="min-h-[36px] w-24 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">非課税額</span>
                                <input
                                  value={formatAmountInput(pastTaxFree)}
                                  onChange={(e) =>
                                    setTaxFreeAndFill(
                                      e.target.value,
                                      pastAmountExcl,
                                      pastTax,
                                      setPastTaxFree,
                                      setPastAmount,
                                    )
                                  }
                                  inputMode="numeric"
                                  placeholder="0"
                                  title="特定技能総合保険など消費税がかからない項目"
                                  className="min-h-[36px] w-24 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">税込金額（請求額）</span>
                                <input
                                  value={formatAmountInput(pastAmount)}
                                  onChange={(e) => setPastAmount(digits(e.target.value))}
                                  inputMode="numeric"
                                  placeholder="0"
                                  className="min-h-[36px] w-28 rounded-lg border border-border bg-surface px-2 text-right text-xs font-bold tabular-nums"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">
                                  入金済み額（税込・任意）
                                </span>
                                <input
                                  value={formatAmountInput(pastPaid)}
                                  onChange={(e) => setPastPaid(e.target.value.replace(/[^0-9]/g, ""))}
                                  inputMode="numeric"
                                  placeholder="0"
                                  className="min-h-[36px] w-28 rounded-lg border border-border bg-surface px-2 text-right text-xs tabular-nums"
                                />
                              </label>
                              <label className="flex flex-col gap-0.5">
                                <span className="text-[10px] font-bold text-muted">入金日（任意）</span>
                                <input
                                  type="date"
                                  value={pastPaidOn}
                                  onChange={(e) => setPastPaidOn(e.target.value)}
                                  className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs"
                                />
                              </label>
                              <button
                                type="button"
                                disabled={invBusy || !pastMonth}
                                onClick={() => void savePastInvoice(org)}
                                className="min-h-[36px] rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
                              >
                                {invBusy ? "保存中…" : "この月を追加"}
                              </button>
                            </div>
                            {pastAmount &&
                              !taxBreakdownMatches(
                                Number(pastAmountExcl) || 0,
                                Number(pastTax) || 0,
                                Number(pastTaxFree) || 0,
                                Number(pastAmount) || 0,
                              ) && (
                                <p className="text-[11px] font-bold text-seal">
                                  税抜 ＋ 消費税 ＋ 非課税 が税込と合っていません。請求書の金額をご確認ください。
                                </p>
                              )}
                            {pastMonth && orgInvoices.some((r) => r.month === pastMonth) && (
                              <p className="text-[11px] font-bold text-seal">
                                {monthLabel(pastMonth)}分はすでに記録があります。保存すると上書きされます。
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* 保存済みの請求と入金の記録（新しい月から） */}
                      {invLoading ? (
                        <p className="flex items-center gap-1.5 text-xs text-muted">
                          <Loader2 size={13} className="animate-spin" />
                          読み込み中…
                        </p>
                      ) : orgInvoices.length === 0 ? (
                        <p className="text-xs text-muted">
                          まだ記録がありません。上の「保存」で今回分から、
                          「過去分の請求を追加」で以前の未入金分から記録を始められます。
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[1120px] border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-border text-left text-muted">
                                <th className="py-1.5 pr-2 font-bold">対象月</th>
                                <th className="py-1.5 pr-2 font-bold">請求日</th>
                                <th className="py-1.5 pr-2 font-bold">請求書番号</th>
                                <th className="py-1.5 pr-2 text-right font-bold">税抜金額</th>
                                <th className="py-1.5 pr-2 text-right font-bold">消費税額</th>
                                <th className="py-1.5 pr-2 text-right font-bold">非課税額</th>
                                <th className="py-1.5 pr-2 text-right font-bold">税込金額</th>
                                <th className="py-1.5 pr-2 text-right font-bold">入金済み額（税込）</th>
                                <th className="py-1.5 pr-2 font-bold">入金日</th>
                                <th className="py-1.5 pr-2 text-right font-bold">残額</th>
                                <th className="py-1.5 pr-2 font-bold">状態</th>
                                <th className="py-1.5 font-bold" />
                              </tr>
                            </thead>
                            <tbody>
                              {orgInvoices.map((inv) => {
                                const remaining = Math.max(inv.amount - inv.paid, 0);
                                return (
                                  <tr key={inv.id} className="border-b border-border/60">
                                    <td className="py-1.5 pr-2 tabular-nums">{monthLabel(inv.month)}</td>
                                    <td className="py-1.5 pr-2 tabular-nums">
                                      {ymdText(invoiceBilledOn(inv.month))}
                                    </td>
                                    <td className="py-1.5 pr-2">
                                      <input
                                        key={`${inv.id}-no-${inv.invoice_no}`}
                                        defaultValue={inv.invoice_no}
                                        onBlur={(e) => {
                                          const v = e.target.value.trim();
                                          if (v !== inv.invoice_no) void patchInvoice(inv.id, { invoice_no: v });
                                        }}
                                        placeholder="INV-…"
                                        className="w-36 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right">
                                      <input
                                        key={`${inv.id}-excl-${inv.amount_excl}`}
                                        defaultValue={inv.amount_excl ? formatAmountInput(String(inv.amount_excl)) : ""}
                                        onChange={(e) => formatAmountWhileTyping(e.target)}
                                        onBlur={(e) => {
                                          const v = Number(digits(e.target.value)) || 0;
                                          if (v === inv.amount_excl) return;
                                          // 税抜を直したら消費税と税込も合わせて入れ直す
                                          const t = taxFromExcl(v);
                                          void patchInvoice(inv.id, {
                                            amount_excl: v,
                                            tax: t,
                                            amount: v + t + inv.tax_free,
                                          });
                                        }}
                                        inputMode="numeric"
                                        placeholder="0"
                                        className="w-24 rounded-lg border border-border bg-background px-1.5 py-1 text-right text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right">
                                      <input
                                        key={`${inv.id}-tax-${inv.tax}`}
                                        defaultValue={inv.tax ? formatAmountInput(String(inv.tax)) : ""}
                                        onChange={(e) => formatAmountWhileTyping(e.target)}
                                        onBlur={(e) => {
                                          const v = Number(digits(e.target.value)) || 0;
                                          if (v === inv.tax) return;
                                          void patchInvoice(inv.id, {
                                            tax: v,
                                            amount: inv.amount_excl + v + inv.tax_free,
                                          });
                                        }}
                                        inputMode="numeric"
                                        placeholder="0"
                                        className="w-20 rounded-lg border border-border bg-background px-1.5 py-1 text-right text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right">
                                      <input
                                        key={`${inv.id}-free-${inv.tax_free}`}
                                        defaultValue={inv.tax_free ? formatAmountInput(String(inv.tax_free)) : ""}
                                        onChange={(e) => formatAmountWhileTyping(e.target)}
                                        onBlur={(e) => {
                                          const v = Number(digits(e.target.value)) || 0;
                                          if (v === inv.tax_free) return;
                                          void patchInvoice(inv.id, {
                                            tax_free: v,
                                            amount: inv.amount_excl + inv.tax + v,
                                          });
                                        }}
                                        inputMode="numeric"
                                        placeholder="0"
                                        title="特定技能総合保険など消費税がかからない項目"
                                        className="w-20 rounded-lg border border-border bg-background px-1.5 py-1 text-right text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right">
                                      <input
                                        key={`${inv.id}-amt-${inv.amount}`}
                                        defaultValue={inv.amount ? formatAmountInput(String(inv.amount)) : ""}
                                        onChange={(e) => formatAmountWhileTyping(e.target)}
                                        onBlur={(e) => {
                                          const v = Number(digits(e.target.value)) || 0;
                                          if (v !== inv.amount) void patchInvoice(inv.id, { amount: v });
                                        }}
                                        inputMode="numeric"
                                        placeholder="0"
                                        className={`w-24 rounded-lg border bg-background px-1.5 py-1 text-right text-xs font-bold tabular-nums ${
                                          taxBreakdownMatches(
                                            inv.amount_excl,
                                            inv.tax,
                                            inv.tax_free,
                                            inv.amount,
                                          )
                                            ? "border-border"
                                            : "border-seal text-seal"
                                        }`}
                                        title={
                                          taxBreakdownMatches(
                                            inv.amount_excl,
                                            inv.tax,
                                            inv.tax_free,
                                            inv.amount,
                                          )
                                            ? undefined
                                            : "税抜＋消費税＋非課税が税込と合っていません"
                                        }
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right">
                                      <input
                                        key={`${inv.id}-${inv.paid}`}
                                        defaultValue={inv.paid ? formatAmountInput(String(inv.paid)) : ""}
                                        onChange={(e) => formatAmountWhileTyping(e.target)}
                                        onBlur={(e) => {
                                          const v = Number(e.target.value.replace(/[^0-9]/g, "")) || 0;
                                          if (v !== inv.paid) void patchInvoice(inv.id, { paid: v });
                                        }}
                                        inputMode="numeric"
                                        placeholder="0"
                                        className="w-24 rounded-lg border border-border bg-background px-1.5 py-1 text-right text-xs tabular-nums"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2">
                                      <input
                                        type="date"
                                        value={inv.paid_on ?? ""}
                                        onChange={(e) =>
                                          void patchInvoice(inv.id, { paid_on: e.target.value || null })
                                        }
                                        className="rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
                                      />
                                    </td>
                                    <td className="py-1.5 pr-2 text-right font-bold tabular-nums">
                                      {formatSalesYen(remaining)}
                                    </td>
                                    <td className="py-1.5 pr-2">
                                      {remaining === 0 && inv.amount > 0 ? (
                                        <span className="rounded-full bg-status-approved-bg px-2 py-0.5 text-[10px] font-bold text-status-approved-fg">
                                          入金済み
                                        </span>
                                      ) : inv.paid > 0 ? (
                                        <span className="rounded-full bg-status-notice-bg px-2 py-0.5 text-[10px] font-bold text-status-notice-fg">
                                          一部入金
                                        </span>
                                      ) : inv.month === month ? (
                                        <span className="rounded-full bg-background px-2 py-0.5 text-[10px] font-bold text-muted ring-1 ring-border">
                                          請求中
                                        </span>
                                      ) : (
                                        <span className="rounded-full bg-seal/10 px-2 py-0.5 text-[10px] font-bold text-seal">
                                          未入金
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-1.5 text-right">
                                      {remaining > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void patchInvoice(inv.id, { paid: inv.amount, paid_on: today })
                                          }
                                          className="mr-2 text-[10px] font-bold text-brand underline"
                                        >
                                          全額入金
                                        </button>
                                      )}
                                      {/* 入金日が入っている記録は、その入金に対する領収書を発行できる */}
                                      {inv.paid > 0 && inv.paid_on && (
                                        <Link
                                          href={`/sales/receipt?org=${encodeURIComponent(
                                            org.organizationId,
                                          )}&month=${inv.month}`}
                                          className="mr-2 text-[10px] font-bold text-brand underline"
                                        >
                                          領収書
                                        </Link>
                                      )}
                                      <button
                                        type="button"
                                        aria-label="この記録を削除"
                                        onClick={() => void removeInvoice(inv.id)}
                                        className="text-[10px] font-bold text-seal underline"
                                      >
                                        削除
                                      </button>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-xs font-bold">
                          未入金の残額合計（今回分を除く）:{" "}
                          <span className="text-seal">
                            {formatSalesYen(savedUnpaidRows().reduce((s2, r) => s2 + (r.amount - r.paid), 0))}
                          </span>
                        </span>
                        <span className="text-xs font-bold">
                          参考合計（今回分と合算）:{" "}
                          <span className="text-brand">
                            {formatSalesYen(
                              reminderTotal({ unpaid: savedUnpaidRows(), current: currentInvoiceFor(org) }),
                            )}
                          </span>
                        </span>
                        {/* 発行済みの印。押して取り消せる（誤って開いたときのため） */}
                        {canEdit && org.organizationId && (
                          <button
                            type="button"
                            disabled={reminderBusyId === org.organizationId}
                            onClick={() =>
                              void markReminderSent(
                                org.organizationId,
                                !reminderSentOn[org.organizationId],
                              )
                            }
                            title={
                              reminderSentOn[org.organizationId]
                                ? `${reminderSentOn[org.organizationId]}に発行済みにしました。押すと未発行に戻します`
                                : "督促状を発行したら押してください（印刷を開くと自動で記録されます）"
                            }
                            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-xs font-bold disabled:opacity-50 ${
                              reminderSentOn[org.organizationId]
                                ? "border-seal bg-seal/10 text-seal"
                                : "border-border text-muted"
                            }`}
                          >
                            {reminderBusyId === org.organizationId ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <MailWarning size={14} />
                            )}
                            {reminderSentOn[org.organizationId]
                              ? `督促状 発行済み（${reminderSentOn[org.organizationId]}）`
                              : "督促状 未発行"}
                          </button>
                        )}
                        {savedUnpaidRows().length > 0 ? (
                          <Link
                            href={reminderHref(org)}
                            // 印刷ページを開いた時点で発行済みとして記録する
                            onClick={() => {
                              if (canEdit && !reminderSentOn[org.organizationId]) {
                                void markReminderSent(org.organizationId, true);
                              }
                            }}
                            className="ml-auto inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-brand-foreground"
                          >
                            <Printer size={16} />
                            督促状を印刷
                          </Link>
                        ) : (
                          <span className="ml-auto inline-flex min-h-[44px] cursor-not-allowed items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-brand-foreground opacity-50">
                            <Printer size={16} />
                            督促状を印刷
                          </span>
                        )}
                      </div>
                      {savedUnpaidRows().length === 0 && (
                        <p className="text-[11px] text-muted">
                          残額が残っている過去の請求がないため、督促状は作成できません（未入金が出たときに使えます）。
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* 備考欄のプレビュー（コピーされる内容の確認用） */}
              {open && orgRemarks(org) && (
                <div className="mt-2 rounded-xl bg-background p-3">
                  <p className="mb-1 text-[11px] font-bold text-muted">請求書の備考欄（コピー用）</p>
                  <pre className="whitespace-pre-wrap font-sans text-[11px] leading-relaxed">
                    {orgRemarks(org)}
                  </pre>
                </div>
              )}

              {/* 対象の年月にこの機関で雇用開始した人の印刷（一覧表・A4個人票）。
                  雇用開始日は所属機関別の記録を優先し、期間は対象の年月の初日〜末日 */}
              {open && org.organizationId && (
                <EmploymentStartPrintLinks
                  organizationId={org.organizationId}
                  month={month}
                  count={
                    org.rows.filter((r) =>
                      employmentStartInRange(
                        r.worker,
                        org.organizationId,
                        monthRange(month).from,
                        monthRange(month).to,
                      ),
                    ).length
                  }
                />
              )}
              {/* 対象の年月にこの機関を退職した人の印刷（一覧表・A4個人票）。退職日が対象の年月の初日〜末日の人 */}
              {open && org.organizationId && (
                <PeriodPrintLinks
                  label={`${monthLabel(month)}に退職した人`}
                  count={org.rows.filter((r) => r.leftThisMonth || r.transferredOut).length}
                  listHref={leavingPrintUrl(org.organizationId, month, "list")}
                  sheetsHref={leavingPrintUrl(org.organizationId, month, "sheets")}
                />
              )}

              {open && (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[1380px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-muted">
                        <th className="py-1.5 pr-2 font-bold">氏名</th>
                        <th className="py-1.5 pr-2 font-bold">在留資格</th>
                        <th className="py-1.5 pr-2 font-bold">
                          {/* 在籍名簿は雇用開始日の古い順が既定。押すと並び順を変えられる */}
                          <button
                            type="button"
                            onClick={cycleEmploymentSort}
                            title="クリックで 古い順 → 新しい順 → 氏名順 に切り替え（並び順は次回も引き継がれます）"
                            className="inline-flex items-center gap-1 font-bold hover:text-brand"
                          >
                            雇用開始日
                            {employmentSort === "asc" ? (
                              <ArrowUp size={12} />
                            ) : employmentSort === "desc" ? (
                              <ArrowDown size={12} />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="py-1.5 pr-2 font-bold">許可日</th>
                        <th className="py-1.5 pr-2 font-bold">期限日</th>
                        <th className="py-1.5 pr-2 font-bold">
                          <button
                            type="button"
                            onClick={cycleSalesNoSort}
                            title="クリックで 昇順 → 降順 → 氏名順 に切り替え（並び順は次回も引き継がれます）"
                            className="inline-flex items-center gap-1 font-bold hover:text-brand"
                          >
                            定期売上No.
                            {salesNoSort === "asc" ? (
                              <ArrowUp size={12} />
                            ) : salesNoSort === "desc" ? (
                              <ArrowDown size={12} />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="py-1.5 pr-2 font-bold">
                          <button
                            type="button"
                            onClick={cyclePermitNoSort}
                            title="クリックで 降順（これから入力する人が上）→ 昇順 → 氏名順 に切り替え（並び順は次回も引き継がれます）"
                            className="inline-flex items-center gap-1 font-bold hover:text-brand"
                          >
                            許可売上No.
                            {permitNoSort === "asc" ? (
                              <ArrowUp size={12} />
                            ) : permitNoSort === "desc" ? (
                              <ArrowDown size={12} />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="py-1.5 pr-2 font-bold">保険No.</th>
                        <th
                          className="py-1.5 pr-2 font-bold"
                          title="特定技能総合保険の解約金（返戻金）の解約売上No.。TODO ＞ 特定技能総合保険の「解約済み・返戻金」で入れます"
                        >
                          保険解約No.
                        </th>
                        <th className="py-1.5 pr-2 font-bold">紹介手数料No.</th>
                        <th className="py-1.5 pr-2 text-right font-bold">支援代（月額）</th>
                        <th className="py-1.5 pr-2 font-bold">支援費算定期間</th>
                        <th className="py-1.5 pr-2 font-bold">日数</th>
                        <th className="py-1.5 pr-2 font-bold">
                          {/* 日割り計算の人を先頭にまとめる切り替え（まとめて確認・調整する用） */}
                          <button
                            type="button"
                            onClick={toggleGroupDaily}
                            title="クリックで日割り計算の人を先頭にまとめて表示します（もう一度押すと戻ります。次回も引き継がれます）"
                            className={`inline-flex items-center gap-1 font-bold hover:text-brand ${
                              groupDaily ? "text-brand" : ""
                            }`}
                          >
                            区分
                            {groupDaily ? (
                              <ArrowUp size={12} />
                            ) : (
                              <ArrowUpDown size={12} className="opacity-50" />
                            )}
                          </button>
                        </th>
                        <th className="py-1.5 pr-2 text-right font-bold">支援費請求額</th>
                        <th className="py-1.5 pr-2 font-bold">メモ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortRows(org.rows, org.organizationId).map((row) => (
                        <tr key={row.worker.id} className="border-b border-border/60">
                          <td className="py-1.5 pr-2">
                            <Link
                              href={`/workers/${row.worker.id}`}
                              className="font-bold underline-offset-2 hover:text-brand hover:underline"
                            >
                              {row.worker.name}
                            </Link>
                            {/* 氏名を freee の検索やメールに貼りやすいようにコピーできる */}
                            <CopyButton
                              value={row.worker.name}
                              label="氏名をコピー"
                              size={12}
                              className="ml-0.5 align-middle"
                            />
                            {/* 対象の年月に許可が下りた人はグリーンのバッジで表示
                                （転職者の前の機関側の行では、許可は新しい機関のことなので出さない） */}
                            {!row.transferredOut &&
                              permitInMonth(row.worker.residence_permit_date) && (
                                <span className="ml-1 rounded-full bg-status-approved-bg px-1.5 py-0.5 text-[10px] font-bold text-status-approved-fg">
                                  許可日 {mdText(row.worker.residence_permit_date ?? "")}
                                </span>
                              )}
                            {row.leftThisMonth && (
                              <span className="ml-1 rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal">
                                退職 {row.worker.leaving_on}
                              </span>
                            )}
                            {/* 申請準備の見積書（収入印紙代の負担を選んでいる人だけ）。申請詳細と同じ見積書を開く */}
                            {(() => {
                              const picked = pickEstimateChecklist(
                                prepBriefs[row.worker.id] ?? [],
                                org.organizationName,
                                normalizeOrganizationIntake(mergedOrgs.find((o) => o.id === org.organizationId)?.intake).stamp_fee_payer,
                              );
                              return picked ? (
                                <Link
                                  href={estimateHref(row.worker.id, picked.checklist.todo_no)}
                                  className="ml-1 inline-flex items-center rounded-full border border-brand/40 px-1.5 py-0.5 text-[10px] font-bold text-brand hover:bg-brand/10"
                                  title={`申請準備の見積書（収入印紙代 ${stampFeePayerLabel(picked.payer)}）を開く`}
                                >
                                  🧾 見積書（{stampFeePayerLabel(picked.payer)}）
                                </Link>
                              ) : null;
                            })()}
                          </td>
                          {/* 今月が更新許可なのに外国人情報の在留資格に「更新」が無い人は「更新」を付けて出す */}
                          <td className="py-1.5 pr-2 text-muted">
                            {residenceWithRenewal(
                              row.worker.residence_status,
                              (permitContents[row.worker.id] ?? "").includes("更新"),
                            )}
                          </td>
                          {/* その機関での雇用開始日（所属機関別の記録を優先）。許可日の前に置く */}
                          <td className="py-1.5 pr-2 tabular-nums text-muted">
                            {employmentStartForOrg(row.worker, org.organizationId) || "—"}
                            {/* 年の打ち間違い（0206-09-04 など）は判定で未登録あつかいにし、直してもらう */}
                            {implausibleDateNote(employmentStartForOrg(row.worker, org.organizationId)) && (
                              <span
                                className="ml-1 inline-flex items-center gap-0.5 rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal"
                                title={implausibleDateNote(employmentStartForOrg(row.worker, org.organizationId)) ?? ""}
                              >
                                <TriangleAlert size={11} />
                                日付が不正
                              </span>
                            )}
                          </td>
                          {/* 在留許可日・在留期限（機関からの問い合わせにこの画面だけで答えられるように） */}
                          <td className="py-1.5 pr-2 tabular-nums text-muted">
                            {row.worker.residence_permit_date ?? "—"}
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums text-muted">
                            {row.worker.residence_expiry_date ?? "—"}
                            {/* 期限切れ: 更新申請の審査中（特例期間）ならそのマーク、
                                対応状況が入っていなければ注意を出す。
                                対応状況の欄が空でも、入管申請に受付済みの記録があれば審査中と扱う */}
                            {!!row.worker.residence_expiry_date &&
                              row.worker.residence_expiry_date < today &&
                              (row.worker.residence_renewal_status === "審査中" ||
                              inReviewIds.has(row.worker.id) ? (
                                <span
                                  className="mt-0.5 block w-fit rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand"
                                  title="在留期限は過ぎていますが、更新申請の審査中です（特例期間）"
                                >
                                  審査中
                                </span>
                              ) : ["転職先にて対応中", "他登録支援機関にて対応中", "本人（行政書士）にて対応", "帰国"].includes(
                                  row.worker.residence_renewal_status ?? "",
                                ) ? (
                                <span className="mt-0.5 block w-fit rounded-full bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted">
                                  {row.worker.residence_renewal_status}
                                </span>
                              ) : (
                                <span
                                  className="mt-0.5 block w-fit rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal"
                                  title="在留期限を過ぎていますが、更新申請が審査中になっていません。外国人詳細の在留更新の対応状況を確かめてください"
                                >
                                  期限切れ・審査中になっていません
                                </span>
                              ))}
                          </td>
                          <td className="py-1.5 pr-2 align-top">
                            <div className="flex w-36 flex-col items-start gap-1">
                              {row.transferredOut ? (
                                /* 転職者の前の機関の行は、当時の番号（過去の定期売上No.）を出す。
                                   直すのは外国人詳細の「過去の定期売上No.」から */
                                <span
                                  className="tabular-nums text-muted"
                                  title="転職前の所属機関の定期売上No.（過去の番号）。直すときは外国人詳細の「過去の定期売上No.」で"
                                >
                                  {recurringSalesNoForRow(row, org.organizationId) || "—"}
                                  <span className="block text-[10px]">過去の番号（転職前）</span>
                                </span>
                              ) : canEdit ? (
                                <input
                                  defaultValue={row.worker.recurring_sales_no}
                                  onBlur={(e) => {
                                    const v = e.target.value;
                                    if (v !== row.worker.recurring_sales_no) {
                                      void saveSalesNo(row.worker.id, v);
                                    }
                                  }}
                                  placeholder="SP-…"
                                  className={`w-36 rounded-lg border px-1.5 py-1 text-xs ${
                                    row.worker.recurring_sales_no
                                      ? "border-border bg-background"
                                      : "border-seal/40 bg-seal/5"
                                  }`}
                                />
                              ) : (
                                <span className="text-muted">{row.worker.recurring_sales_no || "—"}</span>
                              )}
                              {/* 日割りの月はfreeeの定期売上の金額をそのまま使えないため、番号の下に注意を出す */}
                              {row.kind.includes("日割") && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal"
                                  title={`この月は「${row.kind}」です。freeeの定期売上の金額をそのまま使わず、日割りの金額に調整してください`}
                                >
                                  <AlertTriangle size={11} />
                                  日割り計算対象
                                </span>
                              )}
                              {/* ◯月分の支援代をfreeeに登録した記録（登録漏れ・二重登録の防止） */}
                              {regs[row.worker.id]?.registered_on ? (
                                <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-status-approved-bg px-2 py-0.5 text-[10px] font-bold text-status-approved-fg">
                                  <Check size={11} />
                                  {monthNum}月分の{regs[row.worker.id].fee_name}登録済み
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => void unregisterMonthly(row.worker.id)}
                                      disabled={regBusyId === row.worker.id}
                                      className="ml-0.5 underline"
                                    >
                                      取消
                                    </button>
                                  )}
                                </span>
                              ) : (
                                canEdit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void registerMonthly(row.worker.id, row.worker.residence_status)
                                    }
                                    disabled={regBusyId === row.worker.id}
                                    title={`freeeに${monthNum}月分の${feeNameFor(row.worker.residence_status)}を登録したら押して記録します`}
                                    className="rounded-lg border border-brand px-2 py-1 text-[10px] font-bold text-brand disabled:opacity-50"
                                  >
                                    freee売上登録
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                          {/* 許可売上No.・保険No.（売上明細の伝票番号をその場で直せる） */}
                          <SalesNoCell
                            entry={salesNos2[row.worker.id]?.permit ?? null}
                            monthNum={monthNum}
                            onToggleRegistered={(entryId, next) =>
                              toggleEntryRegistered(row.worker.id, "permit", entryId, next)
                            }
                            canEdit={canEdit}
                            active={permitInMonth(row.worker.residence_permit_date)}
                            placeholder="許可売上No."
                            onSave={(v, entryId) =>
                              saveEntryNo(
                                row.worker.id,
                                "permit",
                                entryId,
                                v,
                                row,
                                org.organizationId,
                              )
                            }
                          />
                          <SalesNoCell
                            entry={salesNos2[row.worker.id]?.insurance ?? null}
                            monthNum={monthNum}
                            onToggleRegistered={(entryId, next) =>
                              toggleEntryRegistered(row.worker.id, "insurance", entryId, next)
                            }
                            canEdit={canEdit}
                            active={permitInMonth(row.worker.residence_permit_date)}
                            placeholder="保険No."
                            // 特定技能2号は特定技能総合保険に加入できないので❌。
                            // 外国人負担の機関も弊社の売上にならないので❌
                            disabledText={
                              isSsw2Row(row) ||
                              insuranceBurdenOf(org.organizationId) === "外国人負担"
                                ? "❌"
                                : null
                            }
                            disabledTitle={
                              isSsw2Row(row)
                                ? "特定技能2号は特定技能総合保険に加入できないため、保険No.はありません"
                                : "特定技能総合保険が外国人負担のため、保険No.はありません"
                            }
                            onSave={(v, entryId) =>
                              saveEntryNo(
                                row.worker.id,
                                "insurance",
                                entryId,
                                v,
                                row,
                                org.organizationId,
                              )
                            }
                            // 保険No.の下に、いま加入している特定技能総合保険の有効期限（期限切れはアラート）
                            // その下に、特定技能総合保険の画面で計算した保険料（いくらだったか）
                            footer={
                              <>
                                <InsuranceExpiryNote
                                  expiry={row.worker.ssw_insurance_expiry_date}
                                  today={today}
                                />
                                <SswBilledPremiumNote worker={row.worker} />
                              </>
                            }
                          />
                          {/* 保険解約No.（特定技能総合保険の解約金の売上No.）。入力は特定技能総合保険の画面で行う */}
                          <td className="py-1.5 pr-2">
                            <InsuranceRefundNo worker={row.worker} />
                          </td>
                          {/* 紹介手数料No.（紹介手数料台帳の行とつながっていて、入金も記録できる）。
                              手数料・あっせんの有無は「この機関の分」だけを見る */}
                          <ReferralNoCell
                            fee={feeFor(row.worker.id, org.organizationId)}
                            canEdit={canEdit}
                            active={
                              permitInMonth(row.worker.residence_permit_date) ||
                              row.transferredOut === true
                            }
                            assenNoneReason={assenNoneNotes[row.worker.id]}
                            renewal={
                              (permitContents[row.worker.id] ?? "").includes("更新") ||
                              /更新$/.test((row.worker.residence_status ?? "").trim())
                            }
                            busy={
                              referralBusyKey ===
                              referralWorkerOrgKey(row.worker.id, org.organizationId)
                            }
                            applicationState={
                              appOrgKeys === null
                                ? "unknown"
                                : appOrgKeys.has(
                                      referralWorkerOrgKey(row.worker.id, org.organizationId),
                                    )
                                  ? "has"
                                  : "none"
                            }
                            today={today}
                            onSave={(v) => void saveReferralNo(row, org.organizationId, v)}
                            onRecordPaid={(paidOn) =>
                              void recordReferralPaid(row.worker.id, org.organizationId, paidOn)
                            }
                          />
                          <td className="py-1.5 pr-2 text-right tabular-nums">
                            {row.monthlyFee > 0 ? formatSalesYen(row.monthlyFee) : "未登録"}
                          </td>
                          <td className="py-1.5 pr-2 tabular-nums text-muted">{periodText(row)}</td>
                          <td className="py-1.5 pr-2 tabular-nums text-muted">{daysText(row)}</td>
                          <td className="py-1.5 pr-2 text-muted">{row.kind}</td>
                          <td className="py-1.5 pr-2 text-right font-bold tabular-nums">
                            {row.kind === "請求しない" ? (
                              <span className="text-seal">請求しない</span>
                            ) : (
                              formatSalesYen(row.amount)
                            )}
                            {/* 日割りの行は計算式を添える（退職日まで日割・許可日から日割） */}
                            {row.kind.includes("日割") && row.monthlyFee > 0 && (
                              <span className="block text-[10px] font-normal text-muted">
                                {formatSalesYen(row.monthlyFee)}÷{row.monthDays}日=
                                {formatSalesYen(dailyFee(row.monthlyFee, row.monthDays))}
                                （切り捨て）×{row.days}日
                              </span>
                            )}
                            {/* 病欠・帰国などでこの月の支援代をあえて請求しない切り替え */}
                            {canEdit && (
                              <button
                                type="button"
                                disabled={noChargeBusyId === row.worker.id}
                                onClick={() =>
                                  void toggleNoCharge(row.worker.id, row.worker.residence_status)
                                }
                                title={
                                  row.kind === "請求しない"
                                    ? "押すと請求する状態に戻します"
                                    : "この月の支援代を請求しない場合に押します（0円になり合計から外れます）"
                                }
                                className={`mt-0.5 block w-full rounded-lg border px-1.5 py-0.5 text-[10px] font-bold disabled:opacity-50 ${
                                  row.kind === "請求しない"
                                    ? "border-seal bg-seal/10 text-seal"
                                    : "border-seal/40 text-seal"
                                }`}
                              >
                                {noChargeBusyId === row.worker.id
                                  ? "保存中…"
                                  : row.kind === "請求しない"
                                    ? "請求しないを解除"
                                    : "請求しない"}
                              </button>
                            )}
                          </td>
                          <td className="py-1.5 pr-2">
                            {/* 請求しない場合の理由などを外国人×対象の年月ごとに残せる */}
                            {canEdit ? (
                              <input
                                key={`${row.worker.id}-${month}`}
                                defaultValue={regs[row.worker.id]?.note ?? ""}
                                onBlur={(e) => {
                                  const v = e.target.value.trim();
                                  if (v !== (regs[row.worker.id]?.note ?? "")) {
                                    void saveNote(row.worker.id, row.worker.residence_status, v);
                                  }
                                }}
                                placeholder="請求しない理由など"
                                className="w-40 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
                              />
                            ) : (
                              <span className="text-muted">{regs[row.worker.id]?.note || "—"}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      <tr>
                        {/* 雇用開始日・保険解約No.の列を足したぶん、合計の位置も右へ */}
                        <td colSpan={12} className="py-1.5 pr-2 text-right font-bold">
                          合計
                        </td>
                        <td className="py-1.5 pr-2 text-right font-bold tabular-nums text-brand">
                          {formatSalesYen(org.total)}
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })
      )}
    </div>
  );
}

// 当月許可者リストの定期売上No.の1マス。
// 番号があればコピーボタン付きで出し、「記入」「編集」を押すとその場で入力して保存できる
// （保存先は名簿と同じ workers.recurring_sales_no）
// 案件の1マス（当月許可者リスト）。freee販売のその機関の案件ページを別のタブで開く。
// リンクがまだ無い機関は「＋案件を登録」でその場で貼り付けて保存できる
// （保存先は所属機関の決算・売上タブの「案件のリンク」と同じ欄）
function CaseLinkCell({
  url,
  canEdit,
  onSave,
}: {
  url: string;
  canEdit: boolean;
  onSave: (url: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(url);
  const [busy, setBusy] = useState(false);

  const start = () => {
    setDraft(url);
    setEditing(true);
  };
  const save = async () => {
    const v = draft.trim();
    // 貼り付けたリンクだけを保存する（http か https で始まるもの）
    if (!/^https?:\/\//.test(v)) return;
    setBusy(true);
    try {
      if (v === url || (await onSave(v))) setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <td className="py-1.5 pr-2">
        <span className="inline-flex items-center gap-1">
          <input
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void save();
              if (e.key === "Escape") setEditing(false);
            }}
            placeholder="https://…（案件ページのリンクを貼り付け）"
            className="w-56 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
          />
          <button
            type="button"
            disabled={busy || !/^https?:\/\//.test(draft.trim())}
            onClick={() => void save()}
            className="inline-flex items-center gap-1 rounded-lg bg-brand px-2 py-1 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
          >
            {busy && <Loader2 size={11} className="animate-spin" />}
            保存
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing(false)}
            className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-muted"
          >
            取消
          </button>
        </span>
      </td>
    );
  }
  return (
    <td className="py-1.5 pr-2">
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {url ? (
          <>
            <button
              type="button"
              onClick={() => openCaseWindow(url)}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-brand hover:border-brand"
              title="freee販売のこの機関の案件ページを、横に並べやすい別ウィンドウで開く（どの機関の案件も同じウィンドウで切り替わります）"
            >
              <ExternalLink size={12} />
              案件
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={start}
                className="rounded-lg border border-border bg-surface px-1.5 py-0.5 text-[10px] font-bold text-muted hover:text-brand"
                title="案件のリンクを直す"
              >
                編集
              </button>
            )}
          </>
        ) : canEdit ? (
          <button
            type="button"
            onClick={start}
            className="whitespace-nowrap rounded-lg border border-seal/40 bg-seal/5 px-1.5 py-0.5 text-[10px] font-bold text-seal"
            title="この機関の案件ページのリンクを貼り付けて保存する（所属機関にも保存されます）"
          >
            ＋案件を登録
          </button>
        ) : (
          <span className="text-muted">—</span>
        )}
      </span>
    </td>
  );
}

function RecurringSalesNoCell({
  value,
  canEdit,
  onSave,
}: {
  value: string;
  canEdit: boolean;
  onSave: (value: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [busy, setBusy] = useState(false);

  const start = () => {
    setDraft(value);
    setEditing(true);
  };
  const save = async () => {
    const v = draft.trim();
    setBusy(true);
    try {
      if (v !== value) await onSave(v);
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1">
        <input
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void save();
            if (e.key === "Escape") setEditing(false);
          }}
          placeholder="SP-…"
          className="w-36 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="inline-flex items-center gap-1 rounded-lg bg-brand px-2 py-1 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
        >
          {busy && <Loader2 size={11} className="animate-spin" />}
          保存
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setEditing(false)}
          className="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-muted"
        >
          取消
        </button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <span className={value ? "" : "text-muted"}>{value || "—"}</span>
      {value && <CopyButton value={value} label="定期売上No.をコピー" size={12} />}
      {canEdit && (
        <button
          type="button"
          onClick={start}
          className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-bold ${
            value ? "border-border bg-surface text-muted hover:text-brand" : "border-seal/40 bg-seal/5 text-seal"
          }`}
          title={value ? "定期売上No.を直す" : "定期売上No.を記入して保存する"}
        >
          {value ? "編集" : "記入"}
        </button>
      )}
    </span>
  );
}

// 特定技能2号の行か（2号は特定技能総合保険に加入できないため、保険No.は発生しない）
function isSsw2Row(row: MonthlyBillingRow): boolean {
  return (row.worker.residence_status ?? "").normalize("NFKC").includes("特定技能2号");
}

// 在留資格の表示。「特定技能1号更新」のように申請の種類まで一緒に書かれていても
// 「特定技能1号」ときれいに出す（更新かどうかは文字ではなく、申請の「申請内容」で判定して
// 「更新」のバッジを別に付ける）
function visaLabelOf(status: string | null | undefined): string {
  return (status ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s*(更新|変更|認定)(許可)?$/, "");
}

// 名簿の在留資格の表示。更新許可（申請の申請内容で判定）なのに「更新」が無ければ付ける
function residenceWithRenewal(status: string | null | undefined, renewal: boolean): string {
  const raw = (status ?? "").trim();
  if (!renewal || /更新(許可)?$/.test(raw.normalize("NFKC"))) return raw;
  const base = visaLabelOf(raw);
  return base ? `${base}更新` : raw;
}

// 在留期間の文字（6月・1年・1年6月・3年）を月数にする。読めなければ null
function residencePeriodMonths(period: string): number | null {
  const t = (period ?? "").normalize("NFKC").replace(/\s/g, "");
  const m = /^(?:(\d+)年)?(?:(\d+)(?:月|か月|ヶ月|カ月))?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return null;
  const n = Number(m[1] ?? 0) * 12 + Number(m[2] ?? 0);
  return n > 0 ? n : null;
}

// 保険No.の下に出す、特定技能総合保険の保険料（いくらだったか）。
// 特定技能総合保険の画面の①の表と同じく、振込日（または保険始期希望日）から在留期限までの月数で数える
function SswBilledPremiumNote({ worker }: { worker: BillingWorker }) {
  const p = sswBilledPremium(worker);
  if (!p) return null;
  return (
    <span
      className="mt-0.5 block whitespace-nowrap text-[11px] font-bold text-brand"
      title="特定技能総合保険の画面と同じ計算（保険始期から在留期限まで）の保険料。加入タイプA・100％補償期間なし"
    >
      保険料 {p.yen != null ? `${p.yen.toLocaleString("ja-JP")}円` : "料金表に未登録"}（{p.months}ヶ月）
      <span className="block font-normal text-muted">始期 {p.startOn.replace(/-/g, "/")}</span>
    </span>
  );
}

// 許可の期間に応じた特定技能総合保険の保険料。申込は12ヶ月まで
function PermitPremiumNote({ permitOn, expiryOn }: { permitOn: string | null; expiryOn: string | null }) {
  // 許可の期間（在留期間。6月・1年 など）の月数で数える（12ヶ月まで）。
  // 更新の許可は前の在留期限の翌日から始まるので、許可日から在留期限までで数えると長くなる（6月の許可が7ヶ月になる）。
  // 期間が読めないときだけ、許可日から在留期限までで数える
  const period = effectiveResidencePeriod({ residence_permit_date: permitOn, residence_expiry_date: expiryOn });
  const fromPeriod = residencePeriodMonths(period);
  // 在留期間が2年以上の人は在留期限まで（それ以外は12ヶ月まで）
  const maxMonths = sswApplyMaxMonths(period);
  const months = fromPeriod ? Math.min(fromPeriod, maxMonths) : permitOn ? sswInsuranceMonths(permitOn, expiryOn, maxMonths) : null;
  const yen = sswPremium(months);
  if (!months || yen == null) return null;
  return (
    <span
      className="mt-0.5 block whitespace-nowrap text-[11px] font-bold text-brand"
      title="許可日から在留期限まで（12ヶ月を超えるときは12ヶ月。在留期間が2年以上の人は在留期限まで）の保険料。加入タイプA・100％補償期間なし"
    >
      保険料 {yen.toLocaleString("ja-JP")}円（{months}ヶ月）
      {/* 許可の期間が1年以上でも、申込は12ヶ月まで（1年分の料金） */}
      {months === 12 && <span className="block font-normal text-seal">＊料金は１年以上になる</span>}
    </span>
  );
}

// 名簿の「保険解約No.」: 解約売上No.があれば番号（コピーできる）、返戻金があるのに未入力なら赤字で知らせる
function InsuranceRefundNo({
  worker,
}: {
  worker: { name: string; ssw_insurance_refund_amount?: number | null; ssw_insurance_refund_sales_no?: string };
}) {
  const no = (worker.ssw_insurance_refund_sales_no ?? "").trim();
  const amount = worker.ssw_insurance_refund_amount ?? null;
  if (no) {
    return (
      <span className="inline-flex items-center gap-1 text-xs tabular-nums">
        {no}
        <CopyButton value={no} label={`${worker.name}の保険解約No.をコピー`} size={12} />
      </span>
    );
  }
  if (amount && amount > 0) {
    return (
      <Link
        href="/todos/ssw-insurance"
        className="text-[11px] font-bold text-seal underline-offset-2 hover:underline"
        title="返戻金はあるが、解約売上No.がまだです。特定技能総合保険の「解約済み・返戻金」で入れてください"
      >
        返戻金 {amount.toLocaleString("ja-JP")}円・未入力
      </Link>
    );
  }
  return <span className="text-muted">—</span>;
}

// 伝票番号として入っているか（「なし」「-」「—」などの書き込みは番号ではない）
function isRealSalesNo(no: string | null | undefined): boolean {
  const v = (no ?? "").normalize("NFKC").trim();
  return v !== "" && !/^(なし|無し|無|-+|ー+|—+|×|❌)$/.test(v);
}

// 許可売上No.・保険No.の下の「freee売上登録」ボタン。押した日を記録し、登録済みなら日付と取消を出す
function FreeeSalesRegButton({
  registeredOn,
  canEdit,
  title,
  onToggle,
}: {
  registeredOn: string | null;
  canEdit: boolean;
  title: string;
  onToggle: (next: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (next: boolean) => {
    setBusy(true);
    try {
      await onToggle(next);
    } catch {
      // エラーは画面の上に出る
    } finally {
      setBusy(false);
    }
  };
  if (registeredOn) {
    const [, m, d] = registeredOn.split("-");
    return (
      <span className="mt-1 flex w-fit items-center gap-1 rounded-full bg-status-approved-bg px-2 py-0.5 text-[10px] font-bold text-status-approved-fg">
        <Check size={11} />
        freee登録済み {Number(m)}/{Number(d)}
        {canEdit && (
          <button type="button" onClick={() => void run(false)} disabled={busy} className="ml-0.5 underline">
            取消
          </button>
        )}
      </span>
    );
  }
  if (!canEdit) return null;
  return (
    <button
      type="button"
      onClick={() => void run(true)}
      disabled={busy}
      title={title}
      className="mt-1 block rounded-lg border border-brand px-2 py-1 text-[10px] font-bold text-brand disabled:opacity-50"
    >
      freee売上登録
    </button>
  );
}

// 許可売上No.・保険No.の1マス。売上明細の行があればその場で直せる。
// 明細がまだ無い人（更新申請などで売上登録を通していない人）も、
// ここに番号を入れればその時点で明細を作るので、更新でも入力できる。
//
// 入力中の値はこのマスで持つ。以前は入力欄を作り直していたため、
// 売上明細の読み込みが終わったタイミングや他の行の保存で、
// 入力した番号が消えてしまうことがあった。
function SalesNoCell({
  entry,
  canEdit,
  active,
  placeholder,
  disabledText = null,
  disabledTitle,
  onSave,
  footer = null,
  monthNum,
  onToggleRegistered,
}: {
  entry: { entryId: string; freeeNo: string; itemName: string; freeeSalesRegisteredOn?: string | null } | null;
  canEdit: boolean;
  // 対象月に許可（新規・更新・変更）が下りた人だけ入力できる。
  // それ以外の人は保存済みの番号の表示のみ（無ければ —）
  active: boolean;
  placeholder: string;
  disabledText?: string | null; // そもそも番号が発生しないときの表示（❌ など）
  disabledTitle?: string;
  onSave: (value: string, entryId: string) => Promise<void>;
  footer?: ReactNode; // 番号の下に出す補足（保険の有効期限など）。番号が発生しない（❌）ときは出さない
  monthNum?: number; // 何月分の請求書か（ボタンの説明に使う）
  // 「freee売上登録」ボタン（番号が入っているときに出す）。next = true で登録、false で取消
  onToggleRegistered?: (entryId: string, next: boolean) => Promise<void>;
}) {
  const saved = entry?.freeeNo ?? "";
  const [value, setValue] = useState(saved);
  const [shownSaved, setShownSaved] = useState(saved);
  const [dirty, setDirty] = useState(false); // 入力中（まだ保存していない）
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 保存済みの番号が外から変わったら、入力中でないときだけ追従する
  if (saved !== shownSaved) {
    setShownSaved(saved);
    if (!dirty) setValue(saved);
  }

  const commit = async () => {
    const v = value.trim();
    if (v !== value) setValue(v);
    if (v === saved) {
      setDirty(false);
      setFailed(false);
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await onSave(v, entry?.entryId ?? "");
      setDirty(false);
    } catch {
      // 画面の上にもエラーが出る。入力した番号は消さずに「未保存」と出す
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  // 番号が入っていれば、その下に「freee売上登録」ボタン（登録済みなら日付と取消）を出す
  // 対象月に許可が下りた人（＝この月に番号を入れる人）だけに出す。前の月以前の許可の番号には出さない。
  // 「なし」「-」のような、番号ではない書き込みにも出さない
  const regBox =
    onToggleRegistered && active && entry && isRealSalesNo(entry.freeeNo) ? (
      <FreeeSalesRegButton
        registeredOn={entry.freeeSalesRegisteredOn ?? null}
        canEdit={canEdit}
        title={`freeeに${monthNum ? `${monthNum}月分の` : ""}${placeholder.replace(/No\.$/, "")}（${entry.freeeNo}）の売上を登録したら押して記録します`}
        onToggle={(next) => onToggleRegistered(entry.entryId, next)}
      />
    ) : null;

  if (disabledText) {
    return (
      <td className="py-1.5 pr-2 text-muted" title={disabledTitle}>
        {disabledText}
      </td>
    );
  }
  if (!active) {
    return (
      <td
        className="py-1.5 pr-2 tabular-nums text-muted"
        title="対象月に許可が下りた人だけ入力できます"
      >
        {entry?.freeeNo || "—"}
        {regBox}
        {footer}
      </td>
    );
  }
  if (!entry && !canEdit) {
    return (
      <td className="py-1.5 pr-2 text-muted" title="売上明細がまだありません（申請詳細の売上登録で作られます）">
        —{regBox}
        {footer}
      </td>
    );
  }
  if (!canEdit) {
    return (
      <td className="py-1.5 pr-2 tabular-nums">
        {entry?.freeeNo || "—"}
        {regBox}
        {footer}
      </td>
    );
  }
  return (
    <td className="py-1.5 pr-2">
      <input
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setDirty(true);
          setFailed(false);
        }}
        onBlur={() => void commit()}
        // Enterでも保存できるようにする（入れてからそのまま次の行へ進めるように）
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        disabled={busy}
        placeholder={placeholder}
        title={
          entry
            ? entry.itemName
            : "売上明細がまだありません。番号を入れるとこの名簿から明細を作ります"
        }
        className={`w-32 rounded-lg border px-1.5 py-1 text-xs ${
          failed
            ? "border-seal bg-seal/10"
            : value
              ? "border-border bg-background"
              : "border-seal/40 bg-seal/5"
        }`}
      />
      {busy && <span className="ml-1 text-[10px] text-muted">保存中…</span>}
      {failed && (
        <span className="ml-1 text-[10px] font-bold text-seal" title="もう一度お試しください">
          未保存
        </span>
      )}
      {!busy && !failed && dirty && (
        <span className="ml-1 text-[10px] text-muted">未確定</span>
      )}
      {regBox}
        {footer}
    </td>
  );
}

// 当月許可者リストの「特定技能総合保険」の欄。
// 所属機関が会社負担の人には「加入TODOを作る」ボタン、作ってあればTODO番号と経過。
// 外国人負担・負担区分が未設定・特定技能2号の人はその旨を出す。
// 加入TODOを作るのは在留資格が「特定技能1号」「特定技能1号更新」の人だけ
// （特定活動（特定技能1号移行準備）など、それ以外の在留資格は対象外と出す）
function PermittedInsuranceCell({
  info,
  burden,
  ssw2,
  target,
  residenceStatus,
  today,
  canEdit,
  busy,
  onMakeTodo,
}: {
  info: SswBillingInfo | undefined;
  burden: string; // '' / 会社負担 / 外国人負担
  ssw2: boolean;
  target: boolean; // 在留資格が特定技能1号（更新を含む）で、保険の対象か
  residenceStatus: string;
  today: string;
  canEdit: boolean;
  busy: boolean;
  onMakeTodo: () => void;
}) {
  if (ssw2) {
    return <span className="text-muted" title="特定技能2号は特定技能総合保険に加入できません">2号（対象外）</span>;
  }
  if (!target) {
    return (
      <span
        className="text-muted"
        title={`在留資格が「${residenceStatus || "未設定"}」のため、加入TODOは作りません（特定技能1号・特定技能1号更新の方だけ作ります）`}
      >
        対象外（{residenceStatus || "在留資格未設定"}）
      </span>
    );
  }
  if (!burden) {
    return (
      <Link
        href="/todos/ssw-insurance"
        className="text-status-notice-fg underline-offset-2 hover:underline"
        title="所属機関の負担区分（会社負担／外国人負担）が未設定です。特定技能総合保険の画面の「所属機関の負担区分の設定」で設定してください"
      >
        負担区分 未設定
      </Link>
    );
  }
  if (burden === "外国人負担") {
    return (
      <span className="text-muted" title="外国人負担のため、本人の意思確認（特定技能総合保険の画面）をしてから加入手続きをします">
        外国人負担
      </span>
    );
  }
  if (!info) return <span className="text-muted">…</span>;
  const todo = info.joinTodo;
  const expiry = sswInsuranceExpiryState(info.worker.ssw_insurance_expiry_date, today);
  const expiryNote =
    expiry.kind === "none" ? null : (
      <span className="text-[10px] text-muted">
        {expiry.kind === "expired" ? "期限切れ " : "〜"}
        {slashDate(expiry.expiry)}
      </span>
    );
  if (todo && !todo.done) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span className="rounded-full bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand">
          加入TODO {todo.status}
        </span>
        <Link href="/todos/ssw-insurance" className="text-[10px] font-bold text-brand hover:underline">
          {displayTodoNo(todo.todo_no)}
        </Link>
        {expiryNote}
      </span>
    );
  }
  if (isSswStillInsured(info.worker, today)) {
    return (
      <span
        className="inline-flex flex-wrap items-center gap-1"
        title="保険の期限がまだ残っているため、加入TODOは作りません（作ると二重加入になります）"
      >
        <span className="rounded-full bg-status-approved-bg px-1.5 py-0.5 text-[10px] font-bold text-status-approved-fg">加入中</span>
        {expiryNote}
      </span>
    );
  }
  // 会社負担で、加入手続きのTODOをまだ作っていない（または前のTODOが完了している）
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal">会社負担</span>
      {todo?.done && (
        <Link href="/todos/ssw-insurance" className="text-[10px] text-muted hover:underline" title="前の加入手続きのTODOは完了しています">
          {displayTodoNo(todo.todo_no)} 完了
        </Link>
      )}
      {expiryNote}
      {canEdit ? (
        <button
          type="button"
          disabled={busy}
          onClick={onMakeTodo}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-brand hover:border-brand disabled:opacity-50"
          title="「特定技能総合保険の加入手続き」のTODOを作ります（未完了の同じTODOがあれば増やしません）。特定技能総合保険の画面の加入手続きに出ます"
        >
          {busy && <Loader2 size={11} className="animate-spin" />}
          加入TODOを作る
        </button>
      ) : (
        <span className="text-[10px] text-muted">加入TODO未作成</span>
      )}
    </span>
  );
}

// 当月退職者リストの「特定技能総合保険」の欄。
// 加入者には「解約TODOを作る」ボタン、作ってあればTODO番号と経過、未加入なら「未加入」
function LeaverInsuranceCell({
  workerId,
  state,
  canEdit,
  busy,
  onMakeTodo,
}: {
  workerId: string;
  state: SswLeaverCancelState | undefined;
  canEdit: boolean;
  busy: boolean;
  onMakeTodo: () => void;
}) {
  if (!state) return <span className="text-muted">…</span>;
  if (state.kind === "notInsured") {
    return <span className="text-muted" title="被保険者証明書の番号と有効期限が登録されていません">未加入</span>;
  }
  if (state.kind === "incomplete") {
    return (
      <Link
        href={`/workers/${workerId}`}
        className="text-status-notice-fg underline-offset-2 hover:underline"
        title="被保険者証明書の番号か有効期限のどちらかが未登録です。外国人詳細で補ってから解約TODOを作ってください"
      >
        加入の記録が不完全
      </Link>
    );
  }
  if (state.kind === "tooLate") {
    return (
      <span className="text-muted" title={`有効期限（${slashDate(state.expiry)}）から4か月以上たっているため解約できません`}>
        加入者・解約期限切れ
      </span>
    );
  }
  if (state.kind === "todo") {
    const { todo } = state;
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
            todo.done ? "bg-background text-muted" : "bg-brand/10 text-brand"
          }`}
        >
          {todo.done ? "解約済み" : `解約TODO ${todo.status}`}
        </span>
        <Link href="/todos/ssw-insurance" className="text-[10px] font-bold text-brand hover:underline">
          {displayTodoNo(todo.todo_no)}
        </Link>
      </span>
    );
  }
  // cancelable: 加入者で、解約手続きのTODOをまだ作っていない
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal" title={`被保険者証明書の有効期限 ${slashDate(state.expiry)}`}>
        加入者
      </span>
      {canEdit ? (
        <button
          type="button"
          disabled={busy}
          onClick={onMakeTodo}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-brand hover:border-brand disabled:opacity-50"
          title="「特定技能総合保険の解約手続き」のTODOを作ります（すでにあれば増やしません）"
        >
          {busy && <Loader2 size={11} className="animate-spin" />}
          解約TODOを作る
        </button>
      ) : (
        <span className="text-[10px] text-muted">解約TODO未作成</span>
      )}
    </span>
  );
}

// 保険No.の下に出す、特定技能総合保険の有効期限。
// 期限切れは赤のアラート、1か月以内は注意色、加入中は薄い文字、未登録は「期限 —」
function InsuranceExpiryNote({ expiry, today }: { expiry: string | null | undefined; today: string }) {
  const state = sswInsuranceExpiryState(expiry, today);
  if (state.kind === "none") {
    return (
      <p className="mt-0.5 text-[10px] text-muted" title="特定技能総合保険の有効期限が登録されていません（未加入）">
        期限 —
      </p>
    );
  }
  if (state.kind === "expired") {
    return (
      <p className="mt-0.5">
        <span
          className="inline-flex items-center gap-0.5 rounded-full bg-seal/10 px-1.5 py-0.5 text-[10px] font-bold text-seal"
          title={`特定技能総合保険の有効期限（${slashDate(state.expiry)}）が切れています。更新の手続きを確認してください`}
        >
          <TriangleAlert size={11} />
          期限切れ {slashDate(state.expiry)}
        </span>
      </p>
    );
  }
  if (state.kind === "soon") {
    return (
      <p className="mt-0.5">
        <span
          className="rounded-full bg-status-notice-bg px-1.5 py-0.5 text-[10px] font-bold text-status-notice-fg"
          title="特定技能総合保険の有効期限が1か月以内です"
        >
          期限 {slashDate(state.expiry)}（あと{state.days}日）
        </span>
      </p>
    );
  }
  return (
    <p className="mt-0.5 text-[10px] tabular-nums text-muted" title="特定技能総合保険の有効期限（加入中）">
      期限 {slashDate(state.expiry)}
    </p>
  );
}

// 紹介手数料No.の1マス。番号は紹介手数料台帳（referral_fees）の行そのもので、
// 台帳に行が無い人は番号を入れた時点で作る。入金があったらここで記録できる
function ReferralNoCell({
  fee,
  canEdit,
  active,
  busy,
  applicationState,
  renewal = false,
  assenNoneReason,
  today,
  onSave,
  onRecordPaid,
}: {
  fee: WorkerReferralFee | null;
  canEdit: boolean;
  // 対象月に許可が下りた人だけ入力できる（紹介手数料は請求しない場合もあるので空欄のままでもよい）
  active: boolean;
  busy: boolean;
  // あっせん（応募）の記録の有無。無ければ「まずはあっせんの記録から」の案内を出す
  applicationState: "has" | "none" | "unknown";
  // 在留資格が「〇〇更新」（更新許可）の月。更新はあっせんではないので紹介手数料は無い
  renewal?: boolean;
  // 申請準備の「あっせんについて」で「無し」と登録した理由。
  // あるときは求職一覧への案内の代わりにこの理由を出す（あっせんを記録する流れの人ではないため）
  assenNoneReason?: string;
  today: string; // 入金日の初期値
  onSave: (value: string) => void;
  // 入金日を記録する（null で取り消し）。手数料管理簿の入金年月日にそのまま入る
  onRecordPaid: (paidOn: string | null) => void;
}) {
  // 「入金を記録」を押したら日付を選んで記録する（既定は今日）
  const [recording, setRecording] = useState(false);
  const [paidDate, setPaidDate] = useState(today);

  // 更新許可の月は紹介手数料の対象外（台帳に記録が残っている人だけそのまま出す）
  if (renewal && !fee) {
    return (
      <td
        className="py-1.5 pr-2 text-muted"
        title="在留資格の更新のため、紹介手数料はありません"
      >
        —<span className="block text-[10px]">更新のため不要</span>
      </td>
    );
  }
  // あっせんの記録がある人は、許可月でなくてもあっせんの売上No.を入れられる
  if (!active && !fee && applicationState !== "has") {
    return (
      <td
        className="py-1.5 pr-2 text-muted"
        title="対象月に許可が下りた人と、あっせんの記録がある人が入力できます"
      >
        —
      </td>
    );
  }
  if (!canEdit) {
    return (
      <td className="py-1.5 pr-2 tabular-nums">
        {fee?.salesNo || "—"}
        {fee?.paidOn && (
          <span className="ml-1 text-[10px] font-bold text-status-approved-fg">
            入金 {mdText(fee.paidOn)}
          </span>
        )}
      </td>
    );
  }
  const current = fee?.salesNo ?? "";
  return (
    <td className="py-1.5 pr-2 align-top">
      <div className="flex w-32 flex-col items-start gap-1">
        {/* あっせん（応募）の記録の有無。紹介手数料を請求できるのはあっせんした人だけ */}
        {applicationState !== "unknown" && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
              applicationState === "has"
                ? "bg-status-approved-bg text-status-approved-fg"
                : "bg-seal/10 text-seal"
            }`}
          >
            {applicationState === "has" ? "あっせん有り" : "あっせん無し"}
          </span>
        )}
        {/* 番号の入力は、あっせんの記録がある人（または既に台帳に記録がある人）だけ出す */}
        {(applicationState !== "none" || fee) && (
          <input
            key={`${fee?.feeId ?? "new"}-${current}`}
            defaultValue={current}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v !== current) onSave(v);
            }}
            placeholder="紹介手数料No."
            title={
              fee
                ? "紹介手数料台帳の記録につながっています"
                : "番号を入れると紹介手数料台帳に記録を作ります"
            }
            className="w-32 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
          />
        )}
        {/* 台帳に記録がまだ無い人への案内。あっせんの記録（求職一覧）→台帳に追加、の順が正しい流れ。
            申請準備で「あっせん無し」と理由を登録している人は、求職一覧への案内の代わりに理由を出す */}
        {!fee &&
          (applicationState === "none" ? (
            assenNoneReason ? (
              <span
                className="text-[10px] leading-tight text-muted"
                title="申請準備の「あっせんについて」で登録した理由です"
              >
                {assenNoneReason}
              </span>
            ) : (
              <Link
                href="/jobs"
                className="text-[10px] font-bold leading-tight text-seal underline underline-offset-2"
                title="番号の前に、求職一覧であっせん（応募・採用）の記録をしてください"
              >
                あっせんの記録がありません。
                <br />
                まずは求職一覧で記録から →
              </Link>
            )
          ) : applicationState === "has" ? (
            <Link
              href="/jobs"
              className="text-[10px] leading-tight text-muted underline underline-offset-2"
              title="求職一覧の「紹介手数料台帳に追加」から登録すると、あっせんの記録と紐づきます"
            >
              求職一覧の「台帳に追加」からも登録できます
            </Link>
          ) : null)}
        {/* 請求年月日（番号を入れたときに対象月の請求日が自動で入る。手数料管理簿の請求年月日と同じ） */}
        {fee?.billedOn && (
          <span className="text-[10px] text-muted" title={`紹介手数料台帳の請求年月日: ${fee.billedOn}`}>
            請求 {mdText(fee.billedOn)}
          </span>
        )}
        {/* 入金があったら入金日を選んで記録する（手数料管理簿の入金年月日にそのまま入る） */}
        {fee &&
          (fee.paidOn ? (

            <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-status-approved-bg px-2 py-0.5 text-[10px] font-bold text-status-approved-fg">
              <Check size={11} />
              入金 {mdText(fee.paidOn)}
              <button
                type="button"
                onClick={() => onRecordPaid(null)}
                disabled={busy}
                title="入金の記録を取り消します（手数料管理簿の入金年月日も消えます）"
                className="ml-0.5 underline"
              >
                取消
              </button>
            </span>
          ) : recording ? (
            <div className="flex w-32 flex-col gap-1">
              <input
                type="date"
                value={paidDate}
                onChange={(e) => setPaidDate(e.target.value)}
                className="w-32 rounded-lg border border-border bg-background px-1.5 py-1 text-xs"
              />
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onRecordPaid(paidDate);
                    setRecording(false);
                  }}
                  disabled={busy || !paidDate}
                  title="この入金日を手数料管理簿の入金年月日に記録します"
                  className="rounded-lg bg-brand px-2 py-1 text-[10px] font-bold text-brand-foreground disabled:opacity-50"
                >
                  記録
                </button>
                <button
                  type="button"
                  onClick={() => setRecording(false)}
                  disabled={busy}
                  className="rounded-lg border border-border px-2 py-1 text-[10px] font-bold text-muted"
                >
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setPaidDate(today);
                setRecording(true);
              }}
              disabled={busy}
              title="紹介手数料の入金があったら押して、入金日を記録します（手数料管理簿と連動）"
              className="rounded-lg border border-brand px-2 py-1 text-[10px] font-bold text-brand disabled:opacity-50"
            >
              入金を記録
            </button>
          ))}
      </div>
    </td>
  );
}

// 対象の年月にその所属機関で雇用開始した人の印刷リンク（一覧表・A4個人票）。
// 件数は名簿に載っている人から数えるが、印刷画面は所属機関の全員から雇用開始日で絞り込む
// （まだ許可が下りていない人など、名簿に載っていない人も雇用開始日が合えば出る）
function EmploymentStartPrintLinks({
  organizationId,
  month,
  count,
}: {
  organizationId: string;
  month: string;
  count: number;
}) {
  return (
    <PeriodPrintLinks
      label={`${monthLabel(month)}に雇用開始した人`}
      count={count}
      listHref={employmentStartPrintUrl(organizationId, month, "list")}
      sheetsHref={employmentStartPrintUrl(organizationId, month, "sheets")}
    />
  );
}

// 「○月に雇用開始した人」「○月に退職した人」の印刷リンクの行（一覧表・A4個人票）
function PeriodPrintLinks({
  label,
  count,
  listHref,
  sheetsHref,
}: {
  label: string;
  count: number;
  listHref: string;
  sheetsHref: string;
}) {
  const LINK =
    "inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-brand";
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-background px-3 py-2">
      <span className="text-xs font-bold text-muted">
        {label}{count > 0 ? `（名簿に${count}名）` : ""}:
      </span>
      <Link
        href={listHref}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK}
      >
        <Printer size={14} />
        名簿を印刷（一覧表）
      </Link>
      <Link
        href={sheetsHref}
        target="_blank"
        rel="noopener noreferrer"
        className={LINK}
      >
        <Printer size={14} />
        A4印刷（個人票・1人1ページ）
      </Link>
    </div>
  );
}

// 当月許可者リストの「収入印紙代・負担」の1マス。金額はここで入れて保存できる（申請の「許可後の印紙代」と同じ欄）
function StampFeeCell({
  app,
  workerId,
  mailFee,
  columnReady,
  payer,
  billed,
  canEdit,
  onSave,
}: {
  app: PermitStampApp | null;
  workerId: string;
  mailFee: number | null; // 入管メール通知に書かれた手数料（無ければ null）
  columnReady: boolean; // 印紙代の列（0213）が読めたか
  payer: string; // 本人負担 / 会社負担 / 会社立替（未設定は ''）
  billed: boolean; // 会社への請求に入れるか
  canEdit: boolean;
  onSave: (amount: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  if (!columnReady) return <td className="py-1.5 pr-2 align-top text-[11px] text-seal">印紙代の列が未作成（0213）</td>;
  if (!app) return <td className="py-1.5 pr-2 align-top text-[11px] text-muted">許可の申請の記録なし</td>;
  const value = draft ?? (app.amount != null ? String(app.amount) : "");
  const commit = () => {
    if (draft === null) return;
    const digits = draft.normalize("NFKC").replace(/[^\d]/g, "");
    const next = digits ? Number(digits) : null;
    setDraft(null);
    if (next !== app.amount) onSave(next);
  };
  const payerClass =
    payer === "本人負担"
      ? "bg-status-notice-bg text-status-notice-fg"
      : payer
        ? "bg-brand/10 text-brand"
        : "bg-seal/10 text-seal";
  return (
    <td className="min-w-[150px] py-1.5 pr-2 align-top">
      <label className="flex items-center gap-1">
        <input
          value={value}
          inputMode="numeric"
          disabled={!canEdit}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          placeholder="例: 6000"
          className={`w-20 rounded-lg border px-1.5 py-1 text-right text-xs tabular-nums ${app.amount == null ? "border-seal/50" : "border-border"} bg-background`}
        />
        <span className="text-[11px] text-muted">円</span>
      </label>
      {mailFee != null && (
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted">
          <Link href="/notifications" className="hover:underline" title="入管メール通知を開く">
            入管メール: <span className="font-bold tabular-nums text-foreground">{mailFee.toLocaleString("ja-JP")}円</span>
          </Link>
          {canEdit && app.amount !== mailFee && (
            <button
              type="button"
              onClick={() => onSave(mailFee)}
              className="rounded border border-brand/40 px-1 font-bold text-brand hover:bg-brand/10"
            >
              この金額を入れる
            </button>
          )}
        </p>
      )}
      <p className="mt-0.5 flex flex-wrap items-center gap-1">
        {/* 負担は申請準備の詳細で選ぶ。押すと申請準備を開く */}
        <Link
          href={`/workers/${workerId}/application-prep`}
          title="申請準備を開く（収入印紙代の負担はここで選びます）"
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold hover:underline ${payerClass}`}
        >
          {payer ? stampFeePayerLabel(payer as Parameters<typeof stampFeePayerLabel>[0]) : "負担が未設定"}
        </Link>
        {app.amount != null && app.amount > 0 && (
          <span className="text-[10px] text-muted">{billed ? "会社へ請求" : "請求しない"}</span>
        )}
      </p>
    </td>
  );
}

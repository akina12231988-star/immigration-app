"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { CheckSquare, ChevronLeft, ChevronRight, FileSearch, FileSpreadsheet, Printer, Upload, UserPlus, X } from "lucide-react";
import { SelectableCard } from "@/components/ui/SelectableCard";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
import { SummaryCards } from "@/components/workers/SummaryCards";
import { ResumeToolShare } from "@/components/workers/ResumeToolShare";
import {
  INITIAL_FILTER,
  WorkerFilters,
  type WorkerFilterState,
} from "@/components/workers/WorkerFilters";
import { SswGauge } from "@/components/workers/SswGauge";
import {
  InReviewBadge,
  SswStatusBadge,
  SupportBadge,
  WorkerStatusBadge,
  isCanceledWorker,
} from "@/components/workers/badges";
import { calcSsw, todayStr, type SswCalcResult } from "@/lib/ssw/calc";
import { toCalcHistory } from "@/lib/supabase/queries/histories";
import { matchHistoryOrgs } from "@/lib/work-history-search";
import { isResidenceRenewalTarget } from "@/lib/worker-alerts";
import { followupLabels, hasFollowup } from "@/lib/worker-followups";
import { isWorkerInReview } from "@/lib/renewal-filter";
import { shownSituation } from "@/lib/worker-situation";
import { isSupportedSsw1 } from "@/lib/support-system";
import { WorkerRenewalCard } from "@/components/workers/WorkerRenewalCard";
import { WorkerExportDialog } from "@/components/workers/WorkerExportDialog";
import type { Organization, WorkerWithHistories } from "@/types/db";

interface Row {
  worker: WorkerWithHistories;
  calc: SswCalcResult;
}

// 一覧の表示件数（1ページあたり）。描画を絞ってデータが重くならないようにする
const PAGE_SIZES = [10, 50, 100] as const;

// ページ番号の並び（先頭・末尾・現在ページの前後を表示し、間は「…」で省略）
function pageNumbers(current: number, total: number): (number | "...")[] {
  const wanted = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...wanted].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: (number | "...")[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (prev && p - prev > 1) out.push("...");
    out.push(p);
    prev = p;
  }
  return out;
}

export function WorkersExplorer({
  workers,
  organizations,
  underReviewWorkerIds = [],
  inReviewWorkerIds = [],
  latestApplications = {},
  canEdit,
}: {
  workers: WorkerWithHistories[];
  organizations: Organization[];
  underReviewWorkerIds?: string[];
  inReviewWorkerIds?: string[]; // 入管で審査中の申請がある人（一覧に青い「審査中」を出す）
  // 外国人ごとのいちばん新しい申請（只今の状況の自動表示＝詳細の見出しと同じ判定に使う）
  latestApplications?: Record<string, { status: string; applicationContent?: string | null; applicationDate?: string | null }>;
  canEdit: boolean;
}) {
  const [filter, setFilter] = useState<WorkerFilterState>(INITIAL_FILTER);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [page, setPage] = useState(1);
  // Excel 出力: 「選んで出力」モードでカードにチェックを付け、選んだ人だけを書き出す
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exportOpen, setExportOpen] = useState(false);
  const toggleSelected = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectMany = (ids: string[]) => setSelectedIds((prev) => new Set([...prev, ...ids]));
  const stopSelecting = () => {
    setSelecting(false);
    setSelectedIds(new Set());
  };

  // 絞り込みが変わったら1ページ目に戻す
  const applyFilter: React.Dispatch<React.SetStateAction<WorkerFilterState>> = (next) => {
    setFilter(next);
    setPage(1);
  };

  // 在留更新対象と同じ条件にするため、現在申請審査中の外国人IDを持っておく
  const underReview = useMemo(() => new Set(underReviewWorkerIds), [underReviewWorkerIds]);
  const inReview = useMemo(() => new Set(inReviewWorkerIds), [inReviewWorkerIds]);
  // 「在留期限4ヶ月以内」= 退職者・審査中を除外（在留更新対象ページと一致）
  const isExpiry3m = (w: WorkerWithHistories) =>
    isResidenceRenewalTarget(w, todayStr()) && !underReview.has(w.id);

  const orgNames = useMemo(
    () => new Map(organizations.map((o) => [o.id, o.name])),
    [organizations],
  );

  // 国籍フィルターの選択肢（登録されている国籍を重複なしで五十音順に）
  const nationalities = useMemo(
    () =>
      [...new Set(workers.map((w) => w.nationality.trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "ja"),
      ),
    [workers],
  );

  // 同姓同名対策: 氏名が重複する場合のみ表示に（所属機関名）を付す
  const dupNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const w of workers) counts.set(w.name, (counts.get(w.name) ?? 0) + 1);
    return counts;
  }, [workers]);
  const displayName = (w: WorkerWithHistories) => {
    if ((dupNames.get(w.name) ?? 0) <= 1) return w.name;
    const org = w.current_organization_id ? orgNames.get(w.current_organization_id) : undefined;
    return `${w.name}（${org ?? "所属未設定"}）`;
  };

  // "今日" 依存の通算計算は表示のたびに行う（結果は保存しない）
  const rows = useMemo<Row[]>(() => {
    const today = todayStr();
    return workers.map((worker) => ({
      worker,
      calc: calcSsw(worker.work_histories.map(toCalcHistory), today),
    }));
  }, [workers]);

  // 出力用: 外国人ID → 通算の計算結果
  const calcById = useMemo(() => new Map(rows.map((r) => [r.worker.id, r.calc])), [rows]);
  const selectedWorkers = useMemo(
    () => rows.filter((r) => selectedIds.has(r.worker.id)).map((r) => r.worker),
    [rows, selectedIds],
  );

  const summary = useMemo(() => {
    const isWithin1Year = (r: Row) =>
      r.calc.counted.length > 0 && r.calc.remainDays > 0 && r.calc.remainDays <= 365;
    return {
      total: rows.length,
      active: rows.filter((r) => r.calc.status === "1号在留中").length,
      // 支援中（支援対象・在籍中・在留資格が特定技能1号。特定活動は含めない）
      supported: rows.filter((r) => isSupportedSsw1(r.worker)).length,
      withinOneYear: rows.filter(isWithin1Year).length,
      reachedCap: rows.filter((r) => r.calc.status === "5年到達").length,
      expiry3m: rows.filter((r) => isExpiry3m(r.worker)).length,
      // 退職・キャンセルの人は数えない（手続きはもう発生しない）
      followups: rows.filter(
        (r) => r.worker.status !== "退職" && !isCanceledWorker(r.worker) && hasFollowup(r.worker),
      ).length,
      retired: rows.filter((r) => r.worker.status === "退職").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, underReview]);

  // 検索文字は useDeferredValue で受ける。一覧（数百件の絞り込みと描画）の更新を
  // 入力より後回しにして、スマホでも文字入力・日本語変換が引っかからないようにする
  const deferredKeyword = useDeferredValue(filter.keyword);
  const deferredHistoryOrg = useDeferredValue(filter.historyOrg ?? "");
  const filtered = useMemo(() => {
    const kw = deferredKeyword.trim().toLowerCase();
    const result = rows.filter(({ worker, calc }) => {
      // サマリーカードのクイック絞り込み
      switch (filter.quick) {
        case "active":
          if (calc.status !== "1号在留中") return false;
          break;
        case "supported":
          if (!isSupportedSsw1(worker)) return false;
          break;
        case "within1year":
          if (!(calc.counted.length > 0 && calc.remainDays > 0 && calc.remainDays <= 365))
            return false;
          break;
        case "reached":
          if (calc.status !== "5年到達") return false;
          break;
        case "expiry3m":
          if (!isExpiry3m(worker)) return false;
          break;
        case "followups":
          if (worker.status === "退職" || isCanceledWorker(worker) || !hasFollowup(worker)) return false;
          break;
        case "retired":
          if (worker.status !== "退職") return false;
          break;
        default:
          break;
      }
      // 対象期間（在留期限 または 在留許可日で絞り込む）
      if (filter.expiryFrom || filter.expiryTo) {
        const target =
          filter.periodField === "permit"
            ? worker.residence_permit_date
            : worker.residence_expiry_date;
        if (!target) return false;
        if (filter.expiryFrom && target < filter.expiryFrom) return false;
        if (filter.expiryTo && target > filter.expiryTo) return false;
      }
      if (filter.status !== "all" && worker.status !== filter.status) return false;
      if (filter.support !== "all" && worker.support !== filter.support) return false;
      if (filter.nationality !== "all" && worker.nationality !== filter.nationality) return false;
      if (filter.orgId === "none") {
        if (worker.current_organization_id) return false;
      } else if (filter.orgId !== "all") {
        if (worker.current_organization_id !== filter.orgId) return false;
      }
      // 職歴の会社名（勤務先）で探す
      if (deferredHistoryOrg.trim() && matchHistoryOrgs(worker.work_histories, deferredHistoryOrg).length === 0) return false;
      if (!kw) return true;
      // 住所は「八代市」「郡築」のように一部でも探せるよう、全角の数字・英字は半角にそろえて比べる
      return [
        worker.name,
        worker.kana,
        worker.nationality,
        worker.residence_card_no,
        worker.field,
        worker.jobseeker_no ?? "", // 求職受付番号（R8KS-2 など）でも探せる
        worker.address, // 日本の住所（市町村名・町名・アパート名など）
        worker.residence_note, // 居住先（社宅・自分のアパート など）
      ]
        .join("\n")
        .normalize("NFKC")
        .toLowerCase()
        .includes(kw.normalize("NFKC"));
    });

    const collator = new Intl.Collator("ja");
    switch (filter.sort) {
      case "name":
        result.sort((a, b) =>
          collator.compare(a.worker.kana || a.worker.name, b.worker.kana || b.worker.name),
        );
        break;
      case "remain":
        // 1号期間未登録（対象なし）は末尾へ
        result.sort((a, b) => {
          const ra = a.calc.counted.length ? a.calc.remainDays : Infinity;
          const rb = b.calc.counted.length ? b.calc.remainDays : Infinity;
          return ra - rb;
        });
        break;
      case "expiry":
        result.sort((a, b) => {
          const ea = a.worker.residence_expiry_date ?? "9999-12-31";
          const eb = b.worker.residence_expiry_date ?? "9999-12-31";
          return ea < eb ? -1 : ea > eb ? 1 : 0;
        });
        break;
      default:
        break; // 登録順（created_at 昇順で取得済み）
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, deferredKeyword, deferredHistoryOrg, underReview]);

  // ページ分割: 表示中のページ分だけ描画してデータが重くならないようにする
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * pageSize;
  const paged = useMemo(
    () => filtered.slice(pageStart, pageStart + pageSize),
    [filtered, pageStart, pageSize],
  );

  const goPage = (p: number) => {
    setPage(Math.min(Math.max(p, 1), totalPages));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-4">
      <SummaryCards
        summary={summary}
        active={filter.quick}
        onSelect={(quick) =>
          applyFilter((f) => ({ ...f, quick: f.quick === quick ? "all" : quick }))
        }
      />

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <LinkButton href="/workers/new" fullWidth icon={<UserPlus size={20} />}>
            外国人を登録
          </LinkButton>
          <LinkButton href="/workers/import" variant="secondary" icon={<Upload size={18} />}>
            取込
          </LinkButton>
          {/* 在籍名簿のエクセルから配属先・居住について・社員コード を反映する */}
          <LinkButton href="/workers/roster-sync" variant="secondary" icon={<Upload size={18} />}>
            名簿から配属先・居住・社員コード
          </LinkButton>
          {/* 履歴書ツールで本人が作った履歴書PDFから登録する */}
          <LinkButton href="/workers/resume-import" variant="secondary" icon={<FileSearch size={18} />}>
            履歴書PDF
          </LinkButton>
          <LinkButton href="/workers/print" variant="secondary" icon={<Printer size={18} />}>
            印刷
          </LinkButton>
          {/* 履歴書ツール（/resume）のリンクと案内文を本人に送る */}
          <ResumeToolShare />
        </div>
      )}

      <WorkerFilters
        filter={filter}
        organizations={organizations}
        nationalities={nationalities}
        onChange={applyFilter}
      />

      {/* Excel 出力: 選んだ外国人 × 選んだ項目 */}
      {selecting ? (
        <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-xl border-2 border-brand bg-surface px-3 py-2 text-xs shadow-md">
          <span className="font-bold">
            <CheckSquare size={14} className="mr-1 inline" />
            {selectedIds.size}名を選択中
          </span>
          <button
            type="button"
            onClick={() => selectMany(paged.map((r) => r.worker.id))}
            className="rounded-full border border-border px-2.5 py-1 font-bold text-brand"
          >
            表示中の{paged.length}名を選ぶ
          </button>
          <button
            type="button"
            onClick={() => selectMany(filtered.map((r) => r.worker.id))}
            className="rounded-full border border-border px-2.5 py-1 font-bold text-brand"
          >
            絞り込み結果の{filtered.length}名を選ぶ
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            disabled={selectedIds.size === 0}
            className="rounded-full border border-border px-2.5 py-1 font-bold text-muted disabled:opacity-40"
          >
            選択を解除
          </button>
          <span className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              disabled={selectedIds.size === 0}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-brand px-3 font-bold text-brand-foreground disabled:opacity-40"
            >
              <FileSpreadsheet size={15} />
              Excel 出力（{selectedIds.size}名）
            </button>
            <button
              type="button"
              onClick={stopSelecting}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-border px-3 font-bold text-muted"
            >
              <X size={14} />
              やめる
            </button>
          </span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setSelecting(true)}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-sm font-bold text-brand"
        >
          <FileSpreadsheet size={16} />
          選んで Excel 出力
        </button>
      )}
      {exportOpen && (
        <WorkerExportDialog
          workers={selectedWorkers}
          ctx={{
            orgName: (id) => (id ? (orgNames.get(id) ?? "") : ""),
            calc: (w) => calcById.get(w.id) ?? null,
          }}
          onClose={() => setExportOpen(false)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-muted">
          {filtered.length}名
          {filtered.length > pageSize && (
            <span className="ml-1 font-medium">
              （{pageStart + 1}〜{pageStart + paged.length}名を表示）
            </span>
          )}
        </p>
        <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
          表示件数
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="min-h-[36px] rounded-lg border border-border bg-background px-2 text-sm font-normal focus:border-brand focus:outline-none"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}件
              </option>
            ))}
          </select>
        </label>
      </div>

      {filter.quick === "followups" && (
        <p className="-mt-2 text-[11px] leading-relaxed text-muted">
          あとでやる手続き（転居手続きの依頼／退職書類が出てからの国保・国民年金の加入）が残っている人だけを出しています。
          各カードに残っている手続きが出ます。終わったら外国人詳細の「あとでやる手続き（忘れ防止）」で印を付けてください。
        </p>
      )}
      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">
          {workers.length === 0
            ? "まだ登録がありません。「外国人を登録」から追加してください。"
            : "条件に合う外国人が見つかりません"}
        </p>
      ) : filter.quick === "expiry3m" ? (
        /* 「在留期限4ヶ月以内」は在留更新対象ページと同じカード表示にする */
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {paged.map(({ worker }) => (
            <SelectableCard
              key={worker.id}
              selecting={selecting}
              selected={selectedIds.has(worker.id)}
              name={displayName(worker)}
              onToggle={() => toggleSelected(worker.id)}
            >
              <WorkerRenewalCard
                worker={worker}
                orgName={
                  worker.current_organization_id
                    ? (orgNames.get(worker.current_organization_id) ?? null)
                    : null
                }
                today={todayStr()}
                canEdit={canEdit}
              />
            </SelectableCard>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {paged.map(({ worker, calc }) => (
            <SelectableCard
              key={worker.id}
              selecting={selecting}
              selected={selectedIds.has(worker.id)}
              name={displayName(worker)}
              onToggle={() => toggleSelected(worker.id)}
            >
            <Link href={`/workers/${worker.id}`}>
              <Card className="p-4">
                <div className="mb-1 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-bold">{displayName(worker)}</p>
                    <p className="truncate text-xs text-muted">
                      {[worker.kana, worker.nationality, worker.field]
                        .filter(Boolean)
                        .join(" ・ ") || "詳細未登録"}
                    </p>
                    {/* 職歴の会社名で探しているときは、合った勤務先を出す */}
                    {deferredHistoryOrg.trim() && (
                      <p className="truncate text-[11px] font-bold text-brand">
                        職歴: {matchHistoryOrgs(worker.work_histories, deferredHistoryOrg).join("・")}
                      </p>
                    )}
                  </div>
                  <ChevronRight size={18} className="mt-1 shrink-0 text-muted" />
                </div>
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                  {/* 入管で審査中（入管申請の記録・在留更新の対応状況が審査中・只今の状況に「審査中」）なら
                      青いバッジを足す。外国人詳細の見出しと同じ判定（isWorkerInReview）にそろえている。
                      審査中ならもう申請は済んでいるので「申請準備中」の状態バッジは出さない */}
                  {isCanceledWorker(worker) ? (
                    // キャンセルになった人はキャンセルの印だけ（詳細画面と同じ）
                    <WorkerStatusBadge status={worker.status} />
                  ) : (
                    <>
                      {(() => {
                        const reviewing = isWorkerInReview(
                          worker,
                          shownSituation(worker, latestApplications[worker.id] ?? null),
                          inReview.has(worker.id),
                          latestApplications[worker.id] ?? null,
                        );
                        return (
                          <>
                            {reviewing && worker.status === "申請準備中" ? null : <WorkerStatusBadge status={worker.status} />}
                            {reviewing && <InReviewBadge />}
                          </>
                        );
                      })()}
                      <SswStatusBadge status={calc.status} residenceStatus={worker.residence_status} />
                      <SupportBadge support={worker.support} />
                    </>
                  )}
                </div>
                <SswGauge calc={calc} compact />
                {/* 誰の何が残っているかが一覧で分かるようにする */}
                {followupLabels(worker).map((label) => (
                  <p
                    key={label}
                    className="mt-2 rounded-lg border border-seal/40 bg-seal/10 px-2 py-1 text-[11px] font-bold leading-relaxed text-seal"
                  >
                    {label}
                  </p>
                ))}
                <div className="mt-2 flex items-center justify-between text-xs text-muted">
                  <span className="truncate">
                    {worker.current_organization_id
                      ? (orgNames.get(worker.current_organization_id) ?? "所属不明")
                      : "未所属"}
                  </span>
                  {worker.residence_expiry_date && (
                    <span className="shrink-0 tabular-nums">
                      在留期限 {worker.residence_expiry_date}
                    </span>
                  )}
                </div>
              </Card>
            </Link>
            </SelectableCard>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav aria-label="ページ切り替え" className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={() => goPage(currentPage - 1)}
            disabled={currentPage === 1}
            className="flex min-h-[40px] items-center gap-0.5 rounded-lg border border-border px-3 text-sm font-bold disabled:opacity-40"
          >
            <ChevronLeft size={15} />
            前へ
          </button>
          {pageNumbers(currentPage, totalPages).map((p, i) =>
            p === "..." ? (
              <span key={`ellipsis-${i}`} className="px-1 text-sm text-muted">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => goPage(p)}
                aria-current={p === currentPage ? "page" : undefined}
                className={`min-h-[40px] min-w-[40px] rounded-lg px-2 text-sm font-bold tabular-nums ${
                  p === currentPage
                    ? "bg-brand text-brand-foreground"
                    : "border border-border"
                }`}
              >
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => goPage(currentPage + 1)}
            disabled={currentPage === totalPages}
            className="flex min-h-[40px] items-center gap-0.5 rounded-lg border border-border px-3 text-sm font-bold disabled:opacity-40"
          >
            次へ
            <ChevronRight size={15} />
          </button>
        </nav>
      )}

      <p className="pb-2 text-center text-[11px] leading-relaxed text-muted">
        通算期間は日数合算による目安です。正式な判断は出入国在留管理庁にご確認ください。
      </p>
    </div>
  );
}

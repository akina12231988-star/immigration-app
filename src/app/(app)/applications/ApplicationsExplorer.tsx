"use client";

import { onlineReceiptNextStep, onlineReceiptStepHref } from "@/lib/online-receipt";
import { messengerWebUrl } from "@/lib/messenger-link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FilePlus2,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  Search,
  SlidersHorizontal,
  UserRound,
  X, MailPlus } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { SelectableCard } from "@/components/ui/SelectableCard";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { AlertBadge } from "@/components/applications/AlertBadge";
import { ApplicantMeta } from "@/components/applications/ApplicantMeta";
import { ReceiptMethodBadge } from "@/components/applications/ReceiptMethodBadge";
import { createClient } from "@/lib/supabase/client";
import { listPrepStatuses, type PrepStatus } from "@/lib/supabase/queries/prep-status";
import { upsertPrepTantou } from "@/lib/supabase/queries/application-prep";
import { PREP_TANTOU_OPTIONS, prepDetailHref } from "@/lib/application-prep";
import { groupByTantou, matchesApplicationTantou, tantouFilterOptions } from "@/lib/application-tantou";
import {
  advanceSituationOnApproval,
  approvalPatch,
  canMarkApproved,
} from "@/lib/application-approval";
import { listPrepTantou } from "@/lib/supabase/queries/application-prep";
import { notionAppUrl } from "@/lib/notion-link";
import { useApplications } from "@/lib/application-store";
import { applicationStatusLabel } from "@/lib/status";
import { STAT_VIEWS, type StatViewKey } from "@/lib/application-stats";
import { isExpiryAlert, todayStr } from "@/lib/application-alerts";
import {
  listWorkersWithOrg,
  updateWorker,
  type WorkerWithOrg,
} from "@/lib/supabase/queries/workers";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { orgStaffLabel } from "@/lib/organization-intake";
import type { Organization } from "@/types/db";
import { listActiveCustodyNoIndex } from "@/lib/supabase/queries/custody";
import { formatStorageNo } from "@/lib/custody";
import {
  buildCustodyNoIndex,
  findCustodyNo,
  type CustodyNoIndex,
} from "@/lib/custody-lookup";
import {
  daysUntil,
  isExpiryWithinTwoMonths,
  remainingLabel,
} from "@/lib/worker-alerts";
import {
  buildRenewalPlaceholders,
  isRenewalPlaceholder,
} from "@/lib/renewal-placeholders";
import { submitReadyWorkerIds } from "@/lib/submit-ready";
import { isImmigrationAppliedStatus, isPrepSubmitReady, normalizeTodoKey } from "@/lib/todo";
import { listTodos, type TodoRow } from "@/lib/supabase/queries/todos";
import type { Application } from "@/types/application";
import { ApprovedCard } from "./ApprovedCard";
import { ApprovalNoticeImageDialog } from "./ApprovalNoticeImageDialog";
import { ExtraRequestBoard } from "./ExtraRequestBoard";
import { PostApplyBoard } from "./PostApplyBoard";
import { listPostApplyEntries } from "@/lib/supabase/queries/application-prep";
import { openPostApplyCount, type PostApplyEntry } from "@/lib/post-apply";
import { listAllExtraRequests, listSupplementMails, registerSupplementRequestsFromMails } from "@/lib/supabase/queries/extra-requests";
import { countOpenExtraRequests } from "@/lib/extra-request-alerts";
import { listAllPlanDates, type PlanDatesSummary } from "@/lib/supabase/queries/plan-dates";
import { employmentStartForApplication, planDatesByWorker } from "@/lib/application-employment-start";
import type { ApplicationExtraRequest } from "@/types/application";
import { staffLabel, type StaffNameSource } from "@/lib/staff-name";

const TODAY = todayStr();

// 表示件数の選択肢（データが重くならないよう、既定は50件）
const PAGE_SIZES = [10, 50, 100] as const;

// 並び順の選択肢（申請日・申請時点在留期限の昇順/降順）
const SORT_OPTIONS = [
  { key: "date-desc", label: "申請日が遅い順" },
  { key: "date-asc", label: "申請日が早い順" },
  { key: "expiry-asc", label: "在留期限が短い順" },
  { key: "expiry-desc", label: "在留期限が遅い順" },
] as const;
type SortKey = (typeof SORT_OPTIONS)[number]["key"];

// フィルタータブ（ダッシュボードの集計と同じ区分＋在留更新の「申請前＜入管提出！！＞」）
type ViewKey = StatViewKey | "all" | "pre-prep" | "extra-request" | "post-apply";

// 「申請前＜入管提出！！＞」を最初に表示するため先頭に、「すべて」は一番右に置く
// 段階の帯（案A）。申請の流れの順に並べ、件数を大きく出す。
// alert の段階は、件数があるとき赤枠にして目立たせる
const VIEW_CHIPS: { key: ViewKey; label: string; alert?: boolean }[] = [
  { key: "pre-prep", label: "申請前＜入管提出！！＞" },
  { key: "online-number", label: "オンライン申請・申請受付番号入力へ", alert: true },
  { key: "unreported", label: "LINE未報告", alert: true },
  { key: "waiting-notice", label: "審査中" },
  { key: "extra-request", label: "＜入管＞追加資料", alert: true },
  { key: "post-apply", label: "申請後の郵送・タスク" },
  { key: "approved", label: "在留カード受け取り待ち" },
  { key: "card-issued", label: "在留カード新規発行済み" },
  { key: "all", label: "すべて" },
];

export function ApplicationsExplorer({
  applications,
  initialView = null,
}: {
  applications: Application[];
  initialView?: StatViewKey | "pre-prep" | "post-apply" | null;
}) {
  const router = useRouter();
  const { updateApplication } = useApplications();
  const [keyword, setKeyword] = useState("");
  // タブ＝ダッシュボードと同じ集計区分＋申請前＜入管提出！！＞。
  // 指定がなければ「申請前＜入管提出！！＞」を最初に表示する
  const [view, setView] = useState<ViewKey>(initialView ?? "pre-prep");

  // 在留カード新規発行済みタブの「在留許可日」期間検索
  const [permitFrom, setPermitFrom] = useState("");
  const [permitTo, setPermitTo] = useState("");

  // 表示件数・ページ
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(1);

  // 在留更新で「準備中」の外国人を「申請前＜入管提出！！＞」の擬似行として出すための外国人一覧
  const [renewalWorkers, setRenewalWorkers] = useState<WorkerWithOrg[]>([]);
  useEffect(() => {
    let cancelled = false;
    listWorkersWithOrg(createClient())
      .then((ws) => {
        if (!cancelled) setRenewalWorkers(ws);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 申請準備のTODO。準備中の人はTODOで管理し、ステータスが「入管へ申請！！」に
  // なった人だけを「申請前＜入管提出！！＞」の擬似行として表示する。
  // null のままなら（読み込み中・0102未適用）絞り込まず従来どおり全員表示する
  const [prepTodos, setPrepTodos] = useState<TodoRow[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    listTodos(createClient())
      .then((rows) => {
        if (!cancelled) setPrepTodos(rows);
      })
      .catch(() => undefined); // 0102未適用でも一覧は使えるようにする
    return () => {
      cancelled = true;
    };
  }, []);

  // 「入管へ申請！！」になった申請準備のTODOの外国人・TODO番号（擬似行の絞り込み用）
  const appliedPrep = useMemo(() => {
    if (prepTodos === null) return null;
    const workerIds = new Set<string>();
    const todoKeys = new Set<string>();
    for (const t of prepTodos) {
      // 削除フォルダ（0108）に入っているTODOは数えない
      if (t.deleted_at || t.kind !== "申請準備" || !isImmigrationAppliedStatus(t.status)) continue;
      if (t.worker_id) workerIds.add(t.worker_id);
      const key = normalizeTodoKey(t.todo_no);
      if (key) todoKeys.add(key);
    }
    return { workerIds, todoKeys };
  }, [prepTodos]);

  // 所属機関ごとの支援責任者・支援担当者の表示・絞り込み用に機関マスタを取得する
  const [orgs, setOrgs] = useState<Organization[]>([]);
  useEffect(() => {
    let cancelled = false;
    listOrganizations(createClient())
      .then((os) => {
        if (!cancelled) setOrgs(os);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const orgById = useMemo(() => new Map(orgs.map((o) => [o.id, o])), [orgs]);
  // 申請準備の所属機関（転職先）の名称を引くための対応表
  const orgNameById = useMemo(() => new Map(orgs.map((o) => [o.id, o.name])), [orgs]);
  const orgIntakeFor = (a: Application) =>
    a.organizationId ? orgById.get(a.organizationId)?.intake : undefined;

  // 準備の読み直しの合図（担当者の保存に失敗したときなどに増やす）
  const [prepReload, setPrepReload] = useState(0);

  // 各人の申請準備の状況（不足数など）。表示中のページ分だけ読み込む
  const [prepStatuses, setPrepStatuses] = useState<Map<string, PrepStatus>>(new Map());

  // 担当者（申請準備）。絞り込みは表示中のページに関わらず効かせたいので、まとめて持つ
  // （キーは `${worker_id} ${申請TODO番号}`）
  const [prepTantou, setPrepTantou] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    listPrepTantou(createClient())
      .then((map) => {
        if (!cancelled) setPrepTantou(map);
      })
      .catch(() => undefined); // 0083未適用でも一覧は使えるようにする
    return () => {
      cancelled = true;
    };
  }, [prepReload]);

  // その案件の担当者（申請準備）
  const tantouOf = (a: Application) => {
    if (!a.workerId) return "";
    const todoNo = workerFor(a)?.residence_renewal_todo ?? "";
    return prepTantou[`${a.workerId} ${todoNo}`] ?? "";
  };

  // 担当者（申請準備）での絞り込み。一覧の担当者の欄に出ている人で探せるようにする
  const [tantouFilter, setTantouFilter] = useState("");
  const tantouOptions = useMemo(
    () => tantouFilterOptions(PREP_TANTOU_OPTIONS, Object.values(prepTantou)),
    [prepTantou],
  );

  // メモ・受取予定日のインライン編集用（記入者名と編集可否）
  const [authorName, setAuthorName] = useState("");
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: p } = await supabase
        .from("profiles")
        .select("display_name, email, role")
        .eq("id", data.user.id)
        .maybeSingle();
      if (cancelled || !p) return;
      const prof = p as StaffNameSource & { role: string };
      setAuthorName(staffLabel(prof));
      setCanEdit(prof.role !== "viewer");
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const showApprovedDetail = view === "approved";
  const showIssued = view === "card-issued";
  const showPrep = view === "pre-prep";
  // 審査中タブでは、申請準備の画面で使っている雇用開始日（支援計画書の日付など）を出す
  const showEmployStart = view === "waiting-notice";

  // 申請前＜入管提出！！＞タブで TODO番号・Notion・Messenger を表示するための外国人引き当て
  const workersById = useMemo(
    () => new Map(renewalWorkers.map((w) => [w.id, w])),
    [renewalWorkers],
  );
  const workerFor = (a: Application) =>
    a.workerId ? workersById.get(a.workerId) : undefined;

  // 全タブで表示する国籍（外国人一覧から引き当てる）
  const nationalityOf = (a: Application) => workerFor(a)?.nationality;

  // 在留カードの受領方法（外国人ID → 郵送／窓口）。申請準備の詳細で選んだものを行・カードに出す。
  // 列は 0204 で足したので、未適用でも一覧が壊れないよう別に読んで失敗は無視する
  const [receiptByWorker, setReceiptByWorker] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    void createClient()
      .from("workers")
      .select("id, card_receipt_method")
      .then(({ data }) => {
        if (cancelled) return;
        const out: Record<string, string> = {};
        for (const r of ((data as { id: string; card_receipt_method: string | null }[] | null) ?? [])) {
          if (r.card_receipt_method) out[r.id] = r.card_receipt_method;
        }
        setReceiptByWorker(out);
      }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const receiptMethodOf = (a: Application) => (a.workerId ? (receiptByWorker[a.workerId] ?? "") : "");

  // 支援計画書の日付の保存分（審査中タブの「雇用開始日」用・全員ぶん。0107 未適用なら空）
  const [planDates, setPlanDates] = useState<PlanDatesSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    listAllPlanDates(createClient())
      .then((rows) => {
        if (!cancelled) setPlanDates(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const planDatesOfWorker = useMemo(() => planDatesByWorker(planDates), [planDates]);
  // 審査中の申請に出す雇用開始日（申請の記録 → 支援計画書の日付 → 外国人の基本情報 の順）
  const employStartFor = (a: Application) =>
    employmentStartForApplication({
      app: a,
      worker: workerFor(a) ?? null,
      planDates: a.workerId ? (planDatesOfWorker.get(a.workerId) ?? []) : [],
    });

  // 全タブで表示する「預かり番号」（返却済み以外の保管番号）。外国人で引き当て、
  // 申請に外国人が紐づいていないときは申請者の氏名でも照合する。
  const [custodyNoIndex, setCustodyNoIndex] = useState<CustodyNoIndex>(() =>
    buildCustodyNoIndex([]),
  );
  useEffect(() => {
    let cancelled = false;
    listActiveCustodyNoIndex(createClient())
      .then((idx) => {
        if (!cancelled) setCustodyNoIndex(idx);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  // 入管から求められた追加資料（「＜入管＞追加資料」タブ用・全申請ぶん）
  const [extraRequests, setExtraRequests] = useState<ApplicationExtraRequest[]>([]);
  useEffect(() => {
    let cancelled = false;
    // 前に届いた追完依頼のメールで、まだ登録していないものを追加資料の依頼として登録してから読む
    // （登録できない人・0083 未適用でも、一覧は読む）
    const supabase = createClient();
    listSupplementMails(supabase)
      .then((mails) => registerSupplementRequestsFromMails(supabase, mails))
      .catch(() => [])
      .then(() => listAllExtraRequests(supabase))
      .then((rows) => {
        if (!cancelled) setExtraRequests(rows);
      })
      // 0083 が未適用でもタブ以外は使えるようにする（タブは0件表示になる）
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const openExtraCount = countOpenExtraRequests(extraRequests);
  // 申請後に入管へ郵送する書類・タスク（「申請後の郵送・タスク」タブ用・全員ぶん）
  const [postApply, setPostApply] = useState<PostApplyEntry[]>([]);
  useEffect(() => {
    let cancelled = false;
    listPostApplyEntries(createClient())
      .then((rows) => {
        if (!cancelled) setPostApply(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  const openPostApply = postApply.reduce((n, e) => n + openPostApplyCount(e), 0);

  // 表示用の預かり番号文字列（預かっていなければ「—」）
  const custodyNoLabel = (a: Application) => {
    const no = findCustodyNo(custodyNoIndex, a.workerId, a.name);
    return no != null ? formatStorageNo(no) : "—";
  };

  // 「許可のお知らせ画像」: 受け取り待ち／新規発行済みタブで複数の申請を選び、
  // 1人1枠の画像にして Messenger に貼る
  const [noticeSelecting, setNoticeSelecting] = useState(false);
  // 受け取り待ち／新規発行済み: 担当者（申請準備のTODOの担当者）ごとに見出しを付けて並べる
  const [groupTantou, setGroupTantou] = useState(false);
  const [noticeIds, setNoticeIds] = useState<Set<string>>(() => new Set());
  const [noticeOpen, setNoticeOpen] = useState(false);
  const toggleNotice = (id: string) =>
    setNoticeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectNoticeMany = (ids: string[]) => setNoticeIds((prev) => new Set([...prev, ...ids]));
  const stopNoticeSelecting = () => {
    setNoticeSelecting(false);
    setNoticeIds(new Set());
    setNoticeOpen(false);
  };
  // タブを切り替えたら選択はやめる（別のタブの申請が混ざらないように）
  const changeView = (v: ViewKey) => {
    stopNoticeSelecting();
    setView(v);
  };

  // 準備中のインライン編集（所属機関・TODO番号）の保存エラー
  const [workerError, setWorkerError] = useState<string | null>(null);

  // 並び順（申請日の早い/遅い順・在留期限の短い/遅い順）
  const [sort, setSort] = useState<SortKey>("date-desc");
  // スマホで担当者・並び順・表示件数の欄を開いているか
  const [showControls, setShowControls] = useState(false);

  // TODOが「入管へ申請！！」で申請登録がまだの人。在留期限が先でも、対応状況が「準備中」でなくても出す
  const submitReady = useMemo(
    () => submitReadyWorkerIds(renewalWorkers, prepTodos ?? [], applications),
    [renewalWorkers, prepTodos, applications],
  );
  // 「申請前」の実レコードを「申請前＜入管提出！！＞」に出すか
  const isPreRow = useCallback(
    (a: Application) =>
      a.status === "申請前" &&
      (a.workerRenewalStatus === "準備中" || (!!a.workerId && submitReady.has(a.workerId))),
    [submitReady],
  );

  // 申請前＜入管提出！！＞の擬似行（申請準備のTODOが「入管へ申請！！」になった人）。
  // TODOが読み込めない間（0102未適用を含む）は従来どおり全員表示する
  const appliedPlaceholders = useMemo(() => {
    // 今の申請TODO番号（外国人情報の申請準備のTODO番号）のTODOが「入管へ申請！！」かで見る。
    // 同じ人の前の申請のTODO（すでに入管へ申請したもの）が「入管へ申請！！」のまま残っていても、
    // 今の申請準備がまだ未着手なら出さない。今のTODO番号が未入力の人だけ、外国人で見る
    const isApplied = (a: Application) =>
      !appliedPrep ||
      (!!a.workerId && submitReady.has(a.workerId)) ||
      isPrepSubmitReady(a.workerId, workersById.get(a.workerId ?? "")?.residence_renewal_todo, appliedPrep);
    return buildRenewalPlaceholders(renewalWorkers, applications, TODAY, orgNameById, submitReady).filter(isApplied);
  }, [renewalWorkers, applications, orgNameById, appliedPrep, workersById, submitReady]);

  // 段階の帯に出す件数（検索・担当者の絞り込みの前の件数）
  const viewCounts = useMemo(() => {
    const counts = {} as Record<ViewKey, number>;
    for (const c of VIEW_CHIPS) {
      if (c.key === "pre-prep") {
        counts[c.key] =
          applications.filter(isPreRow).length +
          appliedPlaceholders.length;
      } else if (c.key === "all") {
        counts[c.key] = applications.length + appliedPlaceholders.length;
      } else if (c.key === "extra-request") {
        counts[c.key] = openExtraCount;
      } else if (c.key === "post-apply") {
        counts[c.key] = openPostApply;
      } else {
        counts[c.key] = applications.filter(STAT_VIEWS[c.key].test).length;
      }
    }
    return counts;
  }, [applications, appliedPlaceholders, isPreRow, openExtraCount, openPostApply]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    // 所属機関名は「井上農園」「㈲井上」など空白・全角半角の違いがあっても見つかるよう、そろえて比べる
    const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s　]/g, "");
    const kwNorm = norm(kw);
    const matchesKeyword = (a: Application) =>
      !kw ||
      a.name.toLowerCase().includes(kw) ||
      a.applicationNumber.toLowerCase().includes(kw) ||
      a.applicationContent.toLowerCase().includes(kw) ||
      a.assignee.toLowerCase().includes(kw) ||
      (!!kwNorm && norm(a.organizationName ?? "").includes(kwNorm));
    // 担当者絞り込み: 一覧の担当者の欄（担当者（申請準備））に一致する案件のみ
    const matchesTantou = (a: Application) => matchesApplicationTantou(tantouFilter, tantouOf(a));

    const rows = applications.filter((a) => {
      if (view === "pre-prep") {
        // 申請前＜入管提出！！＞タブ: 実レコードは「申請前」の案件のみ
        if (!isPreRow(a)) return false;
      } else if (view !== "all" && view !== "extra-request" && view !== "post-apply" && !STAT_VIEWS[view].test(a)) {
        return false;
      }
      // 新規発行済み: 在留許可日の期間（いつからいつまで）で絞り込む
      if (showIssued) {
        const d = a.grantedPermitDate ?? "";
        if (permitFrom && (!d || d < permitFrom)) return false;
        if (permitTo && (!d || d > permitTo)) return false;
      }
      return matchesKeyword(a) && matchesTantou(a);
    });

    // 「すべて」と「申請前＜入管提出！！＞」では、在留更新で準備中の外国人のうち、
    // 申請準備のTODOが「入管へ申請！！」になった人を擬似行として先頭に出す
    // （準備中の人は申請準備のTODOで管理する）。
    // 申請登録して審査中になると、この擬似行は実レコードの行に置き換わる。
    if (view === "all" || view === "pre-prep") {
      const placeholders = appliedPlaceholders.filter((a) => matchesKeyword(a) && matchesTantou(a));
      return [...placeholders, ...rows];
    }
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applications, appliedPlaceholders, isPreRow, keyword, view, showIssued, permitFrom, permitTo, tantouFilter, prepTantou]);

  // 並び替え。日付が未設定の行は末尾に回す
  const sorted = useMemo(() => {
    // 既定は取得順のまま（申請日の新しい順・準備中の擬似行が先頭）
    if (sort === "date-desc") return filtered;
    const value = (a: Application) =>
      sort === "date-asc" ? a.applicationDate : (a.residenceExpiryAtApply ?? "");
    const dir = sort === "expiry-desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      return va.localeCompare(vb) * dir;
    });
  }, [filtered, sort]);

  // 絞り込み条件・並び順・表示件数が変わったら1ページ目に戻す（レンダー時に調整）
  const filterKey = `${view}|${keyword}|${tantouFilter}|${permitFrom}|${permitTo}|${pageSize}|${sort}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setPage(1);
  }

  // 擬似行（申請前＜入管提出！！＞）は申請登録へ、実レコードは詳細へ遷移する
  const hrefFor = (a: Application) =>
    isRenewalPlaceholder(a)
      ? `/applications/new?workerId=${a.workerId}`
      : `/applications/${a.id}`;

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(
    () => sorted.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sorted, safePage, pageSize],
  );


  const prepWorkerIds = useMemo(
    () =>
      showPrep
        ? (paged.map((a) => a.workerId).filter((id): id is string => !!id))
        : [],
    [showPrep, paged],
  );
  const prepIdsKey = prepWorkerIds.join(",");
  useEffect(() => {
    if (!showPrep || prepWorkerIds.length === 0) return;
    let cancelled = false;
    listPrepStatuses(createClient(), prepWorkerIds, TODAY)
      .then((m) => {
        if (!cancelled) setPrepStatuses(m);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPrep, prepIdsKey, prepReload]);

  // 「許可が降りた」…審査中の申請を、詳細を開かずに許可済みにする。
  // 押し間違いで状態が変わらないよう、確認してから保存する
  const [approveTarget, setApproveTarget] = useState<Application | null>(null);
  const [approveBusy, setApproveBusy] = useState(false);
  const runApprove = async () => {
    if (!approveTarget) return;
    setApproveBusy(true);
    try {
      await updateApplication(approveTarget.id, approvalPatch(TODAY));
      // 特定技能の更新の許可なら、外国人の只今の状況を「更新」に進める（＜支援委託中＞は残す）
      await advanceSituationOnApproval(createClient(), approveTarget.workerId);
      setApproveTarget(null);
    } finally {
      setApproveBusy(false);
    }
  };

  // 申請前＜入管提出！！＞: 準備状況の確認とその場での書類添付（1ページで開く）
  const openPrepModal = (a: Application) => {
    if (!a.workerId) return;
    router.push(prepDetailHref(a.workerId));
  };

  // 担当者のインライン編集。外国人の申請TODO番号の準備リストに保存する（無ければ作成）
  const changeTantou = async (a: Application, tantou: string) => {
    if (!a.workerId) return;
    const workerId = a.workerId;
    const todoNo = workerFor(a)?.residence_renewal_todo ?? "";
    // 先に画面へ反映し、保存失敗時は再読込で正しい状態に戻す
    setPrepTantou((prev) => ({ ...prev, [`${workerId} ${todoNo}`]: tantou }));
    setPrepStatuses((prev) => {
      const next = new Map(prev);
      const st = next.get(workerId);
      if (st) next.set(workerId, { ...st, tantou });
      return next;
    });
    try {
      await upsertPrepTantou(createClient(), workerId, todoNo, tantou);
    } catch {
      setPrepReload((k) => k + 1);
    }
  };

  // 申請前＜入管提出！！＞の所属機関のインライン編集。
  // 擬似行（まだ申請登録していない人）は外国人の「申請準備の所属機関」（転職先）に、
  // 申請登録済みの行はその申請の所属機関に保存する
  const changeOrg = async (a: Application, orgId: string) => {
    const name = orgId ? (orgNameById.get(orgId) ?? null) : null;
    if (!isRenewalPlaceholder(a)) {
      await updateApplication(a.id, { organizationId: orgId || null, organizationName: name });
      return;
    }
    if (!a.workerId) return;
    const workerId = a.workerId;
    setRenewalWorkers((prev) =>
      prev.map((w) =>
        w.id === workerId ? { ...w, application_prep_organization_id: orgId || null } : w,
      ),
    );
    try {
      await updateWorker(createClient(), workerId, {
        application_prep_organization_id: orgId || null,
      });
    } catch {
      setWorkerError("所属機関の保存に失敗しました。通信状況を確認してもう一度お試しください。");
    }
  };

  // 申請TODO番号のインライン編集（外国人に保存する）
  const changeTodo = async (a: Application, todo: string) => {
    if (!a.workerId) return;
    const workerId = a.workerId;
    const value = todo.trim();
    setRenewalWorkers((prev) =>
      prev.map((w) => (w.id === workerId ? { ...w, residence_renewal_todo: value } : w)),
    );
    try {
      await updateWorker(createClient(), workerId, { residence_renewal_todo: value });
    } catch {
      setWorkerError("申請TODO番号の保存に失敗しました。通信状況を確認してもう一度お試しください。");
    }
  };

  // 現在の所属機関の選択値（準備中の行で使う）
  const orgValueFor = (a: Application) => a.organizationId ?? "";

  return (
    <div className="space-y-4">
      {view === "this-month" && (
        <div className="flex items-center justify-between rounded-xl bg-brand/10 px-3.5 py-2.5">
          <p className="text-sm font-bold text-brand">
            「{STAT_VIEWS["this-month"].label}」で絞り込み中
          </p>
          <button
            type="button"
            onClick={() => changeView("all")}
            aria-label="絞り込みを解除"
            className="flex h-7 w-7 items-center justify-center rounded-full text-brand hover:bg-brand/10"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* ⑩検索: 氏名・申請番号・申請内容・担当者を横断検索 */}
      <div className="relative">
        <Search
          size={18}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
        />
        <input
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="氏名・所属機関・申請番号・申請内容・申請取次士で検索"
          className="w-full rounded-xl border border-border bg-surface py-3 pl-10 pr-3 text-sm focus:border-brand focus:outline-none"
        />
      </div>

      {/* 段階の帯: 申請の流れの順に並べ、件数を大きく出す（スマホでは横にスクロール） */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-9 lg:px-0">
        {VIEW_CHIPS.map((c) => (
          <StageButton
            key={c.key}
            label={c.label}
            count={viewCounts[c.key]}
            alert={!!c.alert && viewCounts[c.key] > 0}
            active={view === c.key}
            onClick={() => changeView(c.key)}
          />
        ))}
      </div>

      {/* 申請前＜入管提出！！＞: 準備中の人は申請準備のTODOで管理するようになった案内 */}
      {showPrep && appliedPrep !== null && (
        <p className="rounded-xl border border-border bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-muted">
          申請準備のTODOのステータスが「入管へ申請！！」になった、あとは入管へ提出するだけの人が表示されます。
          提出したら行の「申請登録へ進む」ボタンから申請登録してください。準備中の人は
          <Link href="/workers/renewals" className="mx-1 font-bold text-brand hover:underline">
            申請準備
          </Link>
          のTODOで管理します。
        </p>
      )}

      {/* 新規発行済み: 在留許可日の期間検索 */}
      {showIssued && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface px-3.5 py-3">
          <p className="w-full text-[11px] font-bold text-muted">在留許可日で期間検索</p>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted">いつから</span>
            <input
              type="date"
              value={permitFrom}
              onChange={(e) => setPermitFrom(e.target.value)}
              className="min-h-[40px] rounded-lg border border-border bg-background px-2 text-sm focus:border-brand focus:outline-none"
            />
          </label>
          <span className="pb-2.5 text-muted">〜</span>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted">いつまで</span>
            <input
              type="date"
              value={permitTo}
              onChange={(e) => setPermitTo(e.target.value)}
              className="min-h-[40px] rounded-lg border border-border bg-background px-2 text-sm focus:border-brand focus:outline-none"
            />
          </label>
          {(permitFrom || permitTo) && (
            <button
              type="button"
              onClick={() => {
                setPermitFrom("");
                setPermitTo("");
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-border bg-surface px-3 text-xs font-bold text-muted"
            >
              <X size={14} />
              クリア
            </button>
          )}
        </div>
      )}

      {workerError && (
        <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {workerError}
        </p>
      )}

      {/* ＜入管＞追加資料: 提出期限のアラート付きで、郵送した日・追跡番号をこの場で入力する */}
      {view === "post-apply" ? (
        <PostApplyBoard
          entries={postApply}
          applications={applications}
          keyword={keyword}
          canEdit={canEdit}
          onChanged={(entry) =>
            setPostApply((prev) => prev.map((e) => (e.checklistId === entry.checklistId ? entry : e)))
          }
        />
      ) : view === "extra-request" ? (
        <ExtraRequestBoard
          rows={extraRequests}
          applications={applications}
          today={TODAY}
          keyword={keyword}
          canEdit={canEdit}
          onChanged={(row) =>
            setExtraRequests((prev) => prev.map((r) => (r.id === row.id ? row : r)))
          }
          tantouLabel={tantouOf}
        />
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-muted">{filtered.length}件</p>
        {/* スマホ: 担当者・並び順はたたんでおき、ボタンで開く。申請登録もここから */}
        <div className="flex gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => setShowControls((v) => !v)}
            aria-expanded={showControls}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-sm font-bold"
          >
            <SlidersHorizontal size={16} />
            担当者・並び順
          </button>
          <Link
            href="/applications/new"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 text-sm font-bold text-brand"
          >
            <FilePlus2 size={16} />
            申請登録
          </Link>
        </div>
        <div className={`${showControls ? "flex" : "hidden"} w-full flex-wrap items-center gap-3 lg:flex lg:w-auto`}>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            担当者
            <select
              value={tantouFilter}
              onChange={(e) => setTantouFilter(e.target.value)}
              className="min-h-[44px] rounded-lg border border-border bg-surface px-2 text-sm font-bold focus:border-brand focus:outline-none lg:min-h-[36px]"
            >
              <option value="">すべて</option>
              {tantouOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            並び順
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="min-h-[44px] rounded-lg border border-border bg-surface px-2 text-sm font-bold focus:border-brand focus:outline-none lg:min-h-[36px]"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted">
            表示件数
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="min-h-[44px] rounded-lg border border-border bg-surface px-2 text-sm font-bold focus:border-brand focus:outline-none lg:min-h-[36px]"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}件
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* 許可のお知らせ画像: 受け取り待ち／新規発行済みの申請を選んで、1人1枠の画像にする */}
      {(showApprovedDetail || showIssued) && filtered.length > 0 && (
        noticeSelecting ? (
          <div className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-xl border-2 border-brand bg-surface px-3 py-2 text-xs shadow-md">
            <span className="font-bold">
              <CheckSquare size={14} className="mr-1 inline" />
              {noticeIds.size}名を選択中
            </span>
            <button
              type="button"
              onClick={() => selectNoticeMany(paged.map((a) => a.id))}
              className="rounded-full border border-border px-2.5 py-1 font-bold text-brand"
            >
              表示中の{paged.length}名を選ぶ
            </button>
            <button
              type="button"
              onClick={() => selectNoticeMany(filtered.map((a) => a.id))}
              className="rounded-full border border-border px-2.5 py-1 font-bold text-brand"
            >
              絞り込み結果の{filtered.length}名を選ぶ
            </button>
            <button
              type="button"
              onClick={() => setNoticeIds(new Set())}
              disabled={noticeIds.size === 0}
              className="rounded-full border border-border px-2.5 py-1 font-bold text-muted disabled:opacity-40"
            >
              選択を解除
            </button>
            <span className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNoticeOpen(true)}
                disabled={noticeIds.size === 0}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-brand px-3 font-bold text-brand-foreground disabled:opacity-40"
              >
                <ImageIcon size={15} />
                画像にする（{noticeIds.size}名）
              </button>
              <button
                type="button"
                onClick={stopNoticeSelecting}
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
            onClick={() => setNoticeSelecting(true)}
            className="inline-flex min-h-[40px] items-center gap-1.5 self-start rounded-xl border border-border bg-surface px-3 text-sm font-bold text-brand"
          >
            <ImageIcon size={16} />
            選んで許可のお知らせ画像（Messenger 用）
          </button>
        )
      )}
      {noticeOpen && (
        <ApprovalNoticeImageDialog
          apps={filtered.filter((a) => noticeIds.has(a.id))}
          today={TODAY}
          custodyNoLabel={custodyNoLabel}
          tantouLabel={tantouOf}
          todoNoLabel={(a) => workerFor(a)?.residence_renewal_todo ?? ""}
          onClose={() => setNoticeOpen(false)}
        />
      )}

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted">該当する申請が見つかりません</p>
      ) : showApprovedDetail || showIssued ? (
        /* 受け取り待ち / 新規発行済み: メモ・受取予定日をこの場で編集できるカード。
           「担当者別に表示」なら担当者ごとに見出しを付けて並べる */
        <div className="flex flex-col gap-3">
          <label className="flex w-fit items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-bold">
            <input type="checkbox" checked={groupTantou} onChange={(e) => setGroupTantou(e.target.checked)} className="h-4 w-4" />
            担当者別に表示
          </label>
          {(groupTantou ? groupByTantou(paged, tantouOf) : [{ tantou: "", rows: paged }]).map((g) => (
            <div key={g.tantou || "all"} className="flex flex-col gap-2">
              {groupTantou && (
                <p className="flex items-center gap-2 border-b-2 border-brand pb-1 text-sm font-bold">
                  <span className="rounded-md bg-brand px-2 py-0.5 text-xs text-brand-foreground">担当者</span>
                  {g.tantou}
                  <span className="text-xs text-muted">{g.rows.length}件</span>
                </p>
              )}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {g.rows.map((a) => (
                  <SelectableCard
                    key={a.id}
                    selecting={noticeSelecting}
                    selected={noticeIds.has(a.id)}
                    name={a.name}
                    onToggle={() => toggleNotice(a.id)}
                  >
                    <ApprovedCard
                      app={a}
                      today={TODAY}
                      variant={showIssued ? "issued" : "waiting"}
                      canEdit={canEdit}
                      authorName={authorName}
                      custodyNoLabel={custodyNoLabel(a)}
                      nationality={nationalityOf(a)}
                      tantou={tantouOf(a)}
                      receiptMethod={receiptMethodOf(a)}
                      messengerLink={workerFor(a)?.messenger_link ?? ""}
                      updateApplication={updateApplication}
                    />
                  </SelectableCard>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* モバイル: カード表示 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
            {paged.map((a) => {
              const w = showPrep ? workerFor(a) : undefined;
              const body = (
                <>
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <p className="font-bold">{a.name}</p>
                    <div className="flex shrink-0 items-center gap-1">
                      {isExpiryAlert(a, TODAY) && <AlertBadge expiry={a.residenceExpiryAtApply} />}
                      <StatusBadge status={a.status} label={applicationStatusLabel(a)} />
                    </div>
                  </div>
                  <p className="mb-1 text-xs text-muted">
                    {a.organizationName ?? "所属機関未設定"}
                    {orgStaffLabel(orgIntakeFor(a)) && (
                      <span className="ml-2">支援 {orgStaffLabel(orgIntakeFor(a))}</span>
                    )}
                  </p>
                  <p className="mb-1 text-sm text-muted">{a.applicationContent}</p>
                  <div className="flex items-center justify-between text-xs text-muted">
                    <span>申請番号 {a.applicationNumber || "未登録"}</span>
                    <span>{a.applicationDate || "—"}</span>
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-muted">
                    預かり番号 {custodyNoLabel(a)}
                  </p>
                  {/* 審査中: 申請準備の画面で使っている雇用開始日を、一覧を開いたまま確認できるようにする */}
                  {showEmployStart && (
                    <p className="mt-1 text-xs tabular-nums">
                      <span className="text-muted">雇用開始日 </span>
                      {(() => {
                        const es = employStartFor(a);
                        return es ? (
                          <>
                            <span className="font-bold">{es.date}</span>
                            <span className="ml-1 text-[10px] text-muted">（{es.source}）</span>
                          </>
                        ) : (
                          <span className="text-muted">未定</span>
                        );
                      })()}
                    </p>
                  )}
                  <ApplicantMeta
                    app={a}
                    nationality={nationalityOf(a)}
                    showApplicant={!isRenewalPlaceholder(a)}
                    className="mt-1"
                  />
                  {/* 在留カードの受領方法（申請準備の詳細で選んだもの） */}
                  <ReceiptMethodBadge method={receiptMethodOf(a)} changedOn={a.cardReceiptChangedOn} className="mt-1" />
                  {a.residenceExpiryAtApply && (
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      申請時在留期限 {a.residenceExpiryAtApply}
                      {showPrep && isExpiryWithinTwoMonths(a.residenceExpiryAtApply, TODAY) && (
                        <ApplyRushBadge expiry={a.residenceExpiryAtApply} />
                      )}
                    </p>
                  )}
                  {a.workerId && (
                    <span
                      className="mt-2 inline-block"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <WorkerInfoLink workerId={a.workerId} />
                    </span>
                  )}
                  {/* オンライン申請: 受付メールの次の1通を入れる */}
                  {canEdit && !isRenewalPlaceholder(a) && onlineReceiptNextStep(a) && (
                    <span className="mt-2 block" onClick={(e) => e.stopPropagation()}>
                      <Link
                        href={onlineReceiptStepHref(a.id, onlineReceiptNextStep(a)!)}
                        className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-seal text-sm font-bold text-seal-foreground"
                      >
                        <MailPlus size={16} />
                        {onlineReceiptNextStep(a)}通目を入力
                      </Link>
                    </span>
                  )}
                  {/* 審査中の申請は、詳細を開かなくてもここで許可済みにできる */}
                  {canEdit && !isRenewalPlaceholder(a) && !onlineReceiptNextStep(a) && canMarkApproved(a) && (
                    <span className="mt-2 block" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setApproveTarget(a)}
                        className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-brand text-sm font-bold text-brand-foreground"
                      >
                        <BadgeCheck size={16} />
                        許可が降りた（許可済みにする）
                      </button>
                    </span>
                  )}
                </>
              );
              // カード内にリンク（外国人の情報・Notionなど）を置くため、
              // Link入れ子を避けて onClick 遷移にする。
              // 準備中の擬似行はクリックで申請準備の現在の内容（チェックリスト）を開き、
              // 申請登録へは行内の「申請登録へ進む」リンクから移動する
              return showPrep ? (
                <Card
                  key={a.id}
                  onClick={() =>
                    isRenewalPlaceholder(a) ? openPrepModal(a) : router.push(hrefFor(a))
                  }
                  className={`h-full cursor-pointer p-4 hover:border-brand ${
                    isExpiryAlert(a, TODAY) ? "border-seal" : ""
                  }`}
                >
                  {body}
                  <div className="mt-2 border-t border-border pt-2">
                    {canEdit ? (
                      <div
                        className="mb-2 space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="block text-[11px] font-bold text-muted">
                          所属機関（転職の場合は転職先）
                        </span>
                        <PrepOrgSelect
                          value={orgValueFor(a)}
                          orgs={orgs}
                          onChange={(v) => void changeOrg(a, v)}
                          fullWidth
                        />
                        <span className="block text-[11px] font-bold text-muted">
                          申請TODO番号
                        </span>
                        <span className="flex items-center gap-1.5">
                          <PrepTodoInput
                            value={w?.residence_renewal_todo ?? ""}
                            onSave={(v) => void changeTodo(a, v)}
                            fullWidth
                          />
                          {w?.residence_renewal_todo && (
                            <CopyTodoButton todo={w.residence_renewal_todo} />
                          )}
                        </span>
                      </div>
                    ) : (
                      <p className="flex items-center gap-1.5 text-xs tabular-nums text-muted">
                        申請TODO番号 {w?.residence_renewal_todo || "未登録"}
                        {w?.residence_renewal_todo && <CopyTodoButton todo={w.residence_renewal_todo} />}
                      </p>
                    )}
                    <div className="mt-1.5 flex flex-wrap gap-3">
                      <WorkerLink
                        href={w?.notion_link ? notionAppUrl(w.notion_link) : undefined}
                        icon={<ExternalLink size={13} />}
                      >
                        Notionを開く
                      </WorkerLink>
                      <WorkerLink href={w?.messenger_link ? messengerWebUrl(w.messenger_link) : undefined} icon={<MessageCircle size={13} />}>
                        Messenger
                      </WorkerLink>
                    </div>
                    {/* 入管に提出したら、ここから申請登録する（行クリックは準備内容の表示） */}
                    {isRenewalPlaceholder(a) && (
                      <span className="mt-2 block" onClick={(e) => e.stopPropagation()}>
                        <Link
                          href={hrefFor(a)}
                          className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl bg-brand text-sm font-bold text-brand-foreground"
                        >
                          <FilePlus2 size={16} />
                          申請登録へ進む
                        </Link>
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <PrepStatusBadge status={a.workerId ? prepStatuses.get(a.workerId) : undefined} />
                    {canEdit && a.workerId && (
                      <button
                        type="button"
                        onClick={() => openPrepModal(a)}
                        className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold text-brand"
                      >
                        <ClipboardList size={13} />
                        準備状況・添付
                      </button>
                    )}
                  </div>
                  {a.workerId && (
                    <div
                      className="mt-2 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] font-bold text-muted">担当者</span>
                      <TantouSelect
                        value={tantouOf(a)}
                        disabled={!canEdit}
                        onChange={(v) => changeTantou(a, v)}
                      />
                    </div>
                  )}
                </Card>
              ) : (
                <Card
                  key={a.id}
                  onClick={() => router.push(hrefFor(a))}
                  className={`h-full cursor-pointer p-4 hover:border-brand ${
                    isExpiryAlert(a, TODAY) ? "border-seal" : ""
                  }`}
                >
                  {body}
                </Card>
              );
            })}
          </div>

          {/* PC: テーブル表示 */}
          <div className="hidden overflow-x-auto rounded-2xl border border-border lg:block">
            <table className="w-full text-sm">
              <thead className="bg-background text-left text-xs font-bold text-muted">
                <tr>
                  <Th>名前</Th>
                  <Th>次にやること</Th>
                  <Th>所属機関</Th>
                  <Th>支援責任者・支援担当者</Th>
                  {showPrep ? (
                    /* 申請前＜入管提出！！＞: 申請内容・申請日・申請番号はまだ空のため、
                       代わりに在留更新の TODO番号・Notion・Messenger を表示する */
                    <>
                      <Th>申請TODO番号</Th>
                      <Th>Notion</Th>
                      <Th>Messenger</Th>
                    </>
                  ) : (
                    <>
                      <Th>申請内容</Th>
                      <Th>申請日</Th>
                      <Th>申請番号</Th>
                      {/* 審査中: 申請準備の画面で使っている雇用開始日 */}
                      {showEmployStart && <Th>雇用開始日</Th>}
                    </>
                  )}
                  {showPrep && (
                    <>
                      <Th>担当者</Th>
                      <Th>準備状況</Th>
                    </>
                  )}
                  <Th>預かり番号</Th>
                  <Th>申請時点在留期限</Th>
                  <Th>状態</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paged.map((a) => {
                  const w = showPrep ? workerFor(a) : undefined;
                  return (
                    <tr
                      key={a.id}
                      // 準備中の擬似行はクリックで申請準備の現在の内容（チェックリスト）を開く
                      onClick={() =>
                        isRenewalPlaceholder(a) ? openPrepModal(a) : router.push(hrefFor(a))
                      }
                      className="cursor-pointer bg-surface hover:bg-background"
                    >
                      <Td className="font-bold">
                        <span className="flex items-center gap-1.5">
                          {a.name}
                          {isExpiryAlert(a, TODAY) && <AlertBadge expiry={a.residenceExpiryAtApply} />}
                        </span>
                        <ApplicantMeta
                          app={a}
                          nationality={nationalityOf(a)}
                          showApplicant={!isRenewalPlaceholder(a)}
                          className="mt-1 font-normal"
                        />
                        <ReceiptMethodBadge method={receiptMethodOf(a)} changedOn={a.cardReceiptChangedOn} className="mt-1" />
                        {a.workerId && (
                          <span
                            className="mt-1 block"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <WorkerInfoLink workerId={a.workerId} />
                          </span>
                        )}
                      </Td>
                      {/* 段階ごとの次にやること（申請前＝申請登録、審査中＝許可が降りた） */}
                      <Td>
                        <span onClick={(e) => e.stopPropagation()}>
                          {isRenewalPlaceholder(a) ? (
                            <Link
                              href={hrefFor(a)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground"
                            >
                              <FilePlus2 size={14} />
                              申請登録へ進む
                            </Link>
                          ) : canEdit && onlineReceiptNextStep(a) ? (
                            // オンライン申請: 受付メールを1通目→2通目→3通目の順に入れる（押すと申請詳細のその欄が入力できる）
                            <Link
                              href={onlineReceiptStepHref(a.id, onlineReceiptNextStep(a)!)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-seal px-3 text-xs font-bold text-seal-foreground"
                            >
                              <MailPlus size={14} />
                              {onlineReceiptNextStep(a)}通目を入力
                            </Link>
                          ) : canEdit && canMarkApproved(a) ? (
                            <button
                              type="button"
                              onClick={() => setApproveTarget(a)}
                              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground"
                            >
                              <BadgeCheck size={14} />
                              許可が降りた
                            </button>
                          ) : (
                            <span className="text-xs text-muted">—</span>
                          )}
                        </span>
                      </Td>
                      <Td>
                        {showPrep && canEdit ? (
                          <span onClick={(e) => e.stopPropagation()}>
                            <PrepOrgSelect
                              value={orgValueFor(a)}
                              orgs={orgs}
                              onChange={(v) => void changeOrg(a, v)}
                            />
                          </span>
                        ) : (
                          (a.organizationName ?? "—")
                        )}
                      </Td>
                      <Td className="text-xs">{orgStaffLabel(orgIntakeFor(a)) || "—"}</Td>
                      {showPrep ? (
                        <>
                          <Td className="tabular-nums">
                            <span
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {canEdit && a.workerId ? (
                                <PrepTodoInput
                                  value={w?.residence_renewal_todo ?? ""}
                                  onSave={(v) => void changeTodo(a, v)}
                                />
                              ) : (
                                <span className="select-text">
                                  {w?.residence_renewal_todo || "—"}
                                </span>
                              )}
                              {w?.residence_renewal_todo && (
                                <CopyTodoButton todo={w.residence_renewal_todo} />
                              )}
                            </span>
                          </Td>
                          <Td>
                            <WorkerLink
                              href={w?.notion_link ? notionAppUrl(w.notion_link) : undefined}
                              icon={<ExternalLink size={13} />}
                            >
                              Notionを開く
                            </WorkerLink>
                          </Td>
                          <Td>
                            <WorkerLink href={w?.messenger_link ? messengerWebUrl(w.messenger_link) : undefined} icon={<MessageCircle size={13} />}>
                              Messenger
                            </WorkerLink>
                          </Td>
                        </>
                      ) : (
                        <>
                          <Td>{a.applicationContent || "—"}</Td>
                          <Td className="tabular-nums">{a.applicationDate || "—"}</Td>
                          <Td className="tabular-nums">{a.applicationNumber || "—"}</Td>
                          {showEmployStart && (
                            <Td className="tabular-nums">
                              {(() => {
                                const es = employStartFor(a);
                                return es ? (
                                  <span className="flex flex-col">
                                    <span className="font-bold">{es.date}</span>
                                    <span className="text-[10px] text-muted">{es.source}</span>
                                  </span>
                                ) : (
                                  <span className="text-muted">未定</span>
                                );
                              })()}
                            </Td>
                          )}
                        </>
                      )}
                      {showPrep && (
                        <>
                          <Td>
                            <span onClick={(e) => e.stopPropagation()}>
                              <TantouSelect
                                value={tantouOf(a)}
                                disabled={!canEdit || !a.workerId}
                                onChange={(v) => changeTantou(a, v)}
                              />
                            </span>
                          </Td>
                          <Td>
                            <span
                              className="flex items-center gap-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <PrepStatusBadge status={a.workerId ? prepStatuses.get(a.workerId) : undefined} />
                              {canEdit && a.workerId && (
                                <button
                                  type="button"
                                  onClick={() => openPrepModal(a)}
                                  className="flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-brand"
                                >
                                  <ClipboardList size={12} />
                                  添付
                                </button>
                              )}
                            </span>
                          </Td>
                        </>
                      )}
                      <Td className="tabular-nums">{custodyNoLabel(a)}</Td>
                      <Td className="tabular-nums">
                        {showPrep &&
                        a.residenceExpiryAtApply &&
                        isExpiryWithinTwoMonths(a.residenceExpiryAtApply, TODAY) ? (
                          <span className="flex items-center gap-1.5">
                            {a.residenceExpiryAtApply}
                            <ApplyRushBadge expiry={a.residenceExpiryAtApply} />
                          </span>
                        ) : (
                          a.residenceExpiryAtApply ?? "—"
                        )}
                      </Td>
                      <Td>
                        <StatusBadge status={a.status} label={applicationStatusLabel(a)} />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {totalPages > 1 && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          onChange={setPage}
        />
      )}
        </>
      )}

      {/* 「許可が降りた」の確認（押し間違いで状態が変わらないように） */}
      <ConfirmDialog
        open={approveTarget !== null}
        title="許可済みにします"
        message={
          approveTarget
            ? `${approveTarget.name} さんの申請（${approveTarget.applicationNumber || "申請番号未登録"}）を許可済みにします。在留カード受け取り待ちに移ります。在留許可日は、在留カードを受け取ったら申請詳細の「許可情報」で入れてください。`
            : ""
        }
        confirmLabel="許可済みにする"
        busy={approveBusy}
        onConfirm={() => void runApprove()}
        onCancel={() => setApproveTarget(null)}
      />

    </div>
  );
}

// 申請TODO番号のコピー（申請前＜入管提出！！＞）。Notionで検索して開く時に使う
function CopyTodoButton({ todo }: { todo: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(todo);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* クリップボード非対応時は何もしない */
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label="TODO番号をコピー"
      className="shrink-0 text-muted hover:text-brand"
    >
      {copied ? <Check size={13} className="text-status-reported-fg" /> : <Copy size={13} />}
    </button>
  );
}

// 所属機関のインライン選択（申請前＜入管提出！！＞）。
// 転職の準備では転職先をここで選ぶ。まだ申請登録していない人は外国人の
// 「申請準備の所属機関」に、申請登録済みならその申請の所属機関に保存される
function PrepOrgSelect({
  value,
  orgs,
  onChange,
  fullWidth = false,
}: {
  value: string;
  orgs: Organization[];
  onChange: (id: string) => void;
  fullWidth?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`min-h-[32px] rounded-lg border border-border bg-surface px-2 text-xs focus:border-brand focus:outline-none ${
        fullWidth ? "w-full" : "max-w-[13rem]"
      }`}
    >
      <option value="">未設定</option>
      {/* 一覧に無い機関（削除済みなど）が入っていても選択状態を保てるようにする */}
      {value && !orgs.some((o) => o.id === value) && <option value={value}>登録なし</option>}
      {orgs.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

// 申請TODO番号のインライン入力（申請前＜入管提出！！＞）。入力欄から離れたときに保存する
function PrepTodoInput({
  value,
  onSave,
  fullWidth = false,
}: {
  value: string;
  onSave: (v: string) => void;
  fullWidth?: boolean;
}) {
  return (
    <input
      key={value}
      defaultValue={value}
      onBlur={(e) => {
        if (e.target.value.trim() !== value) onSave(e.target.value);
      }}
      placeholder="例: TODO-1234"
      className={`min-h-[32px] rounded-lg border border-border bg-surface px-2 text-xs tabular-nums focus:border-brand focus:outline-none ${
        fullWidth ? "w-full" : "w-32"
      }`}
    />
  );
}

// 担当者のインライン選択（申請前＜入管提出！！＞）。外国人の申請TODO番号の準備リストに紐づく
function TantouSelect({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-[34px] max-w-[140px] rounded-lg border border-border bg-surface px-1.5 text-xs focus:border-brand focus:outline-none disabled:opacity-60"
    >
      <option value="">未定</option>
      {/* 名簿から外れた保存済みの名前も選択肢として残す */}
      {value && !PREP_TANTOU_OPTIONS.includes(value as (typeof PREP_TANTOU_OPTIONS)[number]) && (
        <option value={value}>{value}</option>
      )}
      {PREP_TANTOU_OPTIONS.map((t) => (
        <option key={t} value={t}>
          {t}
        </option>
      ))}
    </select>
  );
}

// 申請前＜入管提出！！＞の準備状況バッジ（未設定 / 不足N件 / 準備完了）
function PrepStatusBadge({ status }: { status: PrepStatus | undefined }) {
  if (!status || !status.appTypeSet) {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-status-before-bg px-2 py-0.5 text-[11px] font-bold text-status-before-fg">
        未設定
      </span>
    );
  }
  if (status.missing === 0) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-status-approved-bg px-2 py-0.5 text-[11px] font-bold text-status-approved-fg">
        <CheckCircle2 size={12} />
        準備完了
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal">
      不足 {status.missing}件
    </span>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  // 現在ページ周辺のページ番号を表示（先頭・末尾は常に表示）
  const pages: (number | "…")[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || (p >= page - 1 && p <= page + 1)) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== "…") {
      pages.push("…");
    }
  }

  return (
    <div className="flex items-center justify-center gap-1 pt-1">
      <button
        type="button"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        aria-label="前のページ"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted disabled:opacity-40"
      >
        <ChevronLeft size={16} />
      </button>
      {pages.map((p, i) =>
        p === "…" ? (
          <span key={`gap-${i}`} className="px-1 text-xs text-muted">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={`h-9 min-w-9 rounded-lg border px-2 text-sm font-bold ${
              p === page
                ? "border-brand bg-brand text-brand-foreground"
                : "border-border bg-surface text-muted"
            }`}
          >
            {p}
          </button>
        ),
      )}
      <button
        type="button"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        aria-label="次のページ"
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-muted disabled:opacity-40"
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

// 申請前＜入管提出！！＞: 在留期限が2ヶ月以内に迫ったら「期限まであと〇ヶ月〇日！早く申請して」
function ApplyRushBadge({ expiry }: { expiry: string }) {
  const d = daysUntil(expiry, TODAY);
  const label =
    d > 0
      ? `期限まで${remainingLabel(expiry, TODAY)}！早く申請して`
      : d === 0
        ? "期限は本日！早く申請して"
        : `期限を${remainingLabel(expiry, TODAY)}！早く申請して`;
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-seal px-2 py-0.5 text-[10px] font-bold text-seal-foreground">
      {label}
    </span>
  );
}

// 外国人の詳細ページ（/workers/[id]）を開くボタン。行クリックの遷移とは別に使う
function WorkerInfoLink({ workerId }: { workerId: string }) {
  return (
    <Link
      href={`/workers/${workerId}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-brand hover:bg-brand/5"
    >
      <UserRound size={12} />
      外国人の情報
    </Link>
  );
}

// 外国人のNotion/Messengerリンク。行クリックの遷移を止めて別タブで開く。未登録なら「—」
function WorkerLink({
  href,
  icon,
  children,
}: {
  href?: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!href) return <span className="text-muted">—</span>;
  // notion:// などアプリで開くリンクは target="_blank" を付けない（空タブが残るのを防ぐ）
  const isWeb = /^https?:/i.test(href);
  return (
    <a
      href={href}
      target={isWeb ? "_blank" : undefined}
      rel={isWeb ? "noopener noreferrer" : undefined}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
    >
      {icon}
      {children}
    </a>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-4 py-3">{children}</th>;
}

function Td({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <td className={`whitespace-nowrap px-4 py-3 ${className}`}>{children}</td>;
}

// 段階の帯の1つ（段階名と件数）。押すとその段階の一覧に切り替わる
function StageButton({
  label,
  count,
  alert,
  active,
  onClick,
}: {
  label: string;
  count: number;
  alert: boolean; // 件数があって急ぐ段階（赤枠）
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[60px] min-w-[7.5rem] shrink-0 flex-col items-start justify-center rounded-xl border px-3 py-1.5 text-left lg:min-w-0 ${
        active
          ? "border-brand bg-brand text-brand-foreground"
          : alert
            ? "border-2 border-seal bg-surface text-seal"
            : "border-border bg-surface text-foreground"
      }`}
    >
      <span className={`text-[11px] font-bold leading-tight ${active || alert ? "" : "text-muted"}`}>{label}</span>
      <span className="text-xl font-black tabular-nums leading-tight">{count}</span>
    </button>
  );
}

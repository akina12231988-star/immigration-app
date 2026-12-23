"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronRight, FileText, Loader2, Plus, Receipt, ShieldCheck, Trash2 } from "lucide-react";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { NameSearchBox } from "@/components/ui/NameSearchBox";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage } from "@/lib/errors";
import { formatSalesYen } from "@/lib/sales";
import { todayStr } from "@/lib/application-alerts";
import { remainingLabel } from "@/lib/worker-alerts";
import { organizationSuggestions, matchesOrganizationName } from "@/lib/org-search";
import { matchesWorkerName } from "@/lib/worker-search";
import { listOrganizations } from "@/lib/supabase/queries/organizations";
import { createSalesNoEntry, setSalesEntryFreeeNo } from "@/lib/supabase/queries/sales";
import {
  listTodoStatusOptions,
  listTodos,
  updateTodo,
  type TodoRow,
} from "@/lib/supabase/queries/todos";
import { displayTodoNo, type TodoStatusOption } from "@/lib/todo";
import {
  hasUnjoinedSales,
  SSW_CANCEL_MAILED_MIGRATION,
  SSW_CANCEL_MAILED_STATUS,
  SSW_CANCEL_TODO_TITLE,
  SSW_DECLINE_REASONS,
  SSW_INSURANCE_TODO_KIND,
  SSW_JOIN_TODO_TITLE,
  SSW_SECTIONS,
  SSW_SORTS,
  SSW_STATE_LABELS,
  buildSswInsuranceRows,
  compareSswRefundRecords,
  isSswRefundRecord,
  isSswActionRow,
  isSswJoinHeld,
  hasSswRequestRecord,
  needsNewSswJoinTodo,
  sswWithdrawPatch,
  isSswInsuranceTarget,
  sortSswRows,
  sswSalesByWorker,
  sswStatusOptionsFor,
  slashDate,
  sswApplyCopyText,
  sswApplyFields,
  sswAutoDeclineReason,
  sswDeclineNote,
  sswWorkerMonths,
  sswResidenceStatusLabel,
  sswTodoRefOf,
  sswTodosByWorker,
  tomorrowOf,
  sswTaskOf,
  type SswInsuranceRow,
  type SswInsuranceWorker,
  type SswSortKey,
  SSW_TODO_CANCELED_STATUS,
  groupPermitApplications,
  needsSswPermitCheck,
  sswPermitInfo,
  type SswPermitApplication,
} from "@/lib/ssw-insurance";
import {
  confirmSswJoinStatus,
  ensureSswTodo,
  listSswCerts,
  listSswInsuranceSales,
  listSswInsuranceWorkers,
  setSalesInsuranceJoined,
  updateSswInsurance,
  type SswCertRow,
  type SswInsurancePatch,
  type SswSalesRow,
  listSswPermitApplications,
} from "@/lib/supabase/queries/ssw-insurance";
import {
  isSswCancelTodoFinished,
  sswCancelOrgName,
  sswCancelRowKey,
  sswOrgCancelRow,
  type SswCancelRow,
  type SswOrgCancel,
} from "@/lib/ssw-org-cancel";
import {
  SSW_ORG_CANCEL_MIGRATION,
  deleteSswOrgCancel,
  linkSswOrgCancelTodo,
  listSswOrgCancels,
  updateSswOrgCancel,
} from "@/lib/supabase/queries/ssw-org-cancels";
import { SswApplyCheck } from "./SswApplyCheck";
import { SswBurdenSettings } from "./SswBurdenSettings";
import {
  SswCancelTable,
  SswJoinTable,
  SswResultTable,
  SswTabBar,
  isSswApplying,
  type SswRefundEntry,
  type SswTabKey,
} from "./SswTables";
import { EMPTY_ORG_CANCEL_DRAFT, SswOrgCancelForm, type SswOrgCancelDraft } from "./SswOrgCancelForm";
import { SswRefundTable, type SswRefundRow } from "./SswRefundTable";
import {
  deleteSswCert,
  getSswCertPreviewUrl,
  registerSswCert,
} from "./actions";
import type { Organization } from "@/types/db";

const MIGRATION = "0139_ssw_insurance.sql";
const REFUND_MIGRATION = "0225_ssw_insurance_refund_paid_on.sql";

const INPUT =
  "min-h-[38px] rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

const ROW_BTN =
  "rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-brand hover:border-brand disabled:opacity-50";

// 特定技能総合保険の管理画面（TODO ＞ 特定技能総合保険）。
// 未加入・期限切れ・退職（解約）を仕分けして、加入手続き・解約手続きのTODOを作り、
// 加入したら被保険者証明書を貼り付けて番号と有効期限を記録する。
// 外国人負担で加入の希望をまだ確かめていない人は加入手続きに出さず、「外国人負担（意思確認）」のタブに出す。
// ただし加入手続きのTODOを作ってある人（加入すると決めて手続きを始めた人）は加入手続きに出す
const isWillCheckOnly = (r: SswInsuranceRow) => r.state === "willCheck" && !(r.todos.join && !r.todos.join.done);

export function SswInsuranceClient({ canEdit }: { canEdit: boolean }) {
  const [workers, setWorkers] = useState<SswInsuranceWorker[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [todos, setTodos] = useState<TodoRow[]>([]);
  const [options, setOptions] = useState<TodoStatusOption[]>([]);
  // 保険No.（特定技能総合保険の売上）。請求した番号と、加入したかの記録を出す
  const [sales, setSales] = useState<SswSalesRow[]>([]);
  // 所属機関ごとの解約の記録（0253）。null は未適用などで読めなかった
  const [orgCancels, setOrgCancels] = useState<SswOrgCancel[] | null>(null);
  // 所属機関を指定した解約の入力枠（null は閉じている）
  const [draft, setDraft] = useState<SswOrgCancelDraft | null>(null);
  // 入管申請の記録（特定技能1号の許可が下りているかを見る）。null は読めなかった
  const [permitApps, setPermitApps] = useState<SswPermitApplication[] | null>(null);
  const [showPending, setShowPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [orgFilter, setOrgFilter] = useState("");
  // 氏名でも探せるようにする（所属機関名の欄に人の名前を入れても出てこないため）
  const [nameFilter, setNameFilter] = useState("");
  // 加入できるのは特定技能1号の人だけなので、既定では特定技能1号の人だけを出す
  const [onlySsw, setOnlySsw] = useState(true);
  const [sort, setSort] = useState<SswSortKey>("expiry");
  const [openId, setOpenId] = useState<string | null>(null);
  const [tab, setTab] = useState<SswTabKey>("join");
  const today = todayStr();

  // 画面に出す4つ（外国人・所属機関・TODO・TODOの経過の選択肢）をまとめて取る
  const fetchAll = () => {
    const supabase = createClient();
    return Promise.all([
      listSswInsuranceWorkers(supabase),
      listOrganizations(supabase),
      listTodos(supabase),
      listTodoStatusOptions(supabase),
      listSswInsuranceSales(supabase),
      // 特定技能1号の許可が下りているか（読めなくても一覧は出す。そのときは許可で絞らない）
      listSswPermitApplications(supabase).catch(() => null),
      listSswOrgCancels(supabase).catch(() => null),
    ]);
  };

  const reload = useCallback(async () => {
    const [ws, os, ts, opts, sl, pa, oc] = await fetchAll();
    setWorkers(ws);
    setOrgs(os);
    setTodos(ts);
    setOptions(opts);
    setSales(sl);
    setPermitApps(pa);
    setOrgCancels(oc);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then(([ws, os, ts, opts, sl, pa, oc]) => {
        if (cancelled) return;
        setWorkers(ws);
        setOrgs(os);
        setTodos(ts);
        setOptions(opts);
        setSales(sl);
        setPermitApps(pa);
        setOrgCancels(oc);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(dbErrorMessage(err, MIGRATION, "読み込みに失敗しました"));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 所属機関ID → 機関名と特定技能総合保険の負担区分（'' / 会社負担 / 外国人負担）
  const orgBurden = useMemo(
    () =>
      new Map(
        orgs.map((o) => [
          o.id,
          { name: o.name, burden: o.intake?.ssw_insurance_burden ?? "" },
        ]),
      ),
    [orgs],
  );

  const rowsAndPending = useMemo(() => {
    const todosByWorker = sswTodosByWorker(todos, options);
    // 未完了の解約手続きのTODOがある人は、在留資格が特定技能2号に変わっていても
    // （2号へ移行して支援委託が終わった人など）解約が済むまで一覧に残す
    const hasOpenCancel = (workerId: string) => {
      const cancel = todosByWorker.get(workerId)?.cancel;
      return !!cancel && !cancel.done;
    };
    const targets = onlySsw
      ? workers.filter((w) => isSswInsuranceTarget(w.residence_status) || hasOpenCancel(w.id))
      : workers;
    const built = buildSswInsuranceRows(targets, orgBurden, todosByWorker, today);
    if (!permitApps) return { rows: built, pending: [] as SswInsuranceRow[] };
    // 未加入・意思確認の人は、特定技能1号の許可（変更許可・更新許可）が下りた人だけを出す
    const byWorker = groupPermitApplications(permitApps);
    // 許可・審査中の所属機関名（申請の所属機関。申請の記録が無い許可は現在の所属機関）
    const orgNameOf = (id: string | null | undefined) => (id ? (orgBurden.get(id)?.name ?? "") : "");
    const withPermit = built.map((r) => {
      const info = sswPermitInfo(r.worker, byWorker.get(r.worker.id) ?? []);
      return {
        ...r,
        permit: {
          ...info,
          orgName: info.orgId ? orgNameOf(info.orgId) : r.orgName,
          reviewOrgName: info.reviewing ? orgNameOf(info.reviewing.orgId) || r.orgName : "",
        },
      };
    });
    const pending = withPermit.filter((r) => needsSswPermitCheck(r.state) && !r.permit.ok && !(r.todos.join && !r.todos.join.done));
    const pendingIds = new Set(pending.map((r) => r.worker.id));
    return { rows: withPermit.filter((r) => !pendingIds.has(r.worker.id)), pending };
  }, [workers, orgBurden, todos, options, onlySsw, today, permitApps]);
  const rows = rowsAndPending.rows;
  const permitPending = rowsAndPending.pending;

  const shown = useMemo(() => {
    let list = rows;
    if (orgFilter.trim()) {
      list = list.filter((r) => r.orgName && matchesOrganizationName({ name: r.orgName }, orgFilter));
    }
    if (nameFilter.trim()) {
      list = list.filter((r) => matchesWorkerName(r.worker, nameFilter));
    }
    return list;
  }, [rows, orgFilter, nameFilter]);

  // 所属機関名の検索候補（今の一覧に出ている機関だけ）
  const orgCandidates = useMemo(() => {
    const names = new Set<string>();
    for (const r of rows) if (r.orgName) names.add(r.orgName);
    return [...names].sort((a, b) => a.localeCompare(b, "ja")).map((name) => ({ id: name, name }));
  }, [rows]);

  // 意思確認の結果を保存する（加入する／加入しない）。
  // 加入しないときは、理由（備考）と、どの所属機関にいたときの判断かも残す
  const setWill = async (row: SswInsuranceRow, join: boolean, note?: string) => {
    setError(null);
    try {
      await updateSswInsurance(createClient(), row.worker.id, {
        ssw_insurance_self_join: join,
        ssw_insurance_declined: !join,
        ssw_insurance_declined_on: join ? null : today,
        ssw_insurance_declined_org_id: join ? null : row.worker.current_organization_id,
        ...(note === undefined ? {} : { ssw_insurance_note: note }),
      });
      // 加入しないと決めたら、残っている加入手続きのTODOを「キャンセル」にする
      // （未完了のTODOがあると「加入手続き中」として加入手続きに出続けるため）
      const joinTodo = row.todos.join;
      if (!join && joinTodo && !joinTodo.done) {
        await updateTodo(createClient(), joinTodo.id, { status: SSW_TODO_CANCELED_STATUS });
      }
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "保存に失敗しました"));
    }
  };

  // 加入手続きのTODOをキャンセルにする（保険の期限が残っている人）
  const cancelJoinTodo = async (row: SswInsuranceRow) => {
    const joinTodo = row.todos.join;
    if (!joinTodo || joinTodo.done) return;
    if (!window.confirm(`${row.worker.name}さんの加入手続きのTODOを「キャンセル」にします。よろしいですか？`)) return;
    await setTodoStatus(joinTodo.id, SSW_TODO_CANCELED_STATUS);
  };

  // 間違えて申込手続中にした人を、今回の申込から外す（被保険者証の番号・有効期限はそのまま残す）
  const withdrawJoin = async (row: SswInsuranceRow) => {
    const joinTodo = row.todos.join;
    const patch = sswWithdrawPatch(row.worker);
    if (
      !window.confirm(
        `${row.worker.name}さんを今回の申込から外します。\n\n・加入手続きのTODOを「キャンセル」にします\n・今回の受付番号・加入依頼日・保険始期${"ssw_insurance_paid_on" in patch ? "・振込日" : ""}を消します\n・被保険者証の番号と有効期限は残ります\n\n保険会社への申込は取り消されません。申込サイトで申込済みなら、別に連絡してください。よろしいですか？`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const supabase = createClient();
      await updateSswInsurance(supabase, row.worker.id, patch);
      if (joinTodo && !joinTodo.done) await updateTodo(supabase, joinTodo.id, { status: SSW_TODO_CANCELED_STATUS });
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, "0216_ssw_todo_canceled_status.sql", "申込から外せませんでした"));
    }
  };

  // まだ申し込んでいないのに②に出ている人を、①（加入の申込に入れる内容）に戻す
  const backToJoin = async (row: SswInsuranceRow) => {
    const joinTodo = row.todos.join;
    if (!joinTodo) return;
    const requested = hasSswRequestRecord(row.worker);
    if (
      !window.confirm(
        `${row.worker.name}さんを①「加入の申込に入れる内容」に戻します。加入手続きのTODO（いまは「${joinTodo.status}」）を「未着手」にします。${
          requested
            ? `\n\n受付番号・加入依頼日（${row.worker.ssw_insurance_request_no || "番号なし"}）は消えます。申込サイトでもう申し込んでいる人は、戻すと二重に申し込むおそれがあります。`
            : ""
        }\n\nまだ申し込んでいませんか？`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const supabase = createClient();
      if (requested) {
        await updateSswInsurance(supabase, row.worker.id, {
          ssw_insurance_request_no: "",
          ssw_insurance_requested_on: null,
        });
      }
      await updateTodo(supabase, joinTodo.id, { status: "未着手" });
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "①に戻せませんでした"));
    }
  };

  // 加入手続き・解約手続きのTODOを作る
  const makeTodo = async (workerId: string, title: string) => {
    setError(null);
    try {
      await ensureSswTodo(
        createClient(),
        workerId,
        title as typeof SSW_JOIN_TODO_TITLE | typeof SSW_CANCEL_TODO_TITLE,
      );
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "TODOの作成に失敗しました"));
    }
  };

  const salesByWorker = useMemo(() => sswSalesByWorker(sales), [sales]);

  // 保険No.（売上）に「保険に加入した」記録を付ける・取り消す
  const setJoined = async (salesEntryId: string, joined: boolean) => {
    setError(null);
    try {
      await setSalesInsuranceJoined(createClient(), salesEntryId, joined ? today : null);
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, "0142_sales_entry_insurance_joined.sql", "保存に失敗しました"));
    }
  };

  // 保険売上No.を保存する（請求書作成の名簿の保険No.と同じ売上明細）。
  // 売上がまだ無い人は、番号だけの明細をここで作る（請求書作成の名簿にもそのまま出る）
  const saveSalesNo = async (row: SswInsuranceRow, value: string, entryId: string) => {
    setError(null);
    try {
      const supabase = createClient();
      if (entryId) {
        await setSalesEntryFreeeNo(supabase, entryId, value);
      } else {
        await createSalesNoEntry(supabase, {
          workerId: row.worker.id,
          organizationId: row.worker.current_organization_id || null,
          kind: "保険",
          itemName: "特定技能総合保険",
          description: `${row.worker.name}さん　特定技能総合保険`,
          freeeNo: value,
          registeredOn: today,
        });
      }
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, "0142_sales_entry_insurance_joined.sql", "保険売上No.の保存に失敗しました"));
      throw err; // セル側で「未保存」と出し、入力した番号を消さないため
    }
  };

  // TODOの経過（未着手／申込手続中／完了）を変える
  const setTodoStatus = async (todoId: string, status: string) => {
    setError(null);
    try {
      const target = todos.find((t) => t.id === todoId);
      if (target && !(await confirmSswJoinStatus(createClient(), target, status))) return;
      await updateTodo(createClient(), todoId, { status });
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "経過の保存に失敗しました"));
    }
  };

  const statusOptions = useMemo(
    () => options.filter((o) => o.kind === SSW_INSURANCE_TODO_KIND),
    [options],
  );
  // 進行中の言い方は加入（申込手続中）と解約（解約書類郵送済み）で違うので、表ごとに選択肢を分ける
  const joinStatusOptions = useMemo(() => sswStatusOptionsFor("join", options), [options]);
  const cancelStatusOptions = useMemo(() => sswStatusOptionsFor("cancel", options), [options]);

  // 所属機関ごとの解約の行（解約手続きの表に出す形）。すべての件
  const orgCancelRows = useMemo<SswCancelRow[]>(() => {
    const byId = new Map(workers.map((w) => [w.id, w]));
    return (orgCancels ?? []).flatMap((rec) => {
      const w = byId.get(rec.worker_id);
      if (!w) return [];
      const t = todos.find((x) => x.id === rec.todo_id && !x.deleted_at);
      return [sswOrgCancelRow(rec, w, t && sswTodoRefOf(t, options))];
    });
  }, [orgCancels, workers, todos, options]);
  // 解約手続きの対象の行。同じ人が所属機関ごとに出るので sswCancelRowKey で区別する
  const cancelRowOf = (key: string): SswCancelRow | undefined =>
    orgCancelRows.find((r) => r.orgCancel?.id === key) ?? rows.find((r) => r.worker.id === key);

  // 解約の行に保険の内容（郵送・返戻金）を保存する。所属機関ごとの記録ならその記録、それ以外は外国人情報
  const saveCancelPatch = async (key: string, patch: SswInsurancePatch) => {
    const supabase = createClient();
    if (!orgCancelRows.some((r) => r.orgCancel?.id === key)) return updateSswInsurance(supabase, key, patch);
    await updateSswOrgCancel(supabase, key, {
      ...("ssw_insurance_cancel_mailed_on" in patch ? { mailed_on: patch.ssw_insurance_cancel_mailed_on } : {}),
      ...("ssw_insurance_cancel_tracking_no" in patch ? { tracking_no: patch.ssw_insurance_cancel_tracking_no } : {}),
      ...("ssw_insurance_refund_amount" in patch ? { refund_amount: patch.ssw_insurance_refund_amount } : {}),
      ...("ssw_insurance_refund_paid_on" in patch ? { refund_paid_on: patch.ssw_insurance_refund_paid_on } : {}),
      ...("ssw_insurance_refund_sales_no" in patch ? { refund_sales_no: patch.ssw_insurance_refund_sales_no } : {}),
    });
  };
  // 解約手続きのTODO（無ければ作る）
  const ensureCancelTodo = async (row: SswCancelRow): Promise<string | undefined> => {
    if (row.todos.cancel) return row.todos.cancel.id;
    const supabase = createClient();
    if (row.orgCancel) return linkSswOrgCancelTodo(supabase, row.orgCancel);
    return (await ensureSswTodo(supabase, row.worker.id, SSW_CANCEL_TODO_TITLE)).row?.id;
  };
  const makeCancelTodo = async (row: SswCancelRow) => {
    setError(null);
    try {
      await ensureCancelTodo(row);
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "TODOの作成に失敗しました"));
    }
  };
  // 所属機関ごとの解約の記録を消す（間違えて追加したとき）。TODOは「キャンセル」にする
  const removeOrgCancel = async (row: SswCancelRow) => {
    if (!row.orgCancel) return;
    if (
      !window.confirm(
        `${row.worker.name}さんの「${row.orgName}」の解約の記録（${row.orgCancel.cert_no}）を消します。解約手続きのTODOは「キャンセル」になります。よろしいですか？`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const supabase = createClient();
      if (row.todos.cancel && !row.todos.cancel.done) {
        await updateTodo(supabase, row.todos.cancel.id, { status: SSW_TODO_CANCELED_STATUS });
      }
      await deleteSswOrgCancel(supabase, row.orgCancel.id);
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, SSW_ORG_CANCEL_MIGRATION, "記録を消せませんでした"));
    }
  };
  const openDraft = (next: SswOrgCancelDraft) => {
    setTab("cancel");
    setDraft(next);
  };

  // 解約の届出書を出力した人の解約手続きのTODOを「解約書類郵送済み」にする（TODOが無ければ作る）
  const markCancelMailed = async (workerIds: string[]) => {
    setError(null);
    try {
      const supabase = createClient();
      for (const workerId of workerIds) {
        const row = cancelRowOf(workerId);
        if (!row || row.todos.cancel?.done) continue; // すでに完了（解約済み）の人は戻さない
        const todoId = await ensureCancelTodo(row);
        if (!todoId) continue;
        await updateTodo(supabase, todoId, { status: SSW_CANCEL_MAILED_STATUS });
      }
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, SSW_CANCEL_MAILED_MIGRATION, "経過を「解約書類郵送済み」にできませんでした"));
    }
  };

  // 届出書を出した人の投函日・追跡番号をまとめて保存する
  const saveCancelMailing = async (workerIds: string[], mailedOn: string | null, trackingNo: string) => {
    setError(null);
    try {
      for (const workerId of workerIds) {
        await saveCancelPatch(workerId, {
          ssw_insurance_cancel_mailed_on: mailedOn,
          ssw_insurance_cancel_tracking_no: trackingNo,
        });
      }
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, "0147_ssw_insurance_cancel.sql", "投函日・追跡番号の保存に失敗しました"));
      throw err;
    }
  };

  // すでに解約の手続きが済んでいる人: 解約手続きのTODOを（無ければ作って）完了にし、一覧から外す
  const completeCancelTodos = async (targets: SswCancelRow[]) => {
    const supabase = createClient();
    const doneName = statusOptions.find((o) => o.stage === "完了")?.name ?? "完了";
    for (const row of targets) {
      if (isSswCancelTodoFinished(row.todos.cancel)) continue;
      const todoId = await ensureCancelTodo(row);
      if (!todoId) throw new Error(`${row.worker.name}さんの解約手続きのTODOを作れませんでした`);
      await updateTodo(supabase, todoId, { status: doneName });
    }
  };
  const markCancelled = async (row: SswCancelRow) => {
    if (!window.confirm(`${row.worker.name}さんの特定技能総合保険（${row.orgName}）を「解約済み」にします。よろしいですか？（解約手続きのTODOが完了になり、この一覧から外れます）`)) return;
    setError(null);
    try {
      await completeCancelTodos([row]);
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "解約済みの保存に失敗しました"));
    }
  };

  // 中途解約返戻金明細の返戻金（1人ずつ）と振込日をまとめて保存する。markDone なら解約済みにもする
  const saveRefunds = async (entries: SswRefundEntry[], paidOn: string | null, markDone: boolean) => {
    setError(null);
    try {
      for (const e of entries) {
        await saveCancelPatch(e.workerId, {
          ssw_insurance_refund_amount: e.amount,
          ssw_insurance_refund_paid_on: paidOn,
        });
      }
      if (markDone) {
        const ids = new Set(entries.map((e) => e.workerId));
        await completeCancelTodos([...rows, ...orgCancelRows].filter((r) => ids.has(sswCancelRowKey(r))));
      }
      await reload();
    } catch (err) {
      setError(dbErrorMessage(err, REFUND_MIGRATION, "返戻金の保存に失敗しました"));
      throw err;
    }
  };

  // 解約済み・返戻金の表で1人ぶんを保存する（読み直さずに手元の一覧だけ直す）
  const saveRefundField = async (workerId: string, patch: SswInsurancePatch) => {
    setError(null);
    try {
      await saveCancelPatch(workerId, patch);
      if (orgCancelRows.some((r) => r.orgCancel?.id === workerId)) return await reload();
      setWorkers((prev) => prev.map((w) => (w.id === workerId ? { ...w, ...patch } : w)));
    } catch (err) {
      setError(dbErrorMessage(err, REFUND_MIGRATION, "返戻金の保存に失敗しました"));
    }
  };

  // 対応が必要な人（期限切れ・退職の解約・まもなく期限・未加入・意思確認）
  const actionRows = useMemo(
    () => sortSswRows(shown.filter(isSswActionRow), sort),
    [shown, sort],
  );

  // 加入手続きが「申込手続中」の人（申込内容の添削で、申込もれを見つけるのに使う）
  const applyingRows = useMemo(
    () =>
      actionRows.filter((r) => sswTaskOf(r) === "join" && isSswApplying(r)),
    [actionRows],
  );

  const joinRows = useMemo(
    () => actionRows.filter((r) => sswTaskOf(r) === "join" && !isWillCheckOnly(r)),
    [actionRows],
  );
  // 保険の期限が残っているのに加入手続きのTODOがある人（①には出さない）
  const heldRows = useMemo(() => shown.filter((r) => isSswJoinHeld(r, today)), [shown, today]);
  const willCheckRows = useMemo(() => actionRows.filter(isWillCheckOnly), [actionRows]);
  const matchesFilters = useCallback(
    (r: { worker: SswInsuranceWorker; orgName: string }) =>
      (!orgFilter.trim() || (!!r.orgName && matchesOrganizationName({ name: r.orgName }, orgFilter))) &&
      (!nameFilter.trim() || matchesWorkerName(r.worker, nameFilter)),
    [orgFilter, nameFilter],
  );
  // 解約手続き: 1人1件の記録（所属機関は退職した所属機関）と、所属機関ごとの記録
  const cancelRows = useMemo<SswCancelRow[]>(
    () => [
      ...orgCancelRows.filter((r) => !isSswCancelTodoFinished(r.todos.cancel)).filter(matchesFilters),
      ...sortSswRows(
        rows
          .filter((r) => sswTaskOf(r) === "cancel" && isSswActionRow(r))
          .map((r) => ({ ...r, orgName: sswCancelOrgName(r.worker, r.orgName) }))
          .filter(matchesFilters),
        sort,
      ),
    ],
    [rows, orgCancelRows, matchesFilters, sort],
  );
  // これから加入する人のうち、前の所属機関の保険の解約がまだの人（①の上で知らせる）
  const joinWithOpenCancel = useMemo(() => {
    const open = orgCancelRows.filter((r) => !isSswCancelTodoFinished(r.todos.cancel));
    return joinRows.flatMap((j) => open.filter((o) => o.worker.id === j.worker.id));
  }, [joinRows, orgCancelRows]);
  // 解約済み・返戻金（解約手続きのTODOが完了した人と、返戻金・振込日を入れた人）。
  // 退職して在留資格が変わった人も出すので、特定技能1号での絞り込みはしない
  const refundRows = useMemo<SswRefundRow[]>(() => {
    const todosByWorker = sswTodosByWorker(todos, options);
    const byOrg: SswRefundRow[] = orgCancelRows.map((r) => ({
      worker: r.worker,
      orgName: r.orgName,
      cancelDone: isSswCancelTodoFinished(r.todos.cancel),
      orgCancel: r.orgCancel,
    }));
    return workers
      .map((w): SswRefundRow => {
        const cancel = todosByWorker.get(w.id)?.cancel;
        const current = w.current_organization_id ? (orgBurden.get(w.current_organization_id)?.name ?? "") : "";
        return {
          worker: w,
          orgName: sswCancelOrgName(w, current),
          cancelDone: isSswCancelTodoFinished(cancel),
          todoId: cancel?.id,
        };
      })
      .concat(byOrg)
      .filter((r) => isSswRefundRecord(r.worker, r.cancelDone))
      .filter(matchesFilters)
      .sort((a, b) => compareSswRefundRecords(a.worker, b.worker));
  }, [workers, todos, options, orgBurden, orgCancelRows, matchesFilters]);
  const tabCounts = useMemo(
    () => ({
      join: joinRows.length,
      cancel: cancelRows.length,
      refund: refundRows.length,
      willCheck: willCheckRows.length,
      active: shown.filter((r) => r.state === "active").length,
      declined: shown.filter((r) => r.state === "declined").length,
    }),
    [joinRows, cancelRows, refundRows, willCheckRows, shown],
  );
  const toggleOpen = (workerId: string) => setOpenId(openId === workerId ? null : workerId);

  // 所属機関ごとの解約の詳細（内容を直す・消す）
  const renderOrgCancel = (row: SswCancelRow) => {
    const rec = row.orgCancel;
    if (!rec) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>
          {rec.org_name}・{rec.cert_no}・{slashDate(rec.start_on) || "始期なし"}〜{slashDate(rec.expiry_on)}
          {rec.note && <span className="ml-1 text-muted">（{rec.note}）</span>}
        </span>
        {canEdit && (
          <>
            <button
              type="button"
              className={ROW_BTN}
              onClick={() =>
                openDraft({
                  record: rec,
                  workerId: rec.worker_id,
                  orgName: rec.org_name,
                  certNo: rec.cert_no,
                  startOn: rec.start_on ?? "",
                  expiryOn: rec.expiry_on ?? "",
                  leavingOn: rec.leaving_on ?? "",
                })
              }
            >
              内容を直す
            </button>
            <button type="button" className={ROW_BTN} onClick={() => void removeOrgCancel(row)}>
              記録を消す
            </button>
          </>
        )}
      </div>
    );
  };

  const renderRow = (row: SswInsuranceRow) => (
    <SswWorkerRow
      key={row.worker.id}
      row={row}
      canEdit={canEdit}
      today={today}
      statusOptions={sswTaskOf(row) === "cancel" ? cancelStatusOptions : joinStatusOptions}
      open={openId === row.worker.id}
      onToggle={() => setOpenId(openId === row.worker.id ? null : row.worker.id)}
      onWill={(join, note) => void setWill(row, join, note)}
      onMakeTodo={(title) => void makeTodo(row.worker.id, title)}
      onTodoStatus={(todoId, status) => void setTodoStatus(todoId, status)}
      onCancelled={() => void markCancelled(row)}
      sales={salesByWorker.get(row.worker.id) ?? []}
      onJoined={(salesEntryId, joined) => void setJoined(salesEntryId, joined)}
      onSaved={() => void reload()}
      onError={setError}
    />
  );

  return (
    <div className="space-y-4 p-4">
      <p className="flex items-start gap-1.5 rounded-xl border border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" />
        特定技能総合保険の加入状況をまとめた画面です。未加入・期限切れの人に「加入手続き」のTODO、退職した人に「解約手続き」のTODOを作れます（TODO一覧の「特定技能総合保険」にも入ります）。「加入手続き」タブでは、①の表で振込日を入れてチェックした人を申込用のファイル（エクセル）に出力し、加入したら②の表に受付番号・保険期間・被保険者証・請求書のリンクを登録します。
      </p>

      {error && (
        <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}

      <Card className="flex flex-wrap items-center gap-3 p-3">
        <label className="flex min-w-[14rem] flex-1 items-center gap-1.5 text-sm">
          🔍
          <input
            value={nameFilter}
            onChange={(e) => setNameFilter(e.target.value)}
            placeholder="外国人の氏名で検索（ふりがなでも探せます）"
            aria-label="外国人の氏名で検索"
            className="min-h-[38px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none"
          />
        </label>
        <div className="min-w-[16rem] flex-1">
          <NameSearchBox
            candidates={orgCandidates}
            value={orgFilter}
            onChange={setOrgFilter}
            placeholder="所属機関名で絞り込み（「BASE」などでも探せます）"
            suggest={organizationSuggestions}
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
          並び替え
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SswSortKey)}
            className={INPUT}
          >
            {SSW_SORTS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
          <input
            type="checkbox"
            checked={onlySsw}
            onChange={(e) => setOnlySsw(e.target.checked)}
            className="h-4 w-4"
          />
          特定技能1号の人だけ表示
        </label>
      </Card>

      {/* 申込サイトの内容と、申込手続中の人を突き合わせる（添削） */}
      {!loading && (
        <SswApplyCheck
          rows={shown}
          expected={applyingRows}
          orgNames={orgs.map((o) => o.name)}
        />
      )}

      {/* 所属機関ごとの負担区分（会社負担／外国人負担）をここから決められる */}
      {!loading && (
        <SswBurdenSettings
          orgs={orgs}
          canEdit={canEdit}
          onSaved={() => void reload()}
          onError={setError}
        />
      )}

      {loading ? (
        <Card className="p-6 text-center text-sm text-muted">読み込み中…</Card>
      ) : (
        <>
          {/* 加入手続き・解約手続き・加入中・加入しないをタブで切り替える（解約が下に埋もれないように） */}
          <SswTabBar tab={tab} counts={tabCounts} onChange={setTab} />

          {tab === "join" && (
            <>
              {/* 特定技能1号の許可（変更許可・更新許可）がまだの人は①に出さない。だれを外したかは開いて確認できる */}
              {permitPending.length > 0 && (
                <div className="mb-2 rounded-xl border border-border bg-background p-2.5 text-xs">
                  <button type="button" onClick={() => setShowPending((v) => !v)} className="font-bold text-brand">
                    {showPending ? "▼" : "▶"} 特定技能1号の許可がまだの人 {permitPending.length}名は①に出していません
                  </button>
                  <p className="mt-0.5 text-[11px] text-muted">
                    ①には、特定技能1号への在留資格の変更許可か、特定技能1号の更新許可が下りた人だけを出します（入管申請の記録の許可で判定）。
                  </p>
                  {showPending && (
                    <ul className="mt-1.5 space-y-0.5">
                      {permitPending.map((r) => (
                        <li key={r.worker.id}>
                          <a href={`/workers/${r.worker.id}`} className="font-bold text-brand hover:underline">
                            {r.worker.name}
                          </a>
                          <span className="ml-1 text-muted">
                            {r.permit?.reviewing
                              ? `審査中（${r.permit.reviewOrgName || "所属機関の登録なし"}${r.permit.reviewing.appliedOn ? `・申請 ${r.permit.reviewing.appliedOn.replace(/-/g, "/")}` : ""}）`
                              : `${r.orgName ? `${r.orgName}・` : ""}${r.permit?.reason ?? ""}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {/* 保険の期限が残っている人は、加入手続きのTODOがあっても①に出さない（二重加入を防ぐ） */}
              {heldRows.length > 0 && (
                <div className="mb-2 rounded-xl border border-status-notice-fg/40 bg-status-notice-bg p-2.5 text-xs">
                  <p className="font-bold text-status-notice-fg">
                    保険の期限が残っているため、①に出していない人 {heldRows.length}名
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    加入手続きのTODOがありますが、申し込むと二重加入になります。要らないTODOはキャンセルしてください。期限の1か月前になると①に出ます。
                    解約済みなどで今は加入していない人は、外国人詳細の有効期限を空にすると①に出ます。
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {heldRows.map((r) => (
                      <li key={r.worker.id} className="flex flex-wrap items-center gap-2">
                        <Link href={`/workers/${r.worker.id}`} className="font-bold text-brand hover:underline">
                          {r.worker.name}
                        </Link>
                        <span className="text-muted">
                          {r.orgName}・期限 {slashDate(r.worker.ssw_insurance_expiry_date)}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => void cancelJoinTodo(r)}
                            className="rounded-lg border border-border bg-surface px-2 py-0.5 text-[11px] font-bold text-brand hover:border-brand"
                          >
                            TODOをキャンセルする
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {joinWithOpenCancel.length > 0 && (
                <div className="mb-2 rounded-xl border border-status-notice-fg/40 bg-status-notice-bg p-2.5 text-xs">
                  <p className="font-bold text-status-notice-fg">前の所属機関の保険の解約がまだ終わっていない人 {joinWithOpenCancel.length}名</p>
                  <ul className="mt-1 space-y-0.5">
                    {joinWithOpenCancel.map((r) => (
                      <li key={sswCancelRowKey(r)}>
                        <b>{r.worker.name}</b>：{r.orgName}（{slashDate(r.worker.ssw_insurance_expiry_date)}まで）
                        {r.todos.cancel ? ` 解約手続きは「${r.todos.cancel.status}」` : " 解約手続きのTODOなし"}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {/* ①はこれから申込が必要な人だけ。すでに申込手続中の人は②（結果の登録）にだけ出す */}
              <SswJoinTable
                rows={joinRows.filter((r) => !isSswApplying(r))}
                today={today}
                canEdit={canEdit}
                statusOptions={joinStatusOptions}
                openId={openId}
                onToggle={toggleOpen}
                renderDetail={renderRow}
                onMakeTodo={(workerId, title) => void makeTodo(workerId, title)}
                onTodoStatus={(todoId, status) => void setTodoStatus(todoId, status)}
                onSaved={() => void reload()}
                onError={setError}
                salesByWorker={salesByWorker}
                onSaveSalesNo={saveSalesNo}
              />
              <SswResultTable
                rows={joinRows.filter(isSswApplying)}
                today={today}
                canEdit={canEdit}
                onWithdraw={withdrawJoin}
                onBack={backToJoin}
                onSaved={() => void reload()}
                onError={setError}
              />
            </>
          )}

          {tab === "cancel" && orgCancels === null && (
            <p className="rounded-lg bg-status-notice-bg px-3 py-2 text-xs text-status-notice-fg">
              所属機関ごとの解約の記録を読み込めませんでした。マイグレーション（データベースの準備）{SSW_ORG_CANCEL_MIGRATION} を適用してください。
            </p>
          )}
          {tab === "cancel" && draft && (
            <SswOrgCancelForm
              key={`${draft.record?.id ?? ""}-${draft.workerId}`}
              draft={draft}
              workers={workers}
              orgNames={orgs.map((o) => o.name)}
              today={today}
              onSaved={() => {
                setDraft(null);
                void reload();
              }}
              onClose={() => setDraft(null)}
            />
          )}
          {tab === "cancel" && (
            <SswCancelTable
              rows={cancelRows}
              canEdit={canEdit}
              statusOptions={cancelStatusOptions}
              openId={openId}
              onToggle={toggleOpen}
              renderDetail={(row) => (row.orgCancel ? renderOrgCancel(row) : renderRow(row))}
              onMakeTodo={(row) => void makeCancelTodo(row)}
              onAdd={() => openDraft(EMPTY_ORG_CANCEL_DRAFT)}
              onSplit={(row) =>
                openDraft({
                  workerId: row.worker.id,
                  orgName: row.orgName,
                  certNo: row.worker.ssw_insurance_no,
                  startOn: row.worker.ssw_insurance_start_on ?? "",
                  expiryOn: row.worker.ssw_insurance_expiry_date ?? "",
                  leavingOn: row.worker.leaving_on ?? "",
                  moveFrom: row.worker,
                  ...(row.todos.cancel ? { reuse: { todoId: row.todos.cancel.id } } : {}),
                })
              }
              onTodoStatus={(todoId, status) => void setTodoStatus(todoId, status)}
              onCancelled={(row) => void markCancelled(row)}
              onExported={markCancelMailed}
              onSaveMailing={saveCancelMailing}
              onSaveRefunds={saveRefunds}
              today={today}
              onError={setError}
            />
          )}

          {tab === "refund" && <SswRefundTable rows={refundRows} canEdit={canEdit} onSave={saveRefundField} onReopen={(r) =>
                openDraft({
                  ...EMPTY_ORG_CANCEL_DRAFT,
                  workerId: r.worker.id,
                  orgName: r.orgName,
                  leavingOn: r.worker.leaving_on ?? "",
                  ...(r.todoId ? { reuse: { todoId: r.todoId, status: "未着手" } } : {}),
                })
              } />}

          {/* 対応が要らない人（加入中・加入しない）と、外国人負担で意思確認がまだの人はカードで出す */}
          {SSW_SECTIONS.filter(
            (section) =>
              (tab === "active" || tab === "declined" || tab === "willCheck") && section.key === tab,
          ).map((section) => {
            const list = section.key === "willCheck" ? willCheckRows : shown.filter((r) => r.state === section.key);
            return (
              <Card key={section.key} className="p-4">
                <p className="text-sm font-bold">
                  {section.title}（{list.length}件）
                </p>
                <p className="mt-1 mb-3 text-[11px] leading-relaxed text-muted">{section.lead}</p>
                {list.length === 0 ? (
                  <p className="rounded-xl border border-border bg-background p-4 text-center text-[11px] text-muted">
                    該当する人はいません。
                  </p>
                ) : (
                  <div className="space-y-2">{list.map(renderRow)}</div>
                )}
              </Card>
            );
          })}
        </>
      )}

      {!loading && shown.length === 0 && !(tab === "cancel" && cancelRows.length > 0) && !(tab === "refund" && refundRows.length > 0) && (
        <Card className="p-6 text-center text-sm text-muted">
          該当する人はいません。
          {onlySsw && (
            <span className="mt-1 block text-[11px]">
              在留資格が特定技能1号で登録されていない人（特定活動（特定技能1号以降準備）・特定技能2号など）は出ません。「特定技能1号の人だけ表示」のチェックを外すと出てくることがあります。
            </span>
          )}
        </Card>
      )}
    </div>
  );
}

// 一覧の1行（氏名・所属機関・負担区分・有効期限とボタン）
function SswWorkerRow({
  row,
  canEdit,
  today,
  statusOptions,
  open,
  sales,
  onToggle,
  onJoined,
  onWill,
  onMakeTodo,
  onTodoStatus,
  onCancelled,
  onSaved,
  onError,
}: {
  row: SswInsuranceRow;
  canEdit: boolean;
  today: string;
  statusOptions: TodoStatusOption[];
  open: boolean;
  sales: SswSalesRow[]; // この人の保険No.（売上）
  onToggle: () => void;
  onJoined: (salesEntryId: string, joined: boolean) => void;
  onWill: (join: boolean, note?: string) => void;
  onMakeTodo: (title: string) => void;
  onTodoStatus: (todoId: string, status: string) => void;
  onCancelled: () => void; // 解約済みにする（退職の解約手続きの行だけ）
  onSaved: () => void;
  onError: (message: string | null) => void;
}) {
  const w = row.worker;
  const expiry = w.ssw_insurance_expiry_date;
  const cancelRow = row.state === "cancel";
  // 「加入しない」を押したときに出す、理由（備考）の入力欄
  const [declining, setDeclining] = useState(false);
  const [declineReason, setDeclineReason] = useState<string>(SSW_DECLINE_REASONS[0]);
  const [declineOther, setDeclineOther] = useState("");
  // 加入しないを選べる行（未加入・意思確認・期限切れ・まもなく期限・加入手続き中）。
  // 退職の解約手続きと、加入中の人には出さない。
  // 加入手続き中（TODOが残っている）の人も、加入しないを押すとTODOを完了にして加入手続きから外す
  const canDecline =
    row.state === "notJoined" ||
    row.state === "willCheck" ||
    row.state === "expired" ||
    row.state === "soon" ||
    row.state === "renew";
  const todo = cancelRow ? row.todos.cancel : row.todos.join;
  const todoTitle = cancelRow ? SSW_CANCEL_TODO_TITLE : SSW_JOIN_TODO_TITLE;

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="flex flex-wrap items-center gap-1.5">
            <Link href={`/workers/${w.id}`} className="text-sm font-bold text-brand hover:underline">
              {w.name}
            </Link>
            {/* 保険会社の申込画面などに貼れるよう、氏名をコピーできる */}
            <CopyButton value={w.name} label={`${w.name}の氏名をコピー`} size={13} className="inline-flex" />
            {/* 2列にすると欄の見出しが無くなるので、区分を行に付ける */}
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                row.state === "expired" || row.state === "cancel"
                  ? "bg-seal/10 text-seal"
                  : "bg-background text-muted"
              }`}
            >
              {SSW_STATE_LABELS[row.state]}
            </span>
          </span>
          <p className="mt-0.5 text-[11px] text-muted">
            {w.kana && <span className="mr-2">{w.kana}</span>}
            {w.nationality && <span className="mr-2">{w.nationality}</span>}
            {(() => {
              // 在留資格（加入の対象は特定技能1号。1号でない人は赤で出す）
              const rs = sswResidenceStatusLabel(w.residence_status);
              return (
                <span className={`mr-2 font-bold ${rs.is1go ? "text-status-applied-fg" : "text-seal"}`}>
                  {rs.is1go ? rs.text : `${rs.text}（1号ではありません）`}
                </span>
              );
            })()}
            {row.orgName || "所属機関 未設定"}
            {row.burden && <span className="ml-2">（{row.burden}）</span>}
          </p>
        </div>
        <div className="text-right text-[11px]">
          {expiry ? (
            <p className={row.state === "expired" ? "font-bold text-seal" : "text-muted"}>
              有効期限 {slashDate(expiry)}（{remainingLabel(expiry, today)}）
            </p>
          ) : (
            <p className="font-bold text-seal">未加入</p>
          )}
          {w.residence_permit_date && (
            <p className="text-muted">在留許可日 {slashDate(w.residence_permit_date)}</p>
          )}
          {/* 退職した人は退職日も出す（解約手続きの期限の目安になる） */}
          {w.leaving_on && (
            <p className={cancelRow ? "font-bold text-seal" : "text-muted"}>退職日 {slashDate(w.leaving_on)}</p>
          )}
          {w.ssw_insurance_no && <p className="text-muted">証明書番号 {w.ssw_insurance_no}</p>}
          {w.ssw_insurance_declined && w.ssw_insurance_declined_on && (
            <p className="text-muted">意思確認 {slashDate(w.ssw_insurance_declined_on)}</p>
          )}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {row.state === "willCheck" && canEdit && (
          <button type="button" className={ROW_BTN} onClick={() => onWill(true)}>
            本人が加入を希望
          </button>
        )}
        {canDecline && canEdit && !declining && (
          <button
            type="button"
            className={`${ROW_BTN} text-seal`}
            onClick={() => {
              // 外国人負担のときは理由が決まっているので、そのまま保存する
              const auto = sswAutoDeclineReason(row.burden);
              if (auto) {
                onWill(false, auto);
                return;
              }
              setDeclineReason(SSW_DECLINE_REASONS[0]);
              setDeclineOther("");
              setDeclining(true);
            }}
          >
            加入しない
            {sswAutoDeclineReason(row.burden) && "（外国人負担）"}
          </button>
        )}
        {/* 退職した人で、すでに解約の手続きが済んでいるとき */}
        {cancelRow && canEdit && (
          <button type="button" className={`${ROW_BTN} text-brand`} onClick={onCancelled}>
            <Check size={12} className="mr-1 inline" />
            解約済み
          </button>
        )}
        {row.state === "declined" && canEdit && (
          <button type="button" className={ROW_BTN} onClick={() => onWill(true)}>
            加入する（希望あり）に戻す
          </button>
        )}

        {row.state !== "declined" && row.state !== "active" && (
          todo && !needsNewSswJoinTodo(row) ? (
            <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <Link href="/todos" className="font-bold text-brand hover:underline">
                {displayTodoNo(todo.todo_no)}
              </Link>
              {todo.title}
              <select
                value={todo.status}
                disabled={!canEdit}
                onChange={(e) => onTodoStatus(todo.id, e.target.value)}
                className={`${INPUT} min-h-[32px] py-0 text-[11px]`}
                aria-label="進捗状況"
              >
                {/* 保存済みの経過が選択肢に無いときも表示できるようにしておく */}
                {statusOptions.some((o) => o.name === todo.status) ? null : (
                  <option value={todo.status}>{todo.status}</option>
                )}
                {statusOptions.map((o) => (
                  <option key={o.id} value={o.name}>
                    {o.name}
                  </option>
                ))}
              </select>
            </span>
          ) : (
            canEdit && (
              <button
                type="button"
                className={ROW_BTN}
                onClick={() => onMakeTodo(todoTitle)}
              >
                <Plus size={12} className="mr-1 inline" />
                {todoTitle}のTODOを作成
              </button>
            )
          )
        )}

        {row.state !== "declined" && (
          <button type="button" className={ROW_BTN} onClick={onToggle}>
            {open ? <ChevronDown size={12} className="mr-1 inline" /> : <ChevronRight size={12} className="mr-1 inline" />}
            加入の入力内容・被保険者証明書
          </button>
        )}
      </div>

      {/* 加入しない理由（備考）。何が理由で加入しないのかを残す */}
      {declining && (
        <div className="mt-2 rounded-xl border border-seal/40 bg-surface p-2.5">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-seal">加入しない理由（備考に残します）</span>
            <select
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              className={INPUT}
            >
              {SSW_DECLINE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r === "その他" ? "その他（テキスト入力）" : r}
                </option>
              ))}
            </select>
          </label>
          {declineReason === "その他" && (
            <label className="mt-2 flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted">
                理由（あとで見たときに分かるように書いてください）
              </span>
              <textarea
                value={declineOther}
                onChange={(e) => setDeclineOther(e.target.value)}
                rows={2}
                placeholder="例: 外国人負担のため本人に確認したところ、加入を希望しなかった（2026/09/07 電話）"
                className="min-h-[56px] rounded-xl border border-border bg-background px-3 py-2 text-sm focus:border-brand focus:outline-none"
              />
            </label>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={`${ROW_BTN} text-seal`}
              disabled={declineReason === "その他" && !declineOther.trim()}
              onClick={() => {
                onWill(false, sswDeclineNote(declineReason, declineOther));
                setDeclining(false);
              }}
            >
              加入しないで保存
            </button>
            <button type="button" className={ROW_BTN} onClick={() => setDeclining(false)}>
              やめる
            </button>
            <span className="text-[11px] text-muted">
              保存すると、この所属機関にいる間は保険のTODOに出なくなります（転職したらまた出ます）。
            </span>
          </div>
        </div>
      )}

      {/* 保険No.（請求した売上）と、その番号に対する加入の記録 */}
      {sales.length > 0 && (
        <div
          className={`mt-2 space-y-1 rounded-xl p-1 ${
            // 請求（保険No.）はあるのに加入の記録が無いものがあるときは目立たせる
            hasUnjoinedSales(sales) ? "border border-seal/40" : ""
          }`}
        >
          {sales.map((sale) => (
            <div
              key={sale.id}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-surface px-2.5 py-1.5 text-[11px]"
            >
              <Receipt size={12} className="shrink-0 text-muted" />
              <span className="font-bold">保険No. {sale.freee_no || "（番号未登録）"}</span>
              <span className="text-muted">{formatSalesYen(sale.amount)}</span>
              {sale.insurance_joined_on ? (
                <span className="rounded-full bg-brand/10 px-2 py-0.5 font-bold text-brand">
                  加入済み {slashDate(sale.insurance_joined_on)}
                </span>
              ) : (
                <span className="rounded-full bg-seal/10 px-2 py-0.5 font-bold text-seal">
                  加入の記録なし
                </span>
              )}
              {canEdit && (
                <button
                  type="button"
                  className={ROW_BTN}
                  onClick={() => onJoined(sale.id, !sale.insurance_joined_on)}
                >
                  {sale.insurance_joined_on ? "取り消す" : "加入済みにする"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 備考（加入しない理由など） */}
      {!declining && w.ssw_insurance_note && (
        <p className="mt-2 rounded-lg bg-surface px-2.5 py-1.5 text-[11px] leading-relaxed text-muted">
          備考: {w.ssw_insurance_note}
        </p>
      )}

      {open && (
        <SswWorkerPanel
          row={row}
          canEdit={canEdit}
          today={today}
          onSaved={onSaved}
          onError={onError}
        />
      )}
    </div>
  );
}

// 加入の申込に入れる内容（外国人情報から）と、被保険者証明書の登録
function SswWorkerPanel({
  row,
  canEdit,
  today,
  onSaved,
  onError,
}: {
  row: SswInsuranceRow;
  canEdit: boolean;
  today: string;
  onSaved: () => void;
  onError: (message: string | null) => void;
}) {
  const w = row.worker;
  // 保険始期希望日は「着金日以降」のため、既定は明日にしている
  const [startOn, setStartOn] = useState(tomorrowOf(today));
  const [certs, setCerts] = useState<SswCertRow[]>([]);
  const loadCerts = useCallback(async () => {
    try {
      setCerts(await listSswCerts(createClient(), w.id));
    } catch {
      /* まだマイグレーション未適用のときは何も出さない */
    }
  }, [w.id]);

  // 開いたときに、その人の被保険者証明書の記録を読む
  useEffect(() => {
    let cancelled = false;
    listSswCerts(createClient(), w.id)
      .then((rows) => {
        if (!cancelled) setCerts(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [w.id]);

  const fields = sswApplyFields(w, row.orgName, startOn);
  const months = sswWorkerMonths(w, startOn);

  const preview = async (id: string) => {
    const res = await getSswCertPreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else onError(res.message);
  };

  const remove = async (cert: SswCertRow) => {
    if (!window.confirm("この被保険者証明書の記録を削除します。よろしいですか？")) return;
    const res = await deleteSswCert(cert.id);
    if (res.ok) await loadCerts();
    else onError(res.message);
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-surface p-3">
      {/* 加入月数を決めるときに見る、今の在留資格と在留期限 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-background px-2.5 py-2 text-[11px]">
        <span className="text-muted">
          現在の在留資格{" "}
          <b className="text-sm text-foreground">{w.residence_status || "未登録"}</b>
        </span>
        <span className="text-muted">
          在留許可日{" "}
          <b className="text-sm text-foreground">
            {w.residence_permit_date ? slashDate(w.residence_permit_date) : "未登録"}
          </b>
        </span>
        <span className="text-muted">
          在留期限{" "}
          <b className="text-sm text-foreground">
            {w.residence_expiry_date ? slashDate(w.residence_expiry_date) : "未登録"}
          </b>
          {w.residence_expiry_date && `（${remainingLabel(w.residence_expiry_date, today)}）`}
        </span>
      </div>

      {/* ① 加入の申込に入れる内容（外国人情報から。1つずつコピーできる） */}
      <div>
        <p className="mb-1.5 text-[11px] font-bold text-muted">
          加入の申込に入れる内容（外国人情報から）
        </p>
        <div className="space-y-1">
          {fields.map((f) => (
            <div
              key={f.label}
              className="flex items-center gap-2 rounded-lg bg-background px-2.5 py-1.5"
            >
              <span className="w-52 shrink-0 text-[11px] text-muted">{f.label}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-bold">
                {f.value || <span className="text-seal">{f.hint ?? "未登録"}</span>}
              </span>
              {f.value && <CopyButton value={f.value} label={`${f.label}をコピー`} />}
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-muted">着金日以降の保険始期希望日</span>
            <input
              type="date"
              value={startOn}
              onChange={(e) => setStartOn(e.target.value)}
              className={INPUT}
            />
          </label>
          <button
            type="button"
            className={ROW_BTN}
            onClick={() => void navigator.clipboard?.writeText(sswApplyCopyText(fields))}
          >
            まとめてコピー
          </button>
        </div>
        <p className="mt-2 rounded-lg bg-background px-2.5 py-2 text-[11px] leading-relaxed">
          {w.residence_expiry_date ? (
            months ? (
              <>
                在留期限 <b>{slashDate(w.residence_expiry_date)}</b> まで加入するには、
                <b className="mx-1 text-brand">{months}ヶ月</b>
                を選んでください（{slashDate(startOn)} から{months}ヶ月）。
              </>
            ) : (
              <span className="text-seal">
                保険始期希望日が在留期限（{slashDate(w.residence_expiry_date)}）を過ぎています。日付を確認してください。
              </span>
            )
          ) : (
            <span className="text-seal">
              在留期限が未登録のため、加入月数を計算できません。外国人詳細で在留期限を入れてください。
            </span>
          )}
        </p>
      </div>

      {/* ② 被保険者証明書（加入したら貼り付けて番号・期限を入れる） */}
      <div>
        <SswCertForm
          worker={w}
          canEdit={canEdit}
          onSaved={() => {
            void loadCerts();
            onSaved();
          }}
          onError={onError}
        />

        {certs.length > 0 && (
          <div className="mt-2 space-y-1">
            {certs.map((c) => (
              <div
                key={c.id}
                className="flex items-center gap-2 rounded-lg bg-background px-2.5 py-1.5 text-[11px]"
              >
                <FileText size={13} className="shrink-0 text-muted" />
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                  {c.file_name ? (
                    <AttachedFileButton fileName={c.file_name} onOpen={() => void preview(c.id)} />
                  ) : (
                    !c.invoice_url && <span>（ファイルなし）</span>
                  )}
                  {c.cert_no && <span className="text-muted">番号 {c.cert_no}</span>}
                  {c.expiry_date && <span className="text-muted">期限 {slashDate(c.expiry_date)}</span>}
                  {c.invoice_url && (
                    <a href={c.invoice_url} target="_blank" rel="noopener noreferrer" className="font-bold text-brand underline">
                      請求書を開く
                    </a>
                  )}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => void remove(c)}
                    aria-label="削除"
                    className="text-muted hover:text-seal"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// 被保険者証明書の登録（番号・有効期限・請求書のリンク先）。カードと詳細の両方で使う
function SswCertForm({
  worker: w,
  canEdit,
  onSaved,
  onError,
}: {
  worker: SswInsuranceRow["worker"];
  canEdit: boolean;
  onSaved: () => void;
  onError: (message: string | null) => void;
}) {
  const [certNo, setCertNo] = useState(w.ssw_insurance_no ?? "");
  const [expiry, setExpiry] = useState(w.ssw_insurance_expiry_date ?? "");
  const [invoiceUrl, setInvoiceUrl] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!expiry) {
      onError("有効期限を入力してください");
      return;
    }
    const url = invoiceUrl.trim();
    if (url && !/^https?:\/\//.test(url)) {
      onError("請求書のリンク先は https:// から始まるURLを入れてください");
      return;
    }
    setBusy(true);
    onError(null);
    try {
      const res = await registerSswCert({
        workerId: w.id,
        certNo: certNo.trim(),
        expiryDate: expiry,
        invoiceUrl: url,
      });
      if (!res.ok) throw new Error(res.message);
      // 一覧・アラートが見るのは workers 側なので、番号と期限をこちらにも入れる
      await updateSswInsurance(createClient(), w.id, {
        ssw_insurance_no: certNo.trim(),
        ssw_insurance_expiry_date: expiry,
        ssw_insurance_declined: false,
        ssw_insurance_declined_on: null,
      });
      setInvoiceUrl("");
      onSaved();
    } catch (err) {
      onError(dbErrorMessage(err, "0170_ssw_insurance_invoice_url.sql", "登録に失敗しました"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-dashed border-border bg-surface p-3">
      <p className="mb-1.5 text-[11px] font-bold text-muted">加入したら被保険者証明書を登録</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-[9rem] flex-1 flex-col gap-1">
          <span className="text-[11px] font-bold text-muted">被保険者証明書番号</span>
          <input
            value={certNo}
            onChange={(e) => setCertNo(e.target.value)}
            placeholder="証明書の番号"
            disabled={!canEdit}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-bold text-muted">有効期限</span>
          <input
            type="date"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            disabled={!canEdit}
            className={INPUT}
          />
        </label>
        <label className="flex min-w-[12rem] flex-[2] flex-col gap-1">
          <span className="text-[11px] font-bold text-muted">請求書のリンク先</span>
          <input
            type="url"
            value={invoiceUrl}
            onChange={(e) => setInvoiceUrl(e.target.value)}
            placeholder="https://..."
            disabled={!canEdit}
            className={INPUT}
          />
        </label>
        <Button
          icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          disabled={!canEdit || busy}
          onClick={() => void save()}
        >
          {busy ? "登録中…" : "登録する"}
        </Button>
      </div>
    </div>
  );
}

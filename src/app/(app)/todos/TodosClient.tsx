"use client";

import { PROCEDURE_TODO_KIND, normalizeProcedureSteps, procedureStepsSummary } from "@/lib/procedure-todo";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PendingLinkLabel } from "@/components/ui/PendingLinkLabel";
import { useRouter } from "next/navigation";
import {
  Check,
  ClipboardList,
  Copy,
  MessageCircle,
  Plus,
  Settings2,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { APPLICATION_CONTENT_CHOICES, appTypeOfPrepSituation } from "@/lib/worker-situation";
import { listFilingAgents } from "@/lib/supabase/queries/agents";
import {
  listPrepProgress,
  listPrepAppContents,
  listPrepTantou,
  upsertPrepAppContent,
  upsertPrepTantou,
} from "@/lib/supabase/queries/application-prep";
import {
  PREP_TANTOU_OPTIONS,
  prepDetailHref,
  type PrepProgress,
} from "@/lib/application-prep";
import { isExpiryWithinTwoMonths, remainingLabel } from "@/lib/worker-alerts";
import { prepOpenedInfo, showsPrepOpened, PREP_STALE_DAYS } from "@/lib/prep-opened";
import { NameSearchBox } from "@/components/ui/NameSearchBox";
import { matchesOrganizationName, organizationSuggestions } from "@/lib/org-search";
import { listActiveCustodyNoIndex } from "@/lib/supabase/queries/custody";
import { formatStorageNo } from "@/lib/custody";
import { messengerWebUrl } from "@/lib/messenger-link";
import { buildCustodyNoIndex, findCustodyNo, type CustodyNoIndex } from "@/lib/custody-lookup";
import {
  CUSTODY_GROUP_MODES,
  custodyGroupCountLabel,
  groupCustodyRows,
  type CustodyGroupMode,
} from "@/lib/todo-custody-groups";
import { createClient } from "@/lib/supabase/client";
import { confirmSswJoinStatus } from "@/lib/supabase/queries/ssw-insurance";
import { dbErrorMessage } from "@/lib/errors";
import {
  EXAM_TODO_TITLES,
  TODO_CHECK_KIND,
  TODO_KINDS,
  TODO_STAGES,
  displayTodoNo,
  examUnpaidAttempt,
  overdueExamAttempts,
  isCheckingStatus,
  isWaitingDocsStatus,
  normalizeTodoExam,
  normalizeTodoKey,
  stageOfStatus,
  type TodoKind,
  type TodoStage,
  type TodoStatusOption,
  isAppNoTodoTitle,
} from "@/lib/todo";
import { ExamTodoSection } from "@/components/todos/ExamTodoSection";
import { ExamFeeAccountCard } from "@/components/todos/ExamFeeAccount";
import { BankAccountGuideCopyButton } from "@/components/BankAccountGuide";
import {
  TODO_TRASH_DAYS,
  deleteTodo,
  deleteTodoStatusOption,
  ensurePrepTodo,
  insertTodo,
  insertTodoStatusOption,
  listTodoStatusOptions,
  listTodos,
  purgeExpiredTodos,
  purgeTodo,
  renameTodoStatusOption,
  restoreTodo,
  updateTodo,
  type TodoRow,
} from "@/lib/supabase/queries/todos";
import {
  paymentStatusLabel,
  requestKindLabel,
  type JudgmentRecord,
} from "@/lib/tax-cert";
import { isPrepListTarget } from "@/lib/renewal-placeholders";
import { todayStr } from "@/lib/application-alerts";

const INPUT =
  "min-h-[40px] rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

// TODOの行から開くボタン（郵送請求・日付計算・訂正記録）の見た目
const ROW_LINK =
  "rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-bold text-brand hover:border-brand";

// 郵送請求（判定記録）のTODO番号でリンクした状況の要約
export interface MailingSummary {
  id: string;
  todoKey: string; // 正規化したTODO番号
  createdAt: string;
  kindLabel: string; // 課税・納税証明書 / 転出届 / 住民票
  to: string; // 請求先（自治体・市役所）
  progress: string; // 請求方法と日付（現在の状況）
  payment: string; // 納付・領収証送付状況
  person: string;
}

// あっせん有りのときに表示する、求人への採用の一連の流れ（求職管理簿から）
export interface JobFlowRow {
  id: string;
  worker_id: string;
  organizationId: string | null; // 応募先の所属機関ID（準備中の所属機関の応募だけを出すのに使う）
  applied_on: string; // 求職申込日
  interview_on: string | null; // 面接日
  result_on: string | null; // 採用日（result が採用のとき）
  result: string;
  orgName: string;
  postingReceivedOn: string | null; // 求人申込日（求人受付日）
  postingJobType: string;
}

// TODO（NotionのTODOデータベースの置き換え）。
// 申請準備・退職の随時報告書・試験の申込・特定技能総合保険の4つの構成で、番号は通しで自動採番。
// ステータス（経過）の選択肢は「選択肢の編集」から随時追加・変更・削除して運用できる
// 「書類担当者で絞り込み」で、まだ担当者が決まっていないTODOだけを出すときの値。
// 担当者の名簿に出てこない文字にして、実在の名前とぶつからないようにしている
const NO_TANTOU = "（担当者未定）";
// 試験の申込の区分ボタンに足す「試験結果の確認」（試験日を過ぎたのに合否が未確認の申込）
const EXAM_RESULT_STAGE = "試験結果の確認";

// 試験の申込のTODOで「未着手」の区分に出す経過（「活→技　OKか確認する」は出さない）
const EXAM_NOT_STARTED_SHOWN = new Set(["未着手", "本人からの試験受験希望あり"]);

export function TodosClient({
  canEdit,
  fixedKind,
}: {
  canEdit: boolean;
  fixedKind?: TodoKind; // 指定すると、その構成だけの画面になる（例: 試験の申込）
}) {
  const [todos, setTodos] = useState<TodoRow[]>([]);
  const [options, setOptions] = useState<TodoStatusOption[]>([]);
  const [workers, setWorkers] = useState<{ id: string; label: string }[]>([]);
  const [jobFlows, setJobFlows] = useState<JobFlowRow[]>([]);
  const [mailings, setMailings] = useState<MailingSummary[]>([]);
  // 申請一覧の「申請前＜入管提出！！＞」に出ている人（申請準備のTODOにも新着として表示する）
  const [prepWorkers, setPrepWorkers] = useState<
    { workerId: string; name: string; todoNo: string; orgName: string; situation: string }[]
  >([]);

  // 取り込むTODOの内容。只今の状況（準備の内容）から、申請内容の候補と同じ表記にそろえる
  const prepTitleOf = (situation: string): string =>
    APPLICATION_CONTENT_CHOICES.find((c) => situation.includes(c.prepSituation))?.label ??
    "";
  const [kind, setKind] = useState<TodoKind>(fixedKind ?? "申請準備");
  // 試験の申込は1列で見せる（カードの中身が多いので幅を広く使う）。どの区分を出すかをボタンで切り替える
  // 試験の申込の区分ボタン（未着手／進行中／完了）。「結果確認」は試験日を過ぎて合否が未確認のTODO
  const [examStage, setExamStage] = useState<TodoStage | typeof EXAM_RESULT_STAGE>("進行中");
  // 試験の申込の中を「アプリケーションNo.の申込」と「試験の申込（1号・2号の農業試験）」に分けて見る
  const [examGroup, setExamGroup] = useState<"" | "appno" | "exam">("");
  const examGroupOf = (t: TodoRow): "appno" | "exam" => (isAppNoTodoTitle(t.title) ? "appno" : "exam");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 申請取次士の名簿（申請準備のTODOで誰が取次するかを選ぶ）
  const [agents, setAgents] = useState<string[]>([]);
  // TODOの行に出す所属機関名（外国人ID → 申請準備の所属機関名。無ければ現在の所属機関名）
  const [orgNameByWorker, setOrgNameByWorker] = useState<Record<string, string>>({});
  // 申請準備の所属機関ID（外国人ID → 転職先。無ければ現在の所属機関）。あっせんの流れをこの機関の分だけに絞る
  const [prepOrgIdByWorker, setPrepOrgIdByWorker] = useState<Record<string, string>>({});
  // 書類担当者（申請準備の担当者。キーは `${worker_id} ${todo_no}`）
  const [prepTantou, setPrepTantou] = useState<Record<string, string>>({});
  // 準備の内容（申請準備の詳細で選んだ申請種別。キーは `${worker_id} ${todo_no}`）
  const [prepAppContent, setPrepAppContent] = useState<Record<string, string>>({});
  // 書類担当者での絞り込み（'' = すべて。NO_TANTOU = まだ決まっていないものだけ）
  const [tantouFilter, setTantouFilter] = useState("");
  // 外国人の名前・TODO番号での検索（申請準備のTODOで使う）
  const [nameFilter, setNameFilter] = useState("");
  // 所属機関名での絞り込み（'' = すべて。書き方の揺れは org-search が吸収する）
  const [orgFilter, setOrgFilter] = useState("");
  // 保管ボックスに預かり中の番号（外国人ID・氏名で引き当てる）。行に赤字で出す
  const [custodyNoIndex, setCustodyNoIndex] = useState<CustodyNoIndex>(() =>
    buildCustodyNoIndex([]),
  );
  // 在留期限（外国人ID → YYYY-MM-DD）。申請準備のTODOに太字で出し、残り2ヶ月を切ったらアラート
  const [expiryByWorker, setExpiryByWorker] = useState<Record<string, string>>({});
  // 国籍（外国人ID → 国籍）。預かり番号がまだ出ていない人の一覧に出す
  const [nationalityByWorker, setNationalityByWorker] = useState<Record<string, string>>({});
  // フリガナ（外国人ID → カナ）。預かり番号がまだ出ていない人の一覧に出す
  const [kanaByWorker, setKanaByWorker] = useState<Record<string, string>>({});
  // Messengerのリンク（外国人ID → リンク）。登録があれば一覧から連絡できるようにする
  const [messengerByWorker, setMessengerByWorker] = useState<Record<string, string>>({});
  // 申請準備の詳細画面を最後に開いた日時（外国人ID → timestamptz。0202 未適用なら空のまま）
  const [prepOpenedByWorker, setPrepOpenedByWorker] = useState<Record<string, string>>({});
  // 必要書類がどれだけ揃ったか（キーは `${worker_id} ${todo_no}`。書類 ○% の表示に使う）
  const [prepProgress, setPrepProgress] = useState<Record<string, PrepProgress>>({});
  // 並び順（申請準備のTODOのみ。既定は登録順、在留期限が近い順に並べ替えられる）
  const [sortKey, setSortKey] = useState<"既定" | "在留期限">("既定");
  // 預かり番号がまだ出ていない人のまとめ方（所属機関別・国籍別。既定は所属機関の中を国籍別）
  const [custodyGroupMode, setCustodyGroupMode] = useState<CustodyGroupMode>("所属機関別＞国籍別");

  // そのTODOの書類担当者（番号の書き方の揺れは正規化して突き合わせ。無ければその人の担当者）
  const tantouOf = (t: TodoRow): string => {
    if (!t.worker_id) return "";
    const key = normalizeTodoKey(t.todo_no);
    let fallback = "";
    for (const [k, v] of Object.entries(prepTantou)) {
      if (!k.startsWith(`${t.worker_id} `)) continue;
      const no = k.slice(t.worker_id.length + 1);
      if (key && normalizeTodoKey(no) === key) return v;
      if (!fallback && v) fallback = v;
    }
    return fallback;
  };

  // そのTODOの必要書類の進捗（番号の書き方の揺れは正規化して突き合わせ。
  // 番号が一致する準備リストが無ければ、その人の最新の準備リストの進捗を出す）
  const progressOf = (t: TodoRow): PrepProgress | null => {
    if (!t.worker_id) return null;
    const key = normalizeTodoKey(t.todo_no);
    let fallback: PrepProgress | null = null;
    for (const [k, v] of Object.entries(prepProgress)) {
      if (!k.startsWith(`${t.worker_id} `)) continue;
      const no = k.slice(t.worker_id.length + 1);
      if (key && normalizeTodoKey(no) === key) return v;
      if (!fallback) fallback = v;
    }
    return fallback;
  };

  // その外国人の所属機関名（申請準備の所属機関→現在の所属機関）
  const orgNameOf = (t: TodoRow): string =>
    t.worker_id ? (orgNameByWorker[t.worker_id] ?? "") : "";

  // 所属機関名の検索候補（今の一覧に出ている機関だけ・重複なし・五十音順）
  const orgCandidates = useMemo(() => {
    const names = new Set<string>();
    for (const t of todos) {
      const name = t.worker_id ? (orgNameByWorker[t.worker_id] ?? "") : "";
      if (name) names.add(name);
    }
    return [...names]
      .sort((a, b) => a.localeCompare(b, "ja"))
      .map((name) => ({ id: name, name }));
  }, [todos, orgNameByWorker]);

  // 預かり番号（保管ボックスに預かり中なら番号、無ければ null）。
  // 外国人で引き当て、紐付けが無いTODOは氏名でも照合する
  const custodyNoOf = (t: TodoRow): number | null =>
    findCustodyNo(custodyNoIndex, t.worker_id, t.worker_name ?? "");

  // 書類担当者の変更（外国人×TODO番号の準備リストに保存。無ければ作成される）
  const changeTantou = (t: TodoRow, v: string) => {
    if (!t.worker_id) return;
    const workerId = t.worker_id;
    setPrepTantou((prev) => ({ ...prev, [`${workerId} ${t.todo_no}`]: v }));
    upsertPrepTantou(createClient(), workerId, t.todo_no, v)
      .then(() => listPrepTantou(createClient()).then(setPrepTantou))
      .catch(() =>
        setError("書類担当者の保存に失敗しました。通信状況を確認してもう一度お試しください。"),
      );
  };
  // 申請準備の詳細（書類チェックリスト）は1ページで開く（旧: モーダル）。
  // 以前の外国人詳細のリンク（?openPrep=外国人ID）で来たときも、その人の詳細ページへ送る
  const router = useRouter();
  const movedFromQuery = useRef(false);
  useEffect(() => {
    if (movedFromQuery.current) return;
    const wid = new URLSearchParams(window.location.search).get("openPrep");
    if (!wid) return;
    movedFromQuery.current = true;
    router.replace(prepDetailHref(wid));
  }, [router]);

  // 追加フォーム
  const [newWorkerId, setNewWorkerId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newNo, setNewNo] = useState("");
  const [adding, setAdding] = useState(false);

  const load = () => {
    const supabase = createClient();
    // 削除フォルダで30日を過ぎたTODOを完全に削除してから読み込む（0108未適用・権限なしは無視）
    return purgeExpiredTodos(supabase)
      .catch(() => undefined)
      .then(() => Promise.all([listTodos(supabase), listTodoStatusOptions(supabase)]))
      .then(([t, o]) => {
        setTodos(t);
        setOptions(o);
        setError(null);
        // あっせん有りのときに出す「求人への採用の流れ」（申請準備のTODOの外国人分）。
        // ここで return しないこと（下の「申請前＜入管提出！！＞」や郵送請求の読み込みも必要。
        // 以前は TODO が0件のとき return していて、準備中の人の取り込みが動かないバグがあった）
        const workerIds = [
          ...new Set(
            t.filter((r) => r.kind === "申請準備" && r.worker_id).map((r) => r.worker_id as string),
          ),
        ];
        if (workerIds.length === 0) {
          setJobFlows([]);
        } else {
          void supabase
            .from("job_applications")
            .select(
              "id, worker_id, organization_id, applied_on, interview_on, result_on, result, organizations(name), job_postings(received_on, job_type)",
            )
            .in("worker_id", workerIds)
            .order("applied_on", { ascending: false })
            .then(({ data }) => {
              const rows =
                (data as unknown as {
                  id: string;
                  worker_id: string;
                  organization_id: string | null;
                  applied_on: string;
                  interview_on: string | null;
                  result_on: string | null;
                  result: string;
                  organizations: { name: string } | null;
                  job_postings: { received_on: string | null; job_type: string } | null;
                }[]) ?? [];
              setJobFlows(
                rows.map((r) => ({
                  id: r.id,
                  worker_id: r.worker_id,
                  organizationId: r.organization_id,
                  applied_on: r.applied_on,
                  interview_on: r.interview_on,
                  result_on: r.result_on,
                  result: r.result,
                  orgName: r.organizations?.name ?? "",
                  postingReceivedOn: r.job_postings?.received_on ?? null,
                  postingJobType: r.job_postings?.job_type ?? "",
                })),
              );
            });
        }
        // 申請準備の詳細画面を最後に開いた日時（0202 未適用なら読めないので空のまま）
        if (workerIds.length > 0) {
          void supabase
            .from("workers")
            .select("id, prep_opened_at")
            .in("id", workerIds)
            .then(({ data }) => {
              const out: Record<string, string> = {};
              for (const r of ((data as { id: string; prep_opened_at: string | null }[] | null) ?? [])) {
                if (r.prep_opened_at) out[r.id] = r.prep_opened_at;
              }
              setPrepOpenedByWorker(out);
            }, () => undefined);
        }
        // TODOの行に出す所属機関名（申請準備の所属機関→現在の所属機関の順）と在留期限
        if (workerIds.length > 0) {
          void Promise.all([
            supabase
              .from("workers")
              .select(
                "id, application_prep_organization_id, current_organization_id, residence_expiry_date, nationality, kana, messenger_link",
              )
              .in("id", workerIds),
            supabase.from("organizations").select("id, name"),
          ]).then(([w, o]) => {
            const orgMap = new Map(
              (((o.data as { id: string; name: string }[] | null) ?? [])).map((r) => [r.id, r.name]),
            );
            const out: Record<string, string> = {};
            const orgIds: Record<string, string> = {};
            const expiry: Record<string, string> = {};
            const nationality: Record<string, string> = {};
            const kana: Record<string, string> = {};
            const messenger: Record<string, string> = {};
            for (const r of (w.data as
              | {
                  id: string;
                  application_prep_organization_id: string | null;
                  current_organization_id: string | null;
                  residence_expiry_date: string | null;
                  nationality: string | null;
                  kana: string | null;
                  messenger_link: string | null;
                }[]
              | null) ?? []) {
              const prepOrgId = r.application_prep_organization_id ?? r.current_organization_id ?? "";
              out[r.id] = orgMap.get(prepOrgId) ?? "";
              if (prepOrgId) orgIds[r.id] = prepOrgId;
              if (r.residence_expiry_date) expiry[r.id] = r.residence_expiry_date;
              if (r.nationality) nationality[r.id] = r.nationality;
              if (r.kana) kana[r.id] = r.kana;
              if (r.messenger_link) messenger[r.id] = r.messenger_link;
            }
            setOrgNameByWorker(out);
            setPrepOrgIdByWorker(orgIds);
            setExpiryByWorker(expiry);
            setNationalityByWorker(nationality);
            setKanaByWorker(kana);
            setMessengerByWorker(messenger);
          });
          // 必要書類がどれだけ揃ったか（読めなくても他の表示は使えるようにする）
          listPrepProgress(supabase, workerIds)
            .then(setPrepProgress)
            .catch(() => undefined);
        }
        // 書類担当者（申請準備の担当者）。0083未適用でも他は使えるようにする
        listPrepTantou(supabase).then(setPrepTantou).catch(() => undefined);
        listPrepAppContents(supabase).then(setPrepAppContent).catch(() => undefined);
        // 申請一覧の「申請前＜入管提出！！＞」の人（同じ判定 isPrepListTarget）を新着として出す
        void supabase
          .from("workers")
          .select(
            "id, name, status, residence_expiry_date, residence_renewal_status, application_prep_kind, residence_renewal_todo, current_situation, organizations!workers_current_organization_id_fkey(name)",
          )
          .eq("residence_renewal_status", "準備中")
          .then(({ data: pw, error: pwErr }) => {
            // 読み込みに失敗したときは黙って0件にせず、理由を表示する
            if (pwErr) {
              setError(`「申請前＜入管提出！！＞」の人の読み込みに失敗しました: ${pwErr.message}`);
              return;
            }
            const rows =
              (pw as unknown as {
                id: string;
                name: string;
                status: string;
                residence_expiry_date: string | null;
                residence_renewal_status: string;
                application_prep_kind: string;
                residence_renewal_todo: string | null;
                current_situation: string | null;
                organizations: { name: string } | null;
              }[]) ?? [];
            const today = todayStr();
            setPrepWorkers(
              rows
                .filter((w) =>
                  isPrepListTarget(w as Parameters<typeof isPrepListTarget>[0], today),
                )
                .map((w) => ({
                  workerId: w.id,
                  name: w.name,
                  todoNo: w.residence_renewal_todo ?? "",
                  orgName: w.organizations?.name ?? "",
                  situation: w.current_situation ?? "",
                })),
            );
          });
        // 郵送請求（判定記録）のTODO番号とリンクして、現在の状況を出す
        void supabase
          .from("judgment_records")
          .select("id, data, created_at")
          .order("created_at", { ascending: false })
          .then(({ data: jr }) => {
            const rows = (jr as { id: string; data: unknown; created_at: string }[] | null) ?? [];
            const out: MailingSummary[] = [];
            for (const row of rows) {
              const r = row.data as JudgmentRecord | null;
              if (!r) continue;
              const key = normalizeTodoKey(String(r.todoNumber ?? ""));
              if (!key) continue;
              const isCity = r.requestKind === "tenshutsu" || r.requestKind === "juminhyo";
              let progress: string;
              if (r.postDate) progress = `ポスト投函済み（${r.postDate}）`;
              else if (r.mailRequestDate) progress = `郵送請求中（請求日 ${r.mailRequestDate}）`;
              else if (r.requestMethod === "mail") progress = "郵送請求（投函日未記録）";
              else progress = "窓口請求";
              out.push({
                id: row.id,
                todoKey: key,
                createdAt: row.created_at,
                kindLabel: requestKindLabel(r.requestKind),
                to:
                  r.requestKind === "nenkin"
                    ? r.pensionOffice ?? ""
                    : (isCity ? (r.cityOffice ?? "") : r.municipalityName) || r.municipalityName || "",
                progress,
                payment: paymentStatusLabel(r.mainPaymentStatus),
                person: r.personName ?? "",
              });
            }
            setMailings(out);
          });
      })
      .catch((err) => setError(dbErrorMessage(err, "0102_todos.sql", "TODOの読み込みに失敗しました")))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    void load();
    // 追加フォームの外国人の候補
    void createClient()
      .from("workers")
      .select("id, name")
      .order("name")
      .then(({ data }) => {
        setWorkers(
          ((data as { id: string; name: string }[] | null) ?? []).map((w) => ({
            id: w.id,
            label: w.name,
          })),
        );
      });
    // 申請取次士の名簿（無くても他の機能は使える）
    listFilingAgents(createClient())
      .then((rows) => setAgents(rows.map((a) => a.name)))
      .catch(() => undefined);
    // 保管ボックスに預かり中の番号（読めなくても他の表示は使える）
    listActiveCustodyNoIndex(createClient())
      .then(setCustodyNoIndex)
      .catch(() => undefined);
  }, []);

  // まだ申請準備のTODOに入っていない「申請前＜入管提出！！＞」の人（外国人・番号のどちらでも重複を除く）
  const prepPending = useMemo(() => {
    const importedWorkers = new Set(
      todos.filter((t) => t.kind === "申請準備" && t.worker_id).map((t) => t.worker_id),
    );
    const importedNos = new Set(
      todos
        .filter((t) => t.kind === "申請準備")
        .map((t) => normalizeTodoKey(t.todo_no))
        .filter(Boolean),
    );
    return prepWorkers.filter((w) => {
      if (importedWorkers.has(w.workerId)) return false;
      const key = normalizeTodoKey(w.todoNo);
      return !(key && importedNos.has(key));
    });
  }, [prepWorkers, todos]);

  // 「申請前＜入管提出！！＞」の人は自動で申請準備のTODOに取り込む（準備中の管理はTODOで行い、
  // ステータスが「入管へ申請！！」になった人だけが申請一覧に表示される）
  const [autoImporting, setAutoImporting] = useState(false);
  const autoImportedRef = useRef(false); // 取り込み失敗時に何度も繰り返さないよう1回だけ実行
  useEffect(() => {
    if (!canEdit || loading || autoImportedRef.current) return;
    if (fixedKind && fixedKind !== "申請準備") return;
    if (prepPending.length === 0) return;
    autoImportedRef.current = true;
    void (async () => {
      setAutoImporting(true);
      // 取り込めなかった人は黙って消さずに知らせる（番号の重複などで入らないことがあるため）
      const failed: string[] = [];
      for (const w of prepPending) {
        try {
          await ensurePrepTodo(createClient(), {
            worker_id: w.workerId,
            title: prepTitleOf(w.situation) || "申請準備",
            todo_no: w.todoNo || undefined,
          });
        } catch (err) {
          failed.push(`${w.name}: ${err instanceof Error ? err.message : "取り込みに失敗しました"}`);
        }
      }
      if (failed.length > 0) {
        setError(`申請準備のTODOに取り込めなかった人がいます。${failed.join(" / ")}`);
      }
      await load();
      setAutoImporting(false);
    })();
  }, [canEdit, loading, fixedKind, prepPending]);

  const kindOptions = useMemo(() => options.filter((o) => o.kind === kind), [options, kind]);
  const checkOptions = useMemo(
    () => options.filter((o) => o.kind === TODO_CHECK_KIND),
    [options],
  );
  // 表示するTODO（削除フォルダに入っているものは除く）
  const kindTodos = useMemo(
    () => todos.filter((t) => !t.deleted_at && t.kind === kind),
    [todos, kind],
  );
  // 試験の申込で、代金をまだ本人から受け取っていない人（完了したものは除く）。
  // 一覧の上にまとめて出し、だれに振込をお願いすればよいかひと目で分かるようにする
  const examUnpaid = useMemo(
    () =>
      kind !== "試験の申込"
        ? []
        : kindTodos
            .filter((t) => stageOfStatus(t.status, kindOptions) !== "完了")
            .flatMap((t) => {
              const u = examUnpaidAttempt(normalizeTodoExam(t.exam));
              return u ? [{ todo: t, ...u }] : [];
            }),
    [kind, kindTodos, kindOptions],
  );
  // 試験日を過ぎたのに合否が未確認の申込があるTODO（「試験結果の確認」ボタン）。
  // 確認が遅れているもの（いちばん古い未確認の試験日）から並べる。完了のTODOでも合否が入っていなければ出す
  const examResultRows = useMemo(() => {
    if (kind !== "試験の申込") return [];
    const today = todayStr();
    return kindTodos
      .map((t) => ({ todo: t, overdue: overdueExamAttempts(normalizeTodoExam(t.exam), today) }))
      .filter((r) => r.overdue.length > 0)
      .sort((a, b) => a.overdue[0].exam_date.localeCompare(b.overdue[0].exam_date))
      .map((r) => r.todo);
  }, [kind, kindTodos]);
  // 削除フォルダ（この構成の分）。30日たつと完全に削除される
  const trashedTodos = useMemo(
    () => todos.filter((t) => t.deleted_at && t.kind === kind),
    [todos, kind],
  );
  // 在留期限まで2ヶ月を切った（またはすでに過ぎた）人。まだ完了していない申請準備だけ出す
  const expiryAlerts = useMemo(() => {
    if (kind !== "申請準備") return [];
    const today = todayStr();
    return kindTodos
      .filter((t) => stageOfStatus(t.status, kindOptions) !== "完了")
      .map((t) => ({
        todo: t,
        expiry: t.worker_id ? (expiryByWorker[t.worker_id] ?? "") : "",
        tantou: tantouOf(t),
      }))
      .filter((r) => r.expiry && isExpiryWithinTwoMonths(r.expiry, today))
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
    // tantouOf は prepTantou を読むだけの関数（依存はそちらに含めている）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, kindTodos, kindOptions, expiryByWorker, prepTantou]);

  // 書類担当者がまだ決まっていない申請準備のTODO（完了したものは除く）。
  // 誰も手を付けていないまま残るのを防ぐため、一覧の上にアラートで出す

  // ステージ（未着手 / 進行中 / 完了）ごとの行。絞り込みと並べ替えは一覧と担当者別の表示で共通
  const stageRows = (stage: TodoStage): TodoRow[] => {
          const q = nameFilter.trim().toLowerCase();
          const rows = kindTodos
            .filter((t) => stageOfStatus(t.status, kindOptions) === stage)
            // 試験の申込: アプリケーションNo.の申込／試験の申込のどちらかだけ出す
            .filter((t) => kind !== "試験の申込" || !examGroup || examGroupOf(t) === examGroup)
            .filter((t) => {
              if (kind !== "申請準備" || !tantouFilter) return true;
              // 「担当者未定」を選んだときは、担当者が決まっていないものだけ出す
              if (tantouFilter === NO_TANTOU) return !tantouOf(t);
              return tantouOf(t) === tantouFilter;
            })
            // 所属機関名での絞り込み（法人格の有無・全角半角の違いは吸収する）
            .filter(
              (t) =>
                kind !== "申請準備" ||
                !orgFilter.trim() ||
                matchesOrganizationName({ name: orgNameOf(t) }, orgFilter),
            )
            // 外国人の名前・TODO番号の部分一致で検索（申請準備のTODOのみ）
            .filter(
              (t) =>
                kind !== "申請準備" ||
                !q ||
                (t.worker_name ?? "").toLowerCase().includes(q) ||
                (normalizeTodoKey(q) !== "" &&
                  normalizeTodoKey(t.todo_no).includes(normalizeTodoKey(q))),
            )
            // 在留期限が近い順に並べ替え（未登録の人は最後にまとめる）
            .sort((a, b) => {
              if (kind !== "申請準備" || sortKey !== "在留期限") return 0;
              const ea = a.worker_id ? (expiryByWorker[a.worker_id] ?? "") : "";
              const eb = b.worker_id ? (expiryByWorker[b.worker_id] ?? "") : "";
              if (!ea && !eb) return 0;
              if (!ea) return 1;
              if (!eb) return -1;
              return ea.localeCompare(eb);
            });
    return rows;
  };

  // TODOの1行（一覧と担当者別の表示で共通）
  const renderTodoItem = (t: TodoRow) => (
    <TodoItem
                      key={t.id}
                      todo={t}
                      statusOptions={kindOptions}
                      checkOptions={checkOptions}
                      canEdit={canEdit}
                      agents={agents}
                      orgName={orgNameOf(t)}
                      custodyNo={custodyNoOf(t)}
                      tantou={tantouOf(t)}
                      messenger={t.worker_id ? (messengerByWorker[t.worker_id] ?? "") : ""}
                      residenceExpiry={t.worker_id ? (expiryByWorker[t.worker_id] ?? "") : ""}
                      prepOpenedAt={t.worker_id ? (prepOpenedByWorker[t.worker_id] ?? "") : ""}
                      progress={progressOf(t)}
                      onChangeTantou={
                        t.kind === "申請準備" && t.worker_id
                          ? (v) => changeTantou(t, v)
                          : undefined
                      }
                      prepHref={
                        t.kind === "申請準備" && t.worker_id ? prepDetailHref(t.worker_id) : undefined
                      }
                      jobFlows={jobFlows.filter(
                        (f) =>
                          f.worker_id === t.worker_id &&
                          // 準備中の所属機関が分かるときは、その機関への応募だけ（過去の他の機関の分は出さない）
                          (!t.worker_id || !prepOrgIdByWorker[t.worker_id] || f.organizationId === prepOrgIdByWorker[t.worker_id]),
                      )}
                      mailings={mailings.filter(
                        (m) => m.todoKey && m.todoKey === normalizeTodoKey(t.todo_no),
                      )}
                      workers={workers}
                      onChange={async (patch) => {
                        if (patch.status && !(await confirmSswJoinStatus(createClient(), t, patch.status))) return;
                        // 取次士・本人申請の列は 0106、試験の申込の詳細は 0109 で追加。
                        // 未適用ならその案内を出す
                        const migration =
                          "exam" in patch
                            ? "0109_todo_exam_fields.sql"
                            : "agent_name" in patch || "self_apply" in patch
                              ? "0106_todos_apply_fields.sql"
                              : "0102_todos.sql";
                        const save = () => updateTodo(createClient(), t.id, patch);
                        // 試験の申込の詳細は、この行の中だけの内容なので一覧は読み直さない
                        return "exam" in patch && Object.keys(patch).length === 1
                          ? runOnRow(t.id, patch, save, migration)
                          : run(save, migration);
                      }}
                      onDelete={() => {
                        if (
                          window.confirm(
                            `TODO No.${t.todo_no}（${t.worker_name ?? (t.title || "内容なし")}）を削除フォルダに移動します。${TODO_TRASH_DAYS}日間は下の削除フォルダから復元でき、その後完全に削除されます。よろしいですか？`,
                          )
                        ) {
                          void run(
                            () => deleteTodo(createClient(), t.id),
                            "0108_todos_soft_delete.sql",
                          );
                        }
                      }}
                    />
  );

  // ステージ1つぶんの枠（未着手 / 進行中 / 完了）
  const stageCard = (stage: TodoStage) => {
    const rows = stageRows(stage);
    return (
      <Card key={stage} className="p-4">
        <details open>
          <summary className="cursor-pointer select-none text-sm font-bold text-muted">
            {stage}（{rows.length}件）
          </summary>
          <div className="mt-2">
            {rows.length === 0 ? (
              <p className="rounded-xl bg-background p-3 text-center text-xs text-muted">
                {stage}のTODOはありません。
              </p>
            ) : (
              <div className="space-y-2">{rows.map((t) => renderTodoItem(t))}</div>
            )}
          </div>
        </details>
      </Card>
    );
  };

  // 担当者別の表示（左: 未着手 / 右: 進行中）。ボタンで担当者を選ぶ。null は一覧表示
  const [boardTantou, setBoardTantou] = useState<string | null>(null);
  const tantouButtons = useMemo(() => {
    if (kind !== "申請準備") return [];
    const counts = new Map<string, { todo: number; doing: number }>();
    const names = new Set<string>(PREP_TANTOU_OPTIONS);
    for (const t of kindTodos) {
      const stage = stageOfStatus(t.status, kindOptions);
      if (stage === "完了") continue;
      const name = tantouOf(t) || NO_TANTOU;
      names.add(name);
      const c = counts.get(name) ?? { todo: 0, doing: 0 };
      if (stage === "未着手") c.todo += 1;
      else c.doing += 1;
      counts.set(name, c);
    }
    return [...names]
      .filter((n) => n !== NO_TANTOU || counts.has(n))
      .map((name) => ({ name, ...(counts.get(name) ?? { todo: 0, doing: 0 }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, kindTodos, kindOptions, prepTantou]);

  const noTantouAlerts = useMemo(() => {
    if (kind !== "申請準備") return [];
    return kindTodos
      .filter((t) => stageOfStatus(t.status, kindOptions) !== "完了")
      .filter((t) => !tantouOf(t))
      .map((t) => ({
        todo: t,
        orgName: t.worker_id ? (orgNameByWorker[t.worker_id] ?? "") : "",
        expiry: t.worker_id ? (expiryByWorker[t.worker_id] ?? "") : "",
        nationality: t.worker_id ? (nationalityByWorker[t.worker_id] ?? "") : "",
        // 準備の内容: 申請準備の詳細で選んだ申請種別 → 無ければTODOの内容（「申請準備」のままなら未選択）
        content:
          (t.worker_id ? prepAppContent[`${t.worker_id} ${t.todo_no}`] : "") ||
          (t.title.trim() !== "申請準備" ? t.title.trim() : ""),
      }));
    // tantouOf は prepTantou を読むだけの関数（依存はそちらに含めている）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, kindTodos, kindOptions, prepTantou, prepAppContent, orgNameByWorker, expiryByWorker, nationalityByWorker]);

  // 預かり番号がまだ出ていない人（保管ボックスに在留カード・パスポートが入っていない人）。
  // どの会社の誰から原本を預かればよいかが分かるよう、下でまとめ方を選んで並べる
  const noCustodyRows = useMemo(() => {
    if (kind !== "申請準備") return [];
    return kindTodos
      .filter((t) => stageOfStatus(t.status, kindOptions) !== "完了")
      .filter((t) => findCustodyNo(custodyNoIndex, t.worker_id, t.worker_name ?? "") == null)
      .map((t) => ({
        todo: t,
        orgName: t.worker_id ? (orgNameByWorker[t.worker_id] ?? "") : "",
        nationality: t.worker_id ? (nationalityByWorker[t.worker_id] ?? "") : "",
        expiry: t.worker_id ? (expiryByWorker[t.worker_id] ?? "") : "",
        kana: t.worker_id ? (kanaByWorker[t.worker_id] ?? "") : "",
        messenger: t.worker_id ? (messengerByWorker[t.worker_id] ?? "") : "",
      }));
  }, [
    kind,
    kindTodos,
    kindOptions,
    custodyNoIndex,
    orgNameByWorker,
    expiryByWorker,
    nationalityByWorker,
    kanaByWorker,
    messengerByWorker,
  ]);

  // 選んだまとめ方（所属機関別・国籍別、2段のまとめ）で並べたもの
  const noCustodyGroups = useMemo(
    () => groupCustodyRows(noCustodyRows, custodyGroupMode),
    [noCustodyRows, custodyGroupMode],
  );

  // 在留期限アラートの担当者ごとのまとめ（同じ担当者の人数が多い順）。担当者未定はまとめて最後に出す
  const expiryAlertsByTantou = useMemo(() => {
    const groups = new Map<string, typeof expiryAlerts>();
    for (const r of expiryAlerts) {
      const key = r.tantou || "（担当者未定）";
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups.entries()].sort((a, b) => {
      if (a[0] === "（担当者未定）") return 1;
      if (b[0] === "（担当者未定）") return -1;
      return b[1].length - a[1].length;
    });
  }, [expiryAlerts]);

  const run = async (fn: () => Promise<void>, migration = "0102_todos.sql") => {
    try {
      await fn();
      await load();
    } catch (err) {
      setError(dbErrorMessage(err, migration, "保存に失敗しました"));
    }
  };

  // その行だけ書き換えれば足りるときの保存。
  // 一覧全部を読み直すと、入力のたびに画面が固まって文字の反映が遅くなるため、
  // 画面はすぐ書き換えて、保存だけを裏で行う。失敗したときは読み直して元に戻す
  const runOnRow = async (
    id: string,
    patch: Partial<TodoRow>,
    fn: () => Promise<void>,
    migration = "0102_todos.sql",
  ) => {
    setTodos((rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    try {
      await fn();
      setError(null);
    } catch (err) {
      setError(dbErrorMessage(err, migration, "保存に失敗しました"));
      await load();
    }
  };

  const add = () =>
    run(async () => {
      setAdding(true);
      try {
        await insertTodo(createClient(), {
          kind,
          worker_id: newWorkerId || null,
          title: newTitle.trim(),
          todo_no: newNo.trim() || undefined,
        });
        setNewWorkerId("");
        setNewTitle("");
        setNewNo("");
      } finally {
        setAdding(false);
      }
    });

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted">
        <ClipboardList size={14} className="mt-0.5 shrink-0" />
        NotionのTODOの置き換えです。番号は通しで自動採番されます（申請準備からTODO番号を発行したときもここに入ります）。ステータス（経過）の選択肢は「選択肢の編集」からいつでも追加・変更できます。
      </p>

      {error && (
        <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}

      {/* 4つの構成の切り替え（fixedKind 指定時はその構成だけの画面にする） */}
      {!fixedKind && (
      <div className="flex flex-wrap gap-2">
        {TODO_KINDS.map((k) => {
          const active = kind === k;
          const count = todos.filter(
            (t) =>
              !t.deleted_at &&
              t.kind === k &&
              stageOfStatus(t.status, options.filter((o) => o.kind === k)) !== "完了",
          ).length;
          return (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={`rounded-xl border px-3 py-2 text-sm font-bold ${
                active ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-muted"
              }`}
            >
              {k}（残{count}）
            </button>
          );
        })}
      </div>
      )}

      {/* ② 退職の随時報告書は、随時報告書のページと連動して使う */}
      {kind === "退職の随時報告書" && (
        <p className="rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-muted">
          退職の随時報告書には
          <Link href="/resignations" className="mx-1 font-bold text-brand hover:underline">
            随時報告書
          </Link>
          のページがあります。届出書の作成・署名済み届出書の添付・投函の記録はそちらで行い、TODO番号はそのページの「TODO番号」から自動発行できます。ここでは番号と経過の一覧管理だけを行います。
        </p>
      )}

      {/* 申請準備のTODOは、必ず申請準備ページの「新規で申請書類準備」「更新で申請書類準備」から
          登録する（準備中にすると自動でTODOに入る）。手入力の追加フォームは出さない */}
      {kind === "申請準備" && (
        <p className="rounded-xl border border-border bg-background px-3 py-2.5 text-xs leading-relaxed text-muted">
          申請準備のTODOは、
          {fixedKind ? (
            "上の「新規で申請書類準備」「更新で申請書類準備」"
          ) : (
            <>
              <Link href="/workers/renewals" className="mx-0.5 font-bold text-brand hover:underline">
                申請準備
              </Link>
              の「新規で申請書類準備」「更新で申請書類準備」
            </>
          )}
          から登録してください（対応状況を「準備中」にすると自動でここに入り、番号は TODO-2000 から自動で割り当てられます）。
        </p>
      )}

      {kind === PROCEDURE_TODO_KIND && (
        <p className="rounded-xl border border-border bg-background px-3 py-2.5 text-xs leading-relaxed text-muted">
          転出・転入・国民健康保険の加入・国民年金の加入の手続きです。1人につきTODOは1つで、その中で手続きごとに進めます。
          外国人詳細の「住所・保険の手続き（TODO）」から始め、手続きの経過・依頼先・転居先などもそこで入れます（転出を完了にすると転入手続きが自動で足されます）。
          全部の手続きが終わるとTODOも完了になります。
        </p>
      )}

      {/* 追加 */}
      {canEdit && kind !== "申請準備" && kind !== PROCEDURE_TODO_KIND && (
        <Card className="flex flex-wrap items-end gap-2 p-4">
          <label className="flex min-w-[14rem] flex-1 flex-col gap-1">
            <span className="text-[11px] font-bold text-muted">外国人（任意）</span>
            <Combobox
              options={workers}
              value={newWorkerId}
              onChange={setNewWorkerId}
              placeholder="氏名で検索して選択"
            />
          </label>
          <label className="flex min-w-[12rem] flex-[2] flex-col gap-1">
            <span className="text-[11px] font-bold text-muted">
              {kind === "試験の申込" ? "内容" : "内容（任意）"}
            </span>
            {/* 試験の申込は自由入力ではなく3つの内容から選ぶ */}
            {kind === "試験の申込" ? (
              <select
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className={INPUT}
              >
                <option value="">内容を選択</option>
                {EXAM_TODO_TITLES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={`例: ${kind}のTODO`}
                className={INPUT}
              />
            )}
          </label>
          <label className="flex w-28 flex-col gap-1">
            <span className="text-[11px] font-bold text-muted">番号（空で自動）</span>
            <input
              value={newNo}
              onChange={(e) => setNewNo(e.target.value)}
              placeholder="自動"
              className={`${INPUT} text-right tabular-nums`}
            />
          </label>
          <Button icon={<Plus size={15} />} disabled={adding} onClick={() => void add()}>
            {adding ? "追加中…" : "TODOを追加"}
          </Button>
        </Card>
      )}

      {/* 申請前＜入管提出！！＞の人の自動取り込み中の表示 */}
      {kind === "申請準備" && autoImporting && (
        <Card className="border-brand/40 p-4 text-center text-xs text-muted">
          「申請前＜入管提出！！＞」の人を申請準備のTODOに取り込んでいます…（{prepPending.length}件）
        </Card>
      )}

      {/* 「申請前＜入管提出！！＞」の人は自動でTODOに入る。ここに出るのは、
          自動取り込みができなかったとき（権限なし・保存失敗など）の案内と手動取り込み */}
      {kind === "申請準備" && !loading && !autoImporting && prepPending.length > 0 && (
        <Card className="border-brand/40 p-4">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold">
              まだTODOに入っていない「申請前＜入管提出！！＞」の人（{prepPending.length}件）
            </p>
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  void run(async () => {
                    // 取り込めなかった人（番号の重複など）は、まとめて理由を出す
                    const failed: string[] = [];
                    for (const w of prepPending) {
                      try {
                        await ensurePrepTodo(createClient(), {
                          worker_id: w.workerId,
                          title: prepTitleOf(w.situation) || "申請準備",
                          todo_no: w.todoNo || undefined,
                        });
                      } catch (err) {
                        failed.push(
                          `${w.name}: ${err instanceof Error ? err.message : "取り込みに失敗しました"}`,
                        );
                      }
                    }
                    if (failed.length > 0) {
                      throw new Error(
                        `申請準備のTODOに取り込めなかった人がいます。${failed.join(" / ")}`,
                      );
                    }
                  })
                }
                className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-brand-foreground"
              >
                すべてTODOに取り込む
              </button>
            )}
          </div>
          <p className="mb-2 text-[11px] text-muted">
            準備中の人は通常このページを開くと自動でTODOに入ります（申請一覧のTODO番号をそのまま引き継ぎます）。ここに残っている場合は「すべてTODOに取り込む」を押してください。TODOのステータスが「入管へ申請！！」になると申請一覧に表示されます。
          </p>
          <div className="space-y-1">
            {prepPending.map((w) => (
              <div
                key={w.workerId}
                className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-2 py-1.5 text-xs"
              >
                <span className="w-24 shrink-0 font-bold tabular-nums">
                  {w.todoNo || "番号なし"}
                </span>
                <Link
                  href={`/workers/${w.workerId}`}
                  className="min-w-0 flex-1 truncate font-bold text-brand hover:underline"
                >
                  {w.name}
                </Link>
                <span className="truncate text-muted">{w.orgName}</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      void run(async () => {
                        await ensurePrepTodo(createClient(), {
                          worker_id: w.workerId,
                          title: prepTitleOf(w.situation) || "申請準備",
                          todo_no: w.todoNo || undefined,
                        });
                      })
                    }
                    className="shrink-0 rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-brand"
                  >
                    取り込む
                  </button>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 担当者別のボタン。押すと、その担当者のTODOを左（未着手）・右（進行中）の2列で表示する */}
      {kind === "申請準備" && !loading && tantouButtons.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface px-3 py-2.5">
          <p className="mb-1.5 text-[11px] font-bold text-muted">
            担当者別に見る（押すと左に未着手、右に進行中を並べて表示します）
          </p>
          <div className="flex flex-wrap gap-1.5">
            {tantouButtons.map((b) => (
              <button
                key={b.name}
                type="button"
                onClick={() => setBoardTantou((cur) => (cur === b.name ? null : b.name))}
                className={`flex min-w-[9rem] flex-col items-center rounded-xl border-2 px-4 py-2 ${
                  boardTantou === b.name
                    ? "border-brand bg-brand text-brand-foreground"
                    : "border-border bg-background text-foreground hover:border-brand"
                }`}
              >
                {/* 名前を大きく、その下に件数 */}
                <span className="text-base font-bold leading-tight">{b.name}</span>
                <span className={`mt-1 text-[11px] tabular-nums ${boardTantou === b.name ? "text-brand-foreground/90" : "text-muted"}`}>
                  未着手 <span className="font-bold">{b.todo}</span>件・進行中 <span className="font-bold">{b.doing}</span>件
                </span>
              </button>
            ))}
            {boardTantou && (
              <button
                type="button"
                onClick={() => setBoardTantou(null)}
                className="inline-flex items-center self-center rounded-xl border border-border px-4 py-2 text-sm font-bold text-muted"
              >
                一覧に戻る
              </button>
            )}
          </div>
        </div>
      )}

      {/* 書類担当者がまだ決まっていないTODO（この場で担当者を決められる） */}
      {kind === "申請準備" && !loading && noTantouAlerts.length > 0 && (
        <div className="rounded-2xl border border-seal/40 bg-seal/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-bold text-seal">
            <TriangleAlert size={15} />
            書類担当者が決まっていません（{noTantouAlerts.length}件）— 担当者を決めてください
          </p>
          <div className="mt-1.5 space-y-1">
            {noTantouAlerts.map(({ todo: t, orgName, expiry, nationality, content }) => (
              <div key={t.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-seal">
                <span className="font-bold tabular-nums">{displayTodoNo(t.todo_no)}</span>
                {t.worker_id ? (
                  <Link href={`/workers/${t.worker_id}`} className="font-bold hover:underline">
                    {t.worker_name ?? "（外国人）"}
                  </Link>
                ) : (
                  <span className="font-bold">{t.worker_name ?? "（外国人ひも付けなし）"}</span>
                )}
                {nationality && <span className="text-muted">{nationality}</span>}
                {/* 準備の内容（申請準備の詳細で選んだ申請種別。無ければTODOの内容） */}
                {content ? (
                  <span className="rounded bg-surface px-1.5 py-0.5 font-bold text-foreground">{content}</span>
                ) : (
                  <span className="text-muted">準備の内容 未選択</span>
                )}
                {orgName && <span className="text-muted">{orgName}</span>}
                {expiry && <span>在留期限 {expiry}</span>}
                {/* その場で担当者を決められるようにする（TODOの行まで探しに行かなくてよい） */}
                {canEdit && t.worker_id && (
                  <select
                    value=""
                    aria-label={`${displayTodoNo(t.todo_no)}の書類担当者`}
                    onChange={(e) => e.target.value && changeTantou(t, e.target.value)}
                    className="min-h-[32px] rounded-lg border border-seal/40 bg-surface px-2 text-xs font-bold text-foreground focus:border-brand focus:outline-none"
                  >
                    <option value="">担当者を決める</option>
                    {[
                      ...new Set([
                        ...PREP_TANTOU_OPTIONS,
                        ...Object.values(prepTantou).filter(Boolean),
                      ]),
                    ].map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 在留期限まで2ヶ月を切った人のまとめ（急いで申請する必要がある人がひと目で分かるようにする） */}
      {kind === "申請準備" && !loading && expiryAlerts.length > 0 && (
        <div className="rounded-2xl border border-seal/40 bg-seal/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-bold text-seal">
            <TriangleAlert size={15} />
            在留期限まで2ヶ月を切っています（{expiryAlerts.length}件）— 申請を急いでください
          </p>
          {/* 担当者ごとにまとめて表示（同じ担当者の人が多い順。担当者未定は最後） */}
          <div className="mt-1.5 space-y-2">
            {expiryAlertsByTantou.map(([tantou, rows]) => (
              <div key={tantou}>
                <p className="text-xs font-bold text-seal">
                  {tantou}（{rows.length}件）
                </p>
                <ul className="space-y-0.5 pl-6 text-xs text-seal">
                  {rows.map(({ todo: t, expiry }) => (
                    <li key={t.id}>
                      {displayTodoNo(t.todo_no)}　{t.worker_name ?? "（外国人）"}　在留期限 {expiry}（
                      {remainingLabel(expiry, todayStr())}）
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 外国人の名前・書類担当者での絞り込み（申請準備のTODOのみ） */}
      {kind === "申請準備" && !loading && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-w-[14rem] flex-1 items-center gap-1.5 text-xs font-bold text-muted">
            🔍
            <input
              value={nameFilter}
              onChange={(e) => setNameFilter(e.target.value)}
              placeholder="外国人の名前・TODO番号で検索"
              aria-label="外国人の名前・TODO番号で検索"
              className="min-h-[36px] w-full rounded-lg border border-border bg-surface px-2.5 text-sm focus:border-brand focus:outline-none"
            />
          </label>
          {/* 所属機関名で絞り込み（「BASE」など一部でも探せる） */}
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
            書類担当者で絞り込み
            <select
              value={tantouFilter}
              onChange={(e) => setTantouFilter(e.target.value)}
              className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-sm font-bold focus:border-brand focus:outline-none"
            >
              <option value="">すべて</option>
              {/* まだ担当者が決まっていないTODOだけを出す（上のアラートと同じ人たち） */}
              <option value={NO_TANTOU}>担当者未定だけ</option>
              {/* 名簿＋保存済みの名前（名簿から外れた人も選べる） */}
              {[...new Set([...PREP_TANTOU_OPTIONS, ...Object.values(prepTantou).filter(Boolean)])].map(
                (t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ),
              )}
            </select>
          </label>
          {/* 並び順（担当者で絞り込んだまま、在留期限が近い順に並べ替えられる） */}
          <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
            並び順
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as "既定" | "在留期限")}
              className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-sm font-bold focus:border-brand focus:outline-none"
            >
              <option value="既定">登録が新しい順</option>
              <option value="在留期限">在留期限が近い順</option>
            </select>
          </label>
        </div>
      )}

      {/* 預かり番号がまだ出ていない人（原本を預かっていない人）。
          所属機関別・国籍別など、まとめ方を選んで出せる。
          件数が多くなるので、見出しを押して開く形にしている */}
      {kind === "申請準備" && !loading && noCustodyRows.length > 0 && (
        <div className="rounded-2xl border border-border bg-surface px-3 py-2.5">
          <details>
            <summary className="cursor-pointer select-none text-sm font-bold text-muted">
              📦 預かり番号がまだ出ていない人（{noCustodyRows.length}件・
              {custodyGroupCountLabel(custodyGroupMode, noCustodyGroups.length)}）
              — 押すと{custodyGroupMode}に出ます
            </summary>
            <p className="mt-1 text-[11px] text-muted">
              保管ボックスに在留カード・パスポートの預かりが登録されていない人です。預かったら
              <Link href="/custody" className="mx-1 font-bold text-brand hover:underline">
                保管ボックス
              </Link>
              で登録すると、この一覧から消えて行に預かり番号が出ます。
            </p>
            {/* どういうまとめ方で見たいかを選ぶ */}
            <label className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-muted">
              まとめ方
              <select
                value={custodyGroupMode}
                onChange={(e) => setCustodyGroupMode(e.target.value as CustodyGroupMode)}
                className="min-h-[32px] rounded-lg border border-border bg-background px-2 text-xs font-bold focus:border-brand focus:outline-none"
              >
                {CUSTODY_GROUP_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <div className="mt-1.5 space-y-2">
              {noCustodyGroups.map((group) => (
                <div key={group.label}>
                  <p className="text-xs font-bold text-foreground">
                    {group.label}（{group.count}件）
                  </p>
                  {group.sub.map((sub) => (
                    <div key={sub.label} className={sub.label ? "pl-3" : ""}>
                      {/* 2段のまとめのときだけ、中の見出し（国籍・所属機関）を出す */}
                      {sub.label && (
                        <p className="mt-0.5 text-[11px] font-bold text-muted">
                          {sub.label}（{sub.rows.length}件）
                        </p>
                      )}
                      <ul className="space-y-0.5 pl-5 text-xs text-muted">
                        {sub.rows.map(({ todo: t, expiry, nationality, orgName, kana, messenger }) => (
                          <li key={t.id} className="flex flex-wrap items-center gap-x-2">
                            <span className="font-bold tabular-nums">
                              {displayTodoNo(t.todo_no)}
                            </span>
                            {t.worker_id ? (
                              <Link
                                href={`/workers/${t.worker_id}`}
                                className="font-bold text-brand hover:underline"
                              >
                                {t.worker_name ?? "（外国人）"}
                              </Link>
                            ) : (
                              <span className="font-bold">
                                {t.worker_name ?? "（外国人ひも付けなし）"}
                              </span>
                            )}
                            {kana && <span>{kana}</span>}
                            {/* 見出しに出ていないほうだけを行に出す（同じ言葉を繰り返さない） */}
                            {custodyGroupMode === "所属機関別" && nationality && (
                              <span>{nationality}</span>
                            )}
                            {custodyGroupMode === "国籍別" && orgName && <span>{orgName}</span>}
                            {expiry && <span>在留期限 {expiry}</span>}
                            {/* Messengerのリンクが登録されている人は、ここから連絡できる */}
                            {messenger && (
                              <a
                                href={messengerWebUrl(messenger)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-0.5 font-bold text-brand hover:underline"
                              >
                                <MessageCircle size={12} />
                                Messenger
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </details>
        </div>
      )}

      {/* 担当者を選んでいるとき: 左に未着手、右に進行中を並べる（それぞれ別にスクロールできる） */}
      {!loading && boardTantou && (
        <div>
          {/* 担当者名は上に1回だけ出し、各列は「未着手（n件）」「進行中（n件）」にする */}
          <p className="mb-2 text-lg font-bold">{boardTantou}</p>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {(["未着手", "進行中"] as const).map((stage) => {
            const rows = stageRows(stage).filter((t) => (tantouOf(t) || NO_TANTOU) === boardTantou);
            return (
              <Card key={stage} className="flex min-h-0 flex-col p-4">
                <p className="mb-2 text-sm font-bold">
                  {stage}（{rows.length}件）
                </p>
                <div className="max-h-[70vh] min-h-[10rem] space-y-2 overflow-y-auto pr-1">
                  {rows.length === 0 ? (
                    <p className="rounded-xl bg-background p-3 text-center text-xs text-muted">
                      {stage}のTODOはありません。
                    </p>
                  ) : (
                    rows.map((t) => renderTodoItem(t))
                  )}
                </div>
              </Card>
            );
          })}
          </div>
        </div>
      )}

      {/* 試験の代金をまだ受け取っていない人のまとめ（振込のお願い・確認をする相手がひと目で分かるようにする） */}
      {kind === "試験の申込" && !loading && examUnpaid.length > 0 && (
        <div className="rounded-2xl border border-seal/40 bg-seal/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-sm font-bold text-seal">
            <TriangleAlert size={15} />
            試験の代金をまだ受け取っていない人（{examUnpaid.length}人）— 振込をお願いして、受け取ったら各TODOで「本人から代金を受け取った」を押してください
          </p>
          <ul className="mt-1.5 space-y-0.5 pl-6 text-xs text-seal">
            {examUnpaid.map(({ todo: t, no, attempt }) => (
              <li key={t.id}>
                {displayTodoNo(t.todo_no)}　<span className="font-bold">{t.worker_name ?? "（外国人ひも付けなし）"}</span>　{t.title}　{no}回目
                {attempt.fee.trim() && `・代金 ${attempt.fee}`}
                {attempt.applied || attempt.applied_on
                  ? `・申込済（${attempt.applied_on || "日付未登録"}）`
                  : "・未申込（代金待ち）"}
                {attempt.deferred && !attempt.fee_received && "・後払いの指示あり"}
                {attempt.exam_date && `・試験日 ${attempt.exam_date}`}
                {/* 本人の国籍に合わせた口座案内の画像をその場でコピーして送れる */}
                <BankAccountGuideCopyButton
                  nationality={t.worker_id ? (nationalityByWorker[t.worker_id] ?? "") : ""}
                  className="ml-1.5 align-middle"
                />
              </li>
            ))}
          </ul>
          <div className="mt-2">
            {/* 上の行のボタンで本人の国籍の画像をコピーできる。ここは言語を選んでコピーする用 */}
            <ExamFeeAccountCard compact />
          </div>
        </div>
      )}

      {/* 左に未着手、右に進行中を並べ、完了はその下に出す（見出しを押すと開閉できる）。
          幅の狭い画面では、今までどおり縦に並ぶ */}
      {loading ? (
        <Card className="p-6 text-center text-sm text-muted">読み込み中…</Card>
      ) : boardTantou ? null : kind === "試験の申込" ? (
        /* 試験の申込: カードの中身（アカウント・申込・本人の情報・職歴）が多いので、
           2列に分けず1列の幅いっぱいに出す。区分（進行中・未着手・完了）はボタンで切り替える */
        <>
          {/* アプリケーションNo.の申込と試験の申込は進み方が違うので、分けて見られるようにする */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "", label: "すべて" },
                { key: "appno", label: "アプリケーションNo.の申込" },
                { key: "exam", label: "試験の申込（1号・2号の農業試験）" },
              ] as const
            ).map((g) => {
              const active = examGroup === g.key;
              const n = kindTodos.filter(
                (t) => stageOfStatus(t.status, kindOptions) !== "完了" && (!g.key || examGroupOf(t) === g.key),
              ).length;
              return (
                <button
                  key={g.key || "all"}
                  type="button"
                  onClick={() => setExamGroup(g.key)}
                  aria-pressed={active}
                  title="完了していないTODOの件数"
                  className={`min-h-[36px] rounded-xl border-2 px-3 text-xs font-bold ${
                    active
                      ? g.key === "appno"
                        ? "border-violet-600 bg-violet-600 text-white"
                        : "border-brand bg-brand text-brand-foreground"
                      : g.key === "appno"
                        ? "border-violet-300 bg-violet-50 text-violet-700"
                        : "border-border bg-surface text-muted"
                  }`}
                >
                  {g.label}（{n}）
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {TODO_STAGES.map((stage) => {
              const active = examStage === stage;
              return (
                <button
                  key={stage}
                  type="button"
                  onClick={() => setExamStage(stage)}
                  aria-pressed={active}
                  className={`min-h-[36px] rounded-full border px-4 text-sm font-bold ${
                    active ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface text-muted"
                  }`}
                >
                  {stage} {stageRows(stage).length}
                </button>
              );
            })}
            {/* 試験日を過ぎたのに合否が未確認の申込（件数があるときは赤で目立たせる） */}
            <button
              type="button"
              onClick={() => setExamStage(EXAM_RESULT_STAGE)}
              aria-pressed={examStage === EXAM_RESULT_STAGE}
              title="試験日を過ぎたのに合格か不合格かがまだ入っていない申込です。合否を入れると消えます"
              className={`min-h-[36px] rounded-full border px-4 text-sm font-bold ${
                examStage === EXAM_RESULT_STAGE
                  ? "border-seal bg-seal text-seal-foreground"
                  : examResultRows.length > 0
                    ? "border-seal/60 bg-seal/10 text-seal"
                    : "border-border bg-surface text-muted"
              }`}
            >
              {EXAM_RESULT_STAGE} {examResultRows.length}
            </button>
          </div>
          {examStage === EXAM_RESULT_STAGE ? (
            <Card className="p-4">
              <p className="text-sm font-bold text-muted">
                {EXAM_RESULT_STAGE}（{examResultRows.length}件）— 試験日を過ぎたのに合否が未確認の申込です。確認が遅れているもの（試験日が古いもの）から並べています。各TODOの「申込（回ごと）」で合否を入れると消えます。
              </p>
              <div className="mt-2">
                {examResultRows.length === 0 ? (
                  <p className="rounded-xl bg-background p-3 text-center text-xs text-muted">
                    試験結果の確認が必要な申込はありません。
                  </p>
                ) : (
                  <div className="space-y-2">{examResultRows.map((t) => renderTodoItem(t))}</div>
                )}
              </div>
            </Card>
          ) : (
            stageCard(examStage)
          )}
        </>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {(["未着手", "進行中"] as const).map((stage) => stageCard(stage))}
          </div>
          {stageCard("完了")}
        </>
      )}

      {/* 削除フォルダ（ごみ箱）。削除したTODOを30日間保存し、復元・完全削除できる */}
      {!loading && trashedTodos.length > 0 && (
        <details className="rounded-2xl border border-border bg-surface p-4">
          <summary className="cursor-pointer select-none text-sm font-bold text-muted">
            🗑 削除フォルダ（{trashedTodos.length}件）— {TODO_TRASH_DAYS}
            日間保存し、その後完全に削除されます
          </summary>
          <div className="mt-3 space-y-1.5">
            {trashedTodos.map((t) => {
              // 削除日から今日までの経過日数（日付単位）で残り日数を出す
              const daysLeft = t.deleted_at
                ? Math.max(
                    0,
                    TODO_TRASH_DAYS -
                      Math.floor(
                        (new Date(todayStr()).getTime() -
                          new Date(t.deleted_at.slice(0, 10)).getTime()) /
                          86400000,
                      ),
                  )
                : TODO_TRASH_DAYS;
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-2 py-1.5 text-xs"
                >
                  <span className="shrink-0 font-bold tabular-nums">
                    {displayTodoNo(t.todo_no) || "番号なし"}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-bold">{t.worker_name ?? ""}</span>
                    {t.worker_name && "　"}
                    {t.title || "（内容なし）"}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted">
                    削除 {(t.deleted_at ?? "").slice(0, 10)}・あと{daysLeft}日で完全削除
                  </span>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void run(
                            () => restoreTodo(createClient(), t.id),
                            "0108_todos_soft_delete.sql",
                          )
                        }
                        className="shrink-0 rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-brand"
                      >
                        復元
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `TODO No.${t.todo_no}（${t.worker_name ?? (t.title || "内容なし")}）を今すぐ完全に削除します。元に戻せません。よろしいですか？`,
                            )
                          ) {
                            void run(() => purgeTodo(createClient(), t.id));
                          }
                        }}
                        className="shrink-0 rounded-lg border border-border px-2 py-1 text-[11px] font-bold text-seal"
                      >
                        完全に削除
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}

      {/* ステータス（経過）の選択肢の編集。状況に応じて随時変更してそのまま運用できる */}
      {canEdit && !loading && (
        <details className="rounded-2xl border border-border bg-surface p-4">
          <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-bold text-muted">
            <Settings2 size={15} />
            選択肢の編集（{kind}・チェック）
          </summary>
          <div className="mt-3 space-y-4">
            <OptionsEditor
              label={`${kind}のステータス（経過）`}
              kind={kind}
              options={kindOptions}
              onChanged={load}
              onError={setError}
            />
            <OptionsEditor
              label="チェックのステータス（経過が「〜チェック中」のときの確認）"
              kind={TODO_CHECK_KIND}
              options={checkOptions}
              onChanged={load}
              onError={setError}
            />
          </div>
        </details>
      )}

    </div>
  );
}

// 在留期限の表示（太字で誰の期限かすぐ分かるようにする）。
// 残り2ヶ月を切った人・すでに過ぎた人は赤いアラートにして、申請を急ぐ必要が分かるようにする
function ResidenceExpiryBadge({ expiry }: { expiry: string }) {
  if (!expiry) {
    return <span className="shrink-0 text-[11px] text-muted">在留期限 未登録</span>;
  }
  const today = todayStr();
  const remaining = remainingLabel(expiry, today);
  if (isExpiryWithinTwoMonths(expiry, today)) {
    return (
      <span className="flex shrink-0 items-center gap-1 rounded-full bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal">
        <TriangleAlert size={12} />
        在留期限 {expiry}（{remaining}）
      </span>
    );
  }
  return (
    <span className="shrink-0 text-[11px] font-bold text-foreground">
      在留期限 {expiry}
      <span className="ml-1 font-normal text-muted">（{remaining}）</span>
    </span>
  );
}

// 申請準備の詳細画面を最後に開いてから何日か。
// 入管へ申請まで進んでいないのに2週間以上開いていなければ赤いアラートにして、放置に気づけるようにする
function PrepOpenedBadge({ openedAt }: { openedAt: string }) {
  const info = prepOpenedInfo(openedAt, todayStr());
  if (info.stale) {
    return (
      <span
        title={`申請準備の詳細を${PREP_STALE_DAYS}日以上開いていません。進捗を確認してください`}
        className="flex shrink-0 items-center gap-1 rounded-full bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal"
      >
        <TriangleAlert size={12} />
        {info.label}・{PREP_STALE_DAYS}日以上未確認
      </span>
    );
  }
  return <span className="shrink-0 text-[11px] text-muted">{info.label}</span>;
}

// 必要書類がどれだけ揃ったか（0%〜100%）。100%になったら緑にして、揃った人がひと目で分かるようにする
function PrepProgressBadge({ progress }: { progress: PrepProgress | null }) {
  if (!progress || progress.total === 0) {
    return (
      <span className="shrink-0 text-[11px] text-muted">
        書類 —（申請種別が未選択です）
      </span>
    );
  }
  const done = progress.percent >= 100;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span className="block h-1.5 w-16 overflow-hidden rounded-full bg-border">
        <span
          className={`block h-full rounded-full ${done ? "bg-status-approved-fg" : "bg-brand"}`}
          style={{ width: `${progress.percent}%` }}
        />
      </span>
      <span className={`text-[11px] font-bold ${done ? "text-status-approved-fg" : "text-muted"}`}>
        書類 {progress.percent}%（{progress.done}/{progress.total}件）
      </span>
    </span>
  );
}

function TodoItem({
  todo,
  statusOptions,
  checkOptions,
  canEdit,
  agents = [],
  orgName = "",
  custodyNo = null,
  tantou = "",
  messenger = "",
  residenceExpiry = "",
  prepOpenedAt = "",
  progress = null,
  onChangeTantou,
  prepHref,
  jobFlows = [],
  mailings = [],
  workers = [],
  onChange,
  onDelete,
}: {
  todo: TodoRow;
  statusOptions: TodoStatusOption[];
  checkOptions: TodoStatusOption[];
  canEdit: boolean;
  agents?: string[]; // 申請取次士の名簿（申請準備のTODOで選ぶ）
  orgName?: string; // 申請準備の所属機関名（転職先→現在の順）
  custodyNo?: number | null; // 保管ボックスの預かり番号（預かり中でなければ null）
  tantou?: string; // 書類担当者（申請準備の担当者）
  messenger?: string; // 外国人の Messenger のリンク（'' = 未登録）
  residenceExpiry?: string; // 在留期限（'' = 未登録）
  prepOpenedAt?: string; // 申請準備の詳細画面を最後に開いた日時（'' = 記録なし）
  progress?: PrepProgress | null; // 必要書類がどれだけ揃ったか
  onChangeTantou?: (v: string) => void;
  prepHref?: string; // 申請準備の詳細（書類チェックリスト）のページ
  jobFlows?: JobFlowRow[]; // あっせん有りのときに出す、求人への採用の流れ
  mailings?: MailingSummary[]; // 同じTODO番号の郵送請求（判定記録）の状況
  workers?: { id: string; label: string }[]; // 外国人の候補（ひも付けし直すときに使う）
  onChange: (
    patch: Partial<
      Pick<
        TodoRow,
        | "todo_no"
        | "worker_id"
        | "title"
        | "status"
        | "check_status"
        | "assen"
        | "assen_note"
        | "waiting_note"
        | "agent_name"
        | "self_apply"
        | "exam"
      >
    >,
  ) => void;
  onDelete: () => void;
}) {
  const [no, setNo] = useState(todo.todo_no);
  const [title, setTitle] = useState(todo.title);
  const [assenNote, setAssenNote] = useState(todo.assen_note ?? "");
  // 「必要な書類まち」のときに何の書類を待っているか
  const [waitingNote, setWaitingNote] = useState(todo.waiting_note ?? "");
  const [prevWaitingNote, setPrevWaitingNote] = useState(todo.waiting_note ?? "");
  if ((todo.waiting_note ?? "") !== prevWaitingNote) {
    setPrevWaitingNote(todo.waiting_note ?? "");
    setWaitingNote(todo.waiting_note ?? "");
  }

  const selectFor = (
    value: string,
    opts: TodoStatusOption[],
    onSelect: (v: string) => void,
    extraEmptyLabel?: string,
  ) => (
    <select
      value={value}
      onChange={(e) => onSelect(e.target.value)}
      disabled={!canEdit}
      className={`${INPUT} min-w-0`}
    >
      {extraEmptyLabel !== undefined && <option value="">{extraEmptyLabel}</option>}
      {/* 選択肢から消された（または自由入力の）値もそのまま残す */}
      {value && !opts.some((o) => o.name === value) && <option value={value}>{value}</option>}
      {TODO_STAGES.map((stage) => {
        const group = opts.filter((o) => o.stage === stage);
        return group.length > 0 ? (
          <optgroup key={stage} label={stage}>
            {group.map((o) => (
              <option key={o.id} value={o.name}>
                {o.name}
              </option>
            ))}
          </optgroup>
        ) : null;
      })}
    </select>
  );

  return (
    <div className="rounded-xl border border-border bg-background p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {/* 番号（編集可） */}
        <input
          value={no}
          onChange={(e) => setNo(e.target.value)}
          onBlur={() => {
            if (no.trim() && no.trim() !== todo.todo_no) onChange({ todo_no: no.trim() });
            else setNo(todo.todo_no);
          }}
          disabled={!canEdit}
          aria-label="TODO番号"
          className="w-28 rounded-lg border border-border bg-surface px-2 py-1 text-center text-sm font-bold tabular-nums"
        />
        {/* 「TODO-番号：内容　準備中」の形でコピー（Notionやメッセージへの貼り付け用） */}
        {todo.kind === "申請準備" && <CopyTodoLineButton todo={todo} />}
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
          {todo.worker_id ? (
            <>
              <Link href={`/workers/${todo.worker_id}`} className="truncate font-bold text-brand hover:underline">
                {todo.worker_name ?? "（外国人）"}
              </Link>
              {/* Messengerのリンクが登録されている人は、名前の横から連絡できる */}
              {messenger && (
                <a
                  href={messengerWebUrl(messenger)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-brand/40 px-2 py-0.5 text-[10px] font-bold text-brand hover:bg-brand/10"
                >
                  <MessageCircle size={11} />
                  Messenger
                </a>
              )}
              {/* 申請準備の所属機関（転職先。未設定なら現在の所属機関）。薄い字だと見落とすので濃い太字で出す */}
              {orgName && <span className="truncate text-xs font-bold text-foreground">{orgName}</span>}
              {/* 保管ボックスに在留カード・パスポートを預かっている人は預かり番号を赤で出す */}
              {custodyNo != null && (
                <span className="shrink-0 rounded-full border border-seal px-2 py-0.5 text-[10px] font-bold text-seal">
                  預かり番号 {formatStorageNo(custodyNo)}
                </span>
              )}
              {/* 必要な書類・賃金・雇用契約書・日付はすべてこの詳細ボタンにまとめた */}
              {todo.kind === "申請準備" && prepHref && (
                <Link
                  href={prepHref}
                  className="inline-flex min-h-[32px] shrink-0 items-center rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-foreground"
                >
                  {/* 押してから次の画面が出るまで「開いています…」と出す（待つあいだの二度押しを防ぐ） */}
                  <PendingLinkLabel>📋 申請書類の準備状況の詳細</PendingLinkLabel>
                </Link>
              )}
              {/* 在留期限（太字）と、残り2ヶ月を切ったときのアラート */}
              {todo.kind === "申請準備" && (
                <ResidenceExpiryBadge expiry={residenceExpiry} />
              )}
              {/* 申請準備の詳細を最後に開いてから何日か（入管へ申請済み・完了には出さない） */}
              {todo.kind === "申請準備" &&
                showsPrepOpened(todo.status, stageOfStatus(todo.status, statusOptions)) && (
                  <PrepOpenedBadge openedAt={prepOpenedAt} />
                )}
              {/* 書類待ちの内容を名前のそばに出し、一目で何を待っているか分かるようにする */}
              {todo.kind === "申請準備" && isWaitingDocsStatus(todo.status) && (todo.waiting_note ?? "").trim() && (
                <span className="rounded-full bg-status-notice-bg px-2 py-0.5 text-[11px] font-bold text-status-notice-fg">
                  書類待ち: {todo.waiting_note}
                </span>
              )}
              {/* 必要書類が何%揃ったか */}
              {todo.kind === "申請準備" && <PrepProgressBadge progress={progress} />}
              {/* 住所・保険の手続き: 何の手続きか・誰にいつ依頼したか */}
              {/* 住所・保険の手続き: 中の手続きごとの経過（と依頼先） */}
              {todo.kind === PROCEDURE_TODO_KIND &&
                procedureStepsSummary(normalizeProcedureSteps(todo.procedure_steps)).map((st) => (
                  <span
                    key={st.key}
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      st.status === "完了"
                        ? "bg-status-approved-bg text-status-approved-fg"
                        : st.status === "キャンセル"
                          ? "bg-background text-muted line-through"
                          : st.status === "依頼中"
                            ? "bg-status-notice-bg text-status-notice-fg"
                            : "bg-seal/10 text-seal"
                    }`}
                  >
                    {st.label} {st.status}
                    {st.status === "依頼中" && st.requestedTo ? `（${st.requestedTo}）` : ""}
                  </span>
                ))}
            </>
          ) : canEdit ? (
            /* ひも付けが無いTODOは外国人詳細のTODO欄に出てこないので、ここで結び付ける */
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="shrink-0 text-xs font-bold text-seal">外国人ひも付けなし</span>
              <span className="min-w-[14rem] flex-1">
                <Combobox
                  options={workers}
                  value=""
                  onChange={(id) => id && onChange({ worker_id: id })}
                  placeholder="氏名で検索して結び付ける"
                />
              </span>
            </span>
          ) : (
            <span className="text-xs text-muted">外国人ひも付けなし</span>
          )}
        </span>
        {canEdit && (
          <button type="button" aria-label="削除" onClick={onDelete} className="shrink-0 text-seal">
            <Trash2 size={15} />
          </button>
        )}
      </div>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {todo.kind === "申請準備" ? (
          /* 申請準備の内容は自由入力ではなく、申請登録と同じ申請内容の候補から選ぶ。
             「※本人申請」の候補を選ぶと本人申請にもチェックが入る */
          <select
            value={title}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value;
              setTitle(v);
              const choice = APPLICATION_CONTENT_CHOICES.find((c) => c.label === v);
              onChange({ title: v, ...(choice?.selfApply ? { self_apply: true } : {}) });
              // 申請準備の詳細（書類チェックリスト）の「申請種別」も同じ内容にそろえる。
              // 0121 が未適用でも内容の変更そのものは通すよう、失敗しても止めない
              if (choice && todo.worker_id) {
                void upsertPrepAppContent(
                  createClient(),
                  todo.worker_id,
                  todo.todo_no,
                  choice.prepSituation,
                  appTypeOfPrepSituation(choice.prepSituation),
                ).catch(() => undefined);
              }
            }}
            aria-label="申請の内容"
            className={`${INPUT} min-w-0`}
          >
            <option value="">内容を選択</option>
            {/* 旧の自由入力の値（「申請準備」など）もそのまま残す */}
            {title && !APPLICATION_CONTENT_CHOICES.some((c) => c.label === title) && (
              <option value={title}>{title}</option>
            )}
            {APPLICATION_CONTENT_CHOICES.map((c) => (
              <option key={c.label} value={c.label}>
                {c.label}
              </option>
            ))}
          </select>
        ) : todo.kind === "試験の申込" ? (
          /* 試験の申込の内容は自由入力ではなく3つの内容から選ぶ */
          <select
            value={title}
            disabled={!canEdit}
            onChange={(e) => {
              setTitle(e.target.value);
              onChange({ title: e.target.value });
            }}
            aria-label="試験の申込の内容"
            className={`${INPUT} min-w-0`}
          >
            <option value="">内容を選択</option>
            {/* 旧の自由入力の値もそのまま残す */}
            {title && !EXAM_TODO_TITLES.some((t) => t === title) && (
              <option value={title}>{title}</option>
            )}
            {EXAM_TODO_TITLES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        ) : (
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title !== todo.title) onChange({ title });
            }}
            disabled={!canEdit}
            placeholder="内容"
            className={`${INPUT} min-w-0`}
          />
        )}
        {selectFor(
          todo.status,
          // 試験の申込のステータスは「未着手」の区分には「未着手」と「本人からの試験受験希望あり」（0238）だけを出す
          todo.kind === "試験の申込"
            ? statusOptions.filter((o) => o.stage !== "未着手" || EXAM_NOT_STARTED_SHOWN.has(o.name))
            : statusOptions,
          (v) => onChange({ status: v }),
        )}
      </div>
      {/* 「必要な書類まち」のときは、何の書類を待っているかを記入できる（申請準備の詳細・A4印刷のメモにも出る） */}
      {todo.kind === "申請準備" && isWaitingDocsStatus(todo.status) && (
        <label className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold text-status-notice-fg">
          何の書類待ち？
          <input
            value={waitingNote}
            onChange={(e) => setWaitingNote(e.target.value)}
            onBlur={() => {
              if (waitingNote.trim() !== (todo.waiting_note ?? "")) onChange({ waiting_note: waitingNote.trim() });
            }}
            disabled={!canEdit}
            placeholder="例: 課税証明書（本人が市役所で取得中）"
            className={`${INPUT} min-w-[14rem] flex-1 font-normal text-foreground`}
          />
        </label>
      )}
      {/* 経過が「〜チェック中」のときは確認ステータスも出す */}
      {isCheckingStatus(todo.status) && (
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[11px] font-bold text-muted">チェック</span>
          {selectFor(todo.check_status ?? "", checkOptions, (v) => onChange({ check_status: v }), "未選択")}
        </div>
      )}

      {/* 試験の申込のTODO: 希望する受験内容・申込日・試験日・アプリケーションNo.・
          プロメトリックID・ログイン先メール・外国人詳細からの必要データ・職歴 */}
      {todo.kind === "試験の申込" && (
        <ExamTodoSection
          todo={todo}
          canEdit={canEdit}
          onChangeExam={(exam) => onChange({ exam })}
        />
      )}

      {/* 申請準備のTODO: 申請取次士・本人申請、あっせんの有無、チェック後の訂正記録 */}
      {todo.kind === "申請準備" && (
        <div className="mt-2 space-y-2 border-t border-dashed border-border pt-2">
          {/* 書類担当者（申請準備の担当者）・申請取次士・本人申請でするかの記録 */}
          <div className="flex flex-wrap items-center gap-3">
            {onChangeTantou && (
              <label className="flex items-center gap-2 text-[11px] font-bold text-muted">
                書類担当者
                <select
                  value={tantou}
                  disabled={!canEdit}
                  onChange={(e) => onChangeTantou(e.target.value)}
                  className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs"
                >
                  <option value="">未定</option>
                  {/* 名簿から外れた保存済みの名前も選択肢として残す */}
                  {tantou &&
                    !PREP_TANTOU_OPTIONS.includes(
                      tantou as (typeof PREP_TANTOU_OPTIONS)[number],
                    ) && <option value={tantou}>{tantou}</option>}
                  {PREP_TANTOU_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 text-[11px] font-bold text-muted">
              申請取次士
              <select
                value={todo.agent_name ?? ""}
                disabled={!canEdit}
                onChange={(e) => onChange({ agent_name: e.target.value })}
                className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs"
              >
                <option value="">未定</option>
                {/* 名簿から外れた保存済みの名前も選択肢として残す */}
                {todo.agent_name && !agents.includes(todo.agent_name) && (
                  <option value={todo.agent_name}>{todo.agent_name}</option>
                )}
                {agents.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-bold">
              <input
                type="checkbox"
                checked={todo.self_apply ?? false}
                disabled={!canEdit}
                onChange={(e) => onChange({ self_apply: e.target.checked })}
                className="h-4 w-4"
              />
              本人申請でする
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="shrink-0 text-[11px] font-bold text-muted">あっせん</span>
            <select
              value={todo.assen ?? ""}
              onChange={(e) => onChange({ assen: e.target.value })}
              disabled={!canEdit}
              className="min-h-[36px] rounded-lg border border-border bg-surface px-2 text-xs"
            >
              <option value="">未設定</option>
              <option value="あり">あり（求人からの採用）</option>
              <option value="なし">なし</option>
            </select>
          </div>
          {todo.assen === "なし" && (
            <label className="block">
              <span className="text-[11px] font-bold text-muted">
                どのような経緯での申請書類作成か（あっせん無しの場合に記入）
              </span>
              <textarea
                value={assenNote}
                onChange={(e) => setAssenNote(e.target.value)}
                onBlur={() => {
                  if (assenNote !== (todo.assen_note ?? "")) onChange({ assen_note: assenNote });
                }}
                disabled={!canEdit}
                rows={2}
                placeholder="例: 知人の紹介で本人から直接依頼があり、会社と面談のうえ雇用が決まった など"
                className={`${INPUT} mt-0.5 w-full py-2`}
              />
            </label>
          )}
          {todo.assen === "あり" && (
            <div className="rounded-lg bg-background p-2">
              <p className="mb-1 text-[11px] font-bold text-muted">
                求人への採用の一連の流れ（求職管理簿から）
              </p>
              {jobFlows.length === 0 ? (
                <p className="text-[11px] text-muted">
                  この外国人の応募（求職管理簿）が見つかりません。
                  <Link href="/jobs" className="mx-1 font-bold text-brand hover:underline">
                    求職一覧を開く →
                  </Link>
                  から応募・採用を登録してください。
                </p>
              ) : (
                <div className="space-y-1">
                  {jobFlows.map((f) => (
                    <p key={f.id} className="text-[11px] leading-relaxed">
                      <span className="font-bold">{f.orgName}</span>
                      {f.postingJobType && `（${f.postingJobType}）`}
                      求人受付日 {f.postingReceivedOn ?? "—"} → 紹介年月日 {f.applied_on} →{" "}
                      {f.result === "採用" ? "採用年月日" : f.result} {f.result_on ?? "—"}
                    </p>
                  ))}
                  <p className="text-[10px] text-muted">
                    これらの日付は特定技能支援計画書の日付計算のカレンダーにも載せる予定です。
                  </p>
                </div>
              )}
            </div>
          )}
          {/* 郵送請求・日付計算・訂正記録はボタンにして、行が長くならないようにする */}
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/mailing?q=${encodeURIComponent(todo.worker_name || todo.todo_no)}`}
              className={ROW_LINK}
            >
              📮 郵送請求{mailings.length > 0 && `（${mailings.length}件）`}
            </Link>
            {todo.worker_id && (
              <Link
                href={`/todos/plan-dates?workerId=${todo.worker_id}&todo=${encodeURIComponent(todo.todo_no)}`}
                className={ROW_LINK}
              >
                📅 支援計画書の日付計算
              </Link>
            )}
            <Link href={`/todos/corrections/${todo.id}`} className={ROW_LINK}>
              📝 申請書類の訂正記録
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

// 「TODO-番号：内容　準備中」の形でコピーするボタン。
// 登録後の番号は TODO-数字 で表示し、そのまま貼り付けて使えるようにする
function CopyTodoLineButton({ todo }: { todo: TodoRow }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = `${displayTodoNo(todo.todo_no)}：${todo.title || "申請準備"}　準備中`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* クリップボード非対応時は何もしない */
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label="TODO番号と内容をコピー"
      title="「TODO-番号：内容　準備中」の形でコピー"
      className="shrink-0 text-muted hover:text-brand"
    >
      {copied ? <Check size={14} className="text-status-approved-fg" /> : <Copy size={14} />}
    </button>
  );
}

// ステータス（経過）の選択肢の編集。名前を書き換えて欄の外を押すと保存、×で削除、追加もできる
function OptionsEditor({
  label,
  kind,
  options,
  onChanged,
  onError,
}: {
  label: string;
  kind: TodoStatusOption["kind"];
  options: TodoStatusOption[];
  onChanged: () => Promise<void> | void;
  onError: (m: string) => void;
}) {
  const [newName, setNewName] = useState("");
  const [newStage, setNewStage] = useState<TodoStage>("進行中");

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      await onChanged();
    } catch (err) {
      onError(dbErrorMessage(err, "0102_todos.sql", "選択肢の保存に失敗しました"));
    }
  };

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <p className="mb-2 text-xs font-bold text-muted">{label}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TODO_STAGES.map((stage) => (
          <div key={stage}>
            <p className="mb-1 text-[11px] font-bold text-muted">{stage}</p>
            <div className="space-y-1">
              {options
                .filter((o) => o.stage === stage)
                .map((o) => (
                  <OptionRow
                    key={o.id}
                    option={o}
                    onRename={(name) => run(() => renameTodoStatusOption(createClient(), o.id, name))}
                    onDelete={() => {
                      if (window.confirm(`選択肢「${o.name}」を削除します。よろしいですか？（この選択肢が入っているTODOの表示はそのまま残ります）`)) {
                        void run(() => deleteTodoStatusOption(createClient(), o.id));
                      }
                    }}
                  />
                ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          value={newStage}
          onChange={(e) => setNewStage(e.target.value as TodoStage)}
          className={`${INPUT} w-28`}
        >
          {TODO_STAGES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="新しい選択肢の名前"
          className={`${INPUT} min-w-0 flex-1`}
        />
        <button
          type="button"
          disabled={!newName.trim()}
          onClick={() => {
            const name = newName.trim();
            void run(async () => {
              await insertTodoStatusOption(createClient(), {
                kind,
                stage: newStage,
                name,
                sort_no: options.filter((o) => o.stage === newStage).length + 1,
              });
              setNewName("");
            });
          }}
          className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-2 text-xs font-bold text-brand disabled:opacity-50"
        >
          <Plus size={13} />
          追加
        </button>
      </div>
    </div>
  );
}

function OptionRow({
  option,
  onRename,
  onDelete,
}: {
  option: TodoStatusOption;
  onRename: (name: string) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(option.name);
  return (
    <div className="flex items-center gap-1">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          const v = name.trim();
          if (v && v !== option.name) onRename(v);
          else setName(option.name);
        }}
        className="min-h-[34px] w-full min-w-0 rounded-lg border border-border bg-surface px-2 text-xs"
      />
      <button type="button" aria-label="この選択肢を削除" onClick={onDelete} className="shrink-0 text-seal">
        <Trash2 size={13} />
      </button>
    </div>
  );
}

"use client";

import { PrepMailingLink, pickPrepMailingRecord } from "@/components/mailing/PrepMailingLink";
import { listMailingFiles } from "@/lib/supabase/queries/mailing-files";
import { getMailingFilePreviewUrl } from "@/app/(app)/mailing/actions";
import { listOrganizationFiles } from "@/lib/supabase/queries/organization-files";
import { getOrgFilePreviewUrl } from "@/app/(app)/organizations/actions";
import { receivedCertFilesFor } from "@/lib/mailing-attachments";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Mail,
  Plus,
  Trash2,
  TriangleAlert,
  Upload,
  X,
  Link2,
  IdCard,
  Printer,
  StickyNote,
  Check,
} from "lucide-react";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { buildSubmissionListPdf, canFillSubmissionPdf } from "@/lib/submission-pdf";
import type { ReactNode } from "react";
import { SuisenFormPanel } from "@/components/workers/SuisenFormPanel";
import { blobToPdfPart, mergePdfParts, rasterizePdfInBrowser, type PdfPart } from "@/lib/pdf-merge";
import { applyBundleChoices, PREP_BUNDLE_CHOOSE_IDS, prepBundleFileName, prepBundlePlan } from "@/lib/prep-docs-bundle";

// まとめる PDF に入れるファイル（申請準備に添付したもの・証明書類の請求に届いた証明書）
interface BundleFile {
  key: string; // prep:<id> / mail:<id> / org:<id>
  id: string;
  name: string;
  // org は所属機関に登録した添付（在留資格変更許可申請書の別紙・協議会の加入通知書）、
  // support は登録支援機関の全員共通の添付（人材サービス総合サイトの画面）
  source: "prep" | "mailing" | "org" | "support";
  link: boolean; // リンクで登録した書類（PDF にはまとめられない）
}
import { PostApplyList } from "@/components/workers/PostApplyList";
import { PrepPdfCheck } from "@/components/workers/PrepPdfCheck";
import { publishPrepAppContent } from "@/components/workers/PrepAppContentBadge";
import { isIssueOnlyDocDone } from "@/lib/post-apply";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { Ssw2Instructees } from "@/components/workers/Ssw2Instructees";
import { SSW2_PLEDGE_GUIDE_HREF } from "@/lib/ssw2-pledge-guide";
import { WorkerCertDocRows } from "@/components/workers/WorkerCertDocRows";
import { Jisshu2Section } from "@/components/workers/Jisshu2Section";
import { BankAccountGuideCard } from "@/components/BankAccountGuide";
import { PrepReminderField } from "@/components/workers/PrepReminderField";
import {
  WorkerRenewalFields,
  type RenewalFieldsWorker,
} from "@/components/workers/WorkerRenewalFields";
import { createClient } from "@/lib/supabase/client";
import { CopyButton } from "@/components/ui/CopyButton";
import { fetchWorkerSituationInfo, updateWorker } from "@/lib/supabase/queries/workers";
import { listOnboardingDocs } from "@/lib/supabase/queries/onboarding";
import { onWorkerDocsChanged } from "@/lib/worker-docs-changed";
import {
  isNonTransferable,
  isPriorAppDoc,
  manualDocYearNote,
  PRIOR_YEAR_DOC_IDS,
  priorApplicationText,
} from "@/lib/prior-application";
import { previousChecklist, priorDocYear, priorDocYearNote } from "@/lib/prior-prep-docs";
import { PriorApplicationCard, usePriorApplication } from "./PriorApplicationCard";
import {
  deletePrepChecklist,
  EMPTY_PREP_DOC_STATUS,
  listPrepChecklists,
  listPrepDocStatuses,
  updatePrepChecklistExtras,
  updatePrepChecklistTodoNo,
  upsertPrepChecklist,
  upsertPrepDocStatus,
  type PrepChecklistRow,
  type PrepDocStatusInput,
} from "@/lib/supabase/queries/application-prep";
import {
  deleteTodo,
  insertTodo,
  listTodoStatusOptions,
  renameTodoNo,
  type TodoRow,
  ensurePrepTodo,
  updateTodo,
} from "@/lib/supabase/queries/todos";
import { isImmigrationAppliedStatus, normalizeTodoKey, type TodoStatusOption } from "@/lib/todo";
import { listJudgmentRecordsByWorker } from "@/lib/supabase/queries/tax-office";
import type { JudgmentRecord } from "@/lib/tax-cert";
import { MailingRecordSummary } from "@/components/mailing/MailingRecordSummary";
import {
  JointApplicationField,
  PrepAddressField,
  PrepMemoField,
  PrepAssenSection,
  PrepEmploymentSection,
  PrepOrgInfo,
  PrepSignStatusField,
  PrepTodoStatusField,
  PrepWageSummary,
  SavedPlanDatesSection,
  PrepPensionSummary,
} from "@/components/workers/ApplicationPrepExtras";
import { dbErrorMessage } from "@/lib/errors";
import { nenkinMissingFields, type NenkinFormData, type NenkinMissingField } from "@/lib/nenkin-form";
import { isCertDocKeyOf } from "@/lib/cert-exam";
import { listActiveCustodyNoByWorker } from "@/lib/supabase/queries/custody";
import { formatStorageNo } from "@/lib/custody";
import {
  STAMP_FEE_PAYERS,
  autoStampFeePayer,
  normalizeStampFeeOrgRules,
  orgRuleStampFeePayer,
  STAMP_FEE_RULES_SETTING_KEY,
  type StampFeeOrgRule,
  defaultStampFeePayer,
  effectiveStampFeePayer,
  isSsw2StampAppContent,
  isStampFeePayer,
  stampFeePayerLabel,
} from "@/lib/stamp-fee";
import { getAppSetting } from "@/lib/supabase/queries/app-settings";
import { PrepEstimateItemsPanel } from "@/components/workers/PrepEstimateItemsPanel";
import { HireCheckPanel } from "@/components/workers/HireCheckPanel";
import { EMPTY_HIRE_CHECK, newHireStatusOfPrep, pickNewHireWage } from "@/lib/hire-check";
import { normalizeOrganizationIntake } from "@/lib/organization-intake";
import { hasCustomSalesItems, salesItemsForKind } from "@/lib/sales";
import { salesKindOfPrep } from "@/lib/estimate";
import { getHealthCheckDetail } from "@/lib/supabase/queries/health-check";
import {
  EMPTY_HEALTH_DETAIL,
  healthCheckValidUntil,
  isHealthDetailComplete,
  type HealthCheckDetail,
} from "@/lib/health-check";
import {
  clearOnboardingDocFile,
  getOnboardingDocDownloadUrl,
  getOnboardingDocPreviewUrl,
  registerOnboardingDocLink,
} from "@/app/(app)/onboarding/actions";
import { getWorkerPhotoUrl } from "@/app/(app)/workers/actions";
import { uploadOnboardingDoc } from "@/lib/onboarding-files";
import { uploadWorkerPhoto } from "@/lib/worker-photo";
import { uploadWorkerDoc } from "@/lib/worker-docs";
import { listWorkerDocs, type WorkerDocView } from "@/app/(app)/workers/actions";
import { compressImage } from "@/lib/image-compress";
import {
  createPassportFileTicket,
  getPassportFilePreviewUrl,
  registerPassportFile,
} from "@/app/(app)/workers/passport-file-actions";
import {
  listWorkerPassportFiles,
  type WorkerPassportFileRow,
} from "@/lib/supabase/queries/worker-travels";
import { listWorkerAddresses } from "@/lib/supabase/queries/worker-addresses";
import { addressOnDate, reiwaJan1, type WorkerAddress } from "@/lib/worker-address";
import { gensenDocKey, reiwaYear } from "@/lib/onboarding";
import {
  notifyWorkerDocsChanged,
  notifyWorkerPhotoChanged,
  useWorkerDocsChanged,
  useWorkerPhotoChanged,
} from "@/lib/worker-docs-events";
import { todayStr } from "@/lib/ssw/calc";
import { NENKIN_REISSUE_STATUS, exemptStatusChange } from "@/lib/nenkin-exempt";
import { NenkinExemptWait } from "@/components/workers/NenkinExemptWait";
import { formatAmountInput } from "@/lib/amount-format";
import {
  EMPTY_PREP_META,
  evaluatePrepChecklist,
  prepProgressOf,
  isPrepPageKeyOf,
  letterPackTrackingUrl,
  parseAttachItems,
  PREP_APP_TYPE_LABELS,
  PREP_CERT_PATTERNS,
  PREP_DOC_ALWAYS_EXTRAS,
  compareGensenKazei,
  prepAmountRows,
  serializePrepAmounts,
  sumPrepAmounts,
  PREP_DOC_ATTACH_ITEMS,
  PREP_DOC_STATUS_OPTIONS,
  PREP_STATUS_NOT_APPLICABLE_OPTION,
  normalizePrepStatus,
  PREP_MAIL_AFTER_HIDDEN,
  PREP_ISSUE_REQUEST_OPTIONS,
  PREP_TANTOU_OPTIONS,
  serializeAttachItems,
  prepApplyDocKey,
  prepDetailHref,
  docYearFor,
  otherAttachedYears,
  prepDocLabel,
  prepDocYear,
  PREP_DOC_DEFS,
  yearOfPrepDocKey,
  prepPageKey,
  prepStatusOption,
  SSW2_APP_CONTENT,
  SSW2_RENEWAL_APP_CONTENT,
  effectiveCertPattern,
  prepYearDocKey,
  type PrepChecklistMeta,
  type PrepDocDef,
  type PrepDocStatus,
  type PrepStatusExtra,
  type GensenKazeiCheck,
  isNenkinAlwaysRequired,
} from "@/lib/application-prep";
import {
  appTypeOfPrepSituation,
  derivePrepAppContent,
  prepSituationLabel,
  prepSituationOfSituation,
  PREP_SITUATION_CHOICES,
  prepTodoName,
  prepTodoFileName,
  replacePrepSituation,
} from "@/lib/worker-situation";
import type { OnboardingDocumentRow, OrganizationIntake } from "@/types/db";
import { effectiveResidencePeriod } from "@/lib/residence-card";
import { ApplicationCopyPanel } from "@/components/workers/ApplicationCopyPanel";
import { Prep117Section, PrepAgriNoticeSection } from "@/components/workers/PrepSupportOrgSection";
import { SubmitListNotice } from "@/components/workers/SubmitListNotice";
import { PrepAgentField } from "@/components/workers/PrepAgentField";
import {
  PrepApplyConfirmDialog,
  PrepSection,
  RequesteeAvatar,
  type PrepApplyConfirmDoc,
} from "@/components/workers/PrepDetailLayout";
import {
  REQUEST_OVERDUE_DAYS,
  assenDecided,
  assenJobRecordProblem,
  daysSince,
  prepDocRequestee,
  requesteeCounts,
  waitingNoteFromMissing,
  type PrepRequesteeKind,
} from "@/lib/prep-detail";
import { ORG_FILE_KIND_AGRI_NOTICE, ORG_FILE_KIND_CHANGE_APP_ANNEX, isAgricultureIndustry, isConstructionIndustry, latestOrgFiles, needsFlexDocs } from "@/lib/org-attachments";
import { getSupportOrgFilePreviewUrl, listSupportOrgFiles } from "@/app/(app)/support-org/actions";
import { SUPPORT_ORG_LISTING_FILE_KIND } from "@/lib/support-org-info";
import {
  submissionLink,
  buildSubmissionRows,
  canAttachToSubmissionRow,
  submissionAttachKey,
  submissionBundleOrder,
  canonicalSubmissionKey,
  isFieldSubmissionTable,
  isChangeAppSubmissionRow,
  type SubmissionRow,
} from "@/lib/submission-list";
import { PrepSubmissionList, SubmissionRowAction } from "@/components/workers/PrepSubmissionList";
import { isSsw2Holder } from "@/lib/ssw2-instructees";
import { ReasonLetterControl, useReasonLetters } from "@/components/workers/ReasonLetterControl";
import { reasonLetterDocKey } from "@/lib/reason-letter";
import { desiredResidenceStatus } from "@/lib/application-copy";

// 在留カード・パスポートのアップロード中を示すキー（onboarding_documents の書類キーとは別枠）
const CARD_BUSY_KEY = "zairyu_card_file";
const PASSPORT_BUSY_KEY = "passport_file";

// 申請準備の書類チェックリスト。申請種別（変更/更新）と国保・年金の加入で必要書類が
// 切り替わり、今どれが不足しているかを一覧で把握できる。各書類はこの画面から直接添付でき、
// 保存先は既存のセクションと共有する（在留カード=外国人書類、顔写真=写真 など）。
export function ApplicationPrepChecklist({
  workerId,
  canEdit = false,
  photoPath,
  healthCheckOn,
  worker,
  organizations,
  embedEmployment = false,
  unified = false,
}: {
  workerId: string;
  canEdit?: boolean;
  photoPath: string | null;
  healthCheckOn: string | null;
  // 渡すと、申請準備（在留更新対象）と同じ入力欄をこの画面にも出す。
  // ここで「準備中」にすると申請一覧の「申請前＜入管提出！！＞」に出る
  worker?: RenewalFieldsWorker;
  organizations?: { id: string; name: string }[];
  // モーダル表示（TODO・申請一覧）のとき true: 賃金（1-6号別紙）もこの中で直接入力する。
  // 外国人詳細では賃金の記録カードが別にあるため false（リンク表示のみ）
  embedEmployment?: boolean;
  // 申請書類作成をアプリ一本化計画（試験中）のページで開いたとき true。
  // 提出書類一覧表（有／無・○を付けた印刷）など、試験中の機能を出す（lib/unified-prep.ts）
  unified?: boolean;
}) {
  // TODO番号ごとの準備リスト。selected が表示中のリスト（todo_no）
  const [lists, setLists] = useState<PrepChecklistRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  // 申請準備の入力欄に渡す外国人。リストを追加すると対応状況・TODO番号が変わるので、
  // この画面の中でも最新の値を持ち、入力欄を作り直して反映する
  const [renewalWorker, setRenewalWorker] = useState(worker);
  const [prevWorker, setPrevWorker] = useState(worker);
  if (worker !== prevWorker) {
    // 親（外国人詳細）で保存し直したら、その内容に合わせる
    setPrevWorker(worker);
    setRenewalWorker(worker);
  }
  const [newTodo, setNewTodo] = useState("");
  const [creating, setCreating] = useState(false);
  const [healthDetail, setHealthDetail] = useState<HealthCheckDetail>(EMPTY_HEALTH_DETAIL);
  // 健康診断の受診日（workers.health_check_on）。この画面から入力・修正できる
  const [healthOn, setHealthOn] = useState<string | null>(healthCheckOn);
  const saveHealthOn = (v: string | null) => {
    setHealthOn(v);
    void updateWorker(createClient(), workerId, { health_check_on: v }).catch((err) =>
      // Supabaseのエラーは Error ではないため、dbErrorMessage で理由まで出す
      setError(dbErrorMessage(err, "0001_init.sql", "受診日の保存に失敗しました")),
    );
  };
  const [addresses, setAddresses] = useState<WorkerAddress[]>([]);
  const [docs, setDocs] = useState<OnboardingDocumentRow[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // 添付した書類をまとめた PDF を作っている途中か・結果の知らせ
  const [bundleBusy, setBundleBusy] = useState(false);
  const [bundleNotice, setBundleNotice] = useState<string | null>(null);
  // 証明書類の請求に届いた課税・納税証明書（申請準備の行の id → ファイル）
  const [mailCertFiles, setMailCertFiles] = useState<Record<string, BundleFile[]>>({});
  // 課税・納税証明書で候補が2つ以上あるとき、PDF に入れるものとして選んだもの（行の id → key）
  const [bundleChoices, setBundleChoices] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  // 顔写真は workers.photo_path と連動（最新の1枚を共有）
  const [photoExists, setPhotoExists] = useState<boolean>(!!photoPath);
  const [photoUrl, setPhotoUrl] = useState<string>("");

  // 隠しファイル入力で選んだファイルの保存先。
  // kind を付けて、在留カード（worker_documents）・パスポート（worker_passport_files）にも保存できるようにする
  const uploadRef = useRef<{
    docKey: string;
    label: string;
    kind?: "doc" | "card" | "passport";
    def?: PrepDocDef; // 複数ファイルを選んだとき、2枚目以降の枝番キーを作るために持つ
  } | null>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  // 前回の申請（1年以内）の申請日・申請番号。課税・納税証明書などの行に案内として出す
  const priorApp = usePriorApplication({ workerId });
  // 必要な書類を依頼先で絞り込む（「いま誰に何を頼んでいるか」のボタン）
  const [whoFilter, setWhoFilter] = useState<string | null>(null);
  // 「入管へ申請！！」にする前の確認。答えを待つあいだ resolve を持っておく
  const [applyConfirm, setApplyConfirm] = useState<{
    missing: PrepApplyConfirmDoc[];
    mailList: string[];
    assenMissing: boolean;
  } | null>(null);
  const applyResolveRef = useRef<((ok: boolean) => void) | null>(null);
  // 「入管へ申請！！」にしようとしたが、あっせん有りなのに求職の記録が無い・採用が未登録のとき（申請にしないで案内する）
  const [jobRecordAlert, setJobRecordAlert] = useState<null | "none" | "notHired">(null);
  // 農業の所属機関か（農業特定技能加入通知書の章を出すか）と、添付後に所属機関の情報を読み直すためのキー
  const [prepOrgAgri, setPrepOrgAgri] = useState(false);
  // 所属機関の業種（建設なら提出書類一覧表に建設の第3表を出す。業種が未登録なら null）
  const [prepOrgIndustry, setPrepOrgIndustry] = useState<string | null>(null);
  const [orgInfoKey, setOrgInfoKey] = useState(0);
  // 同じページで支援計画書の日付や申請書に貼る情報を保存したとき、
  // １－１７号の記載項目と申請書に貼る情報を読み直すためのキー（開き直さなくても反映される）
  const [prepInfoKey, setPrepInfoKey] = useState(0);

  // 書類ごとの準備状況（ステータス）。チェックリストID → 書類ID → 入力値
  const [docStatusesByList, setDocStatusesByList] = useState<
    Record<string, Record<string, PrepDocStatusInput>>
  >({});
  // 在留カード・パスポートの「預かった」で表示する預かり番号（保管ボックスと連動）
  const [custodyNo, setCustodyNo] = useState<number | null>(null);
  // 郵送請求ツールの記録（この外国人分）。「郵送請求中」の欄に投函先・投函日・追跡番号・進捗を出す
  const [mailingRecords, setMailingRecords] = useState<JudgmentRecord[]>([]);

  // 在留カード・パスポートの充足判定は移行先（在留カード・指定書／パスポートの記録）を見る。
  // この画面からも添付できるよう、添付済みのファイルも一覧で持つ
  const [cardDocs, setCardDocs] = useState<WorkerDocView[]>([]);
  const [passportFiles, setPassportFiles] = useState<WorkerPassportFileRow[]>([]);
  const hasResidenceCard = cardDocs.length > 0;
  const hasPassportFile = passportFiles.length > 0;

  // 外国人の基本情報（現在の住所・所属機関・合格名）。モーダル表示でも使えるようこの場で取得する
  const [workerRow, setWorkerRow] = useState<{
    name: string;
    kana: string;
    birth: string;
    nationality: string;
    field: string; // 特定産業分野（指導対象者の必要人数の判定に使う）
    home_address: string; // 本国における居住地
    address: string;
    current_organization_id: string | null;
    application_prep_organization_id: string | null;
    specialty_grade: string;
    other_qualifications: string;
    residence_status: string;
    residence_period: string; // 在留期間（許可年月日と満了日からの自動計算。外国人詳細と同じ値）
    residence_card_no: string;
    residence_expiry_date: string;
    passport_no: string;
    passport_expiry_date: string;
  } | null>(null);
  // 本人の国籍。申請準備のページでは worker を渡さないので、この画面で読んだ外国人の情報から取る
  // （参考様式の言語の版・推薦状が要るか・提出書類一覧表の見当に使う）
  const prepNationality = worker?.nationality || workerRow?.nationality || "";

  // 在留期間の注意事項（申請詳細の許可情報で入れた最新の文。在留カードの欄の備考の上に薄い赤で出す）。
  // 0192 未適用の環境でも他の表示が止まらないよう、別に読んで失敗したら空のまま
  const [periodNote, setPeriodNote] = useState("");

  // 申請準備のTODO（この外国人分）とステータスの選択肢。名前の下に常時表示して編集できる
  const [workerTodos, setWorkerTodos] = useState<TodoRow[]>([]);
  // 所属機関ごとの印紙代の自動設定（/organizations/stamp-fee-rules。保存前は最初から入れてある設定）
  const [stampRules, setStampRules] = useState<StampFeeOrgRule[] | undefined>(undefined);
  useEffect(() => {
    getAppSetting(createClient(), STAMP_FEE_RULES_SETTING_KEY)
      .then((v) => setStampRules(normalizeStampFeeOrgRules(v)))
      .catch(() => setStampRules(normalizeStampFeeOrgRules(null)));
  }, []);
  const [todoOptions, setTodoOptions] = useState<TodoStatusOption[]>([]);
  // 外国人の只今の状況（申請種別が未選択のときの引き当てに使う）と、自動で入れたリストの番号
  const [currentSituation, setCurrentSituation] = useState("");
  const autoFilledRef = useRef<Set<string>>(new Set());
  const loadWorkerTodos = () => {
    const supabase = createClient();
    void supabase
      .from("todos")
      .select("*")
      .eq("worker_id", workerId)
      .eq("kind", "申請準備")
      .order("created_at", { ascending: false })
      .then(({ data }) =>
        // 削除フォルダ（0108）に入っているTODOは除く
        setWorkerTodos((((data as TodoRow[] | null) ?? [])).filter((t) => !t.deleted_at)),
      );
    listTodoStatusOptions(supabase).then(setTodoOptions).catch(() => undefined);
  };

  const loadDocs = () =>
    listOnboardingDocs(createClient(), workerId).then(setDocs).catch(() => undefined);

  // 合格証の「添付・差し替え」や良好に修了した技能実習2号の欄で添付・削除したら、書類の登録状況も読み直す
  useEffect(
    () => onWorkerDocsChanged(workerId, () => void listOnboardingDocs(createClient(), workerId).then(setDocs).catch(() => undefined)),
    [workerId],
  );

  const loadMovedDocs = () => {
    listWorkerDocs(workerId)
      .then((rows) => setCardDocs(rows.filter((d) => d.kind === "在留カード")))
      .catch(() => undefined);
    listWorkerPassportFiles(createClient(), workerId)
      .then(setPassportFiles)
      .catch(() => undefined); // 0096未適用のときは空のまま
  };

  useEffect(() => {
    listPrepChecklists(createClient(), workerId)
      .then((rows) => {
        setLists(rows);
        setSelected(rows[0]?.todo_no ?? null);
      })
      .catch(() => undefined);
    getHealthCheckDetail(createClient(), workerId).then(setHealthDetail).catch(() => undefined);
    listWorkerAddresses(createClient(), workerId).then(setAddresses).catch(() => undefined);
    listActiveCustodyNoByWorker(createClient())
      .then((m) => setCustodyNo(m.get(workerId) ?? null))
      .catch(() => undefined);
    listJudgmentRecordsByWorker(createClient(), workerId)
      .then(setMailingRecords)
      .catch(() => undefined);
    void loadDocs();
    loadMovedDocs();
    loadWorkerTodos();
    void createClient()
      .from("workers")
      .select("residence_period_note")
      .eq("id", workerId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error) setPeriodNote((data as { residence_period_note: string | null } | null)?.residence_period_note ?? "");
      });
    void createClient()
      .from("workers")
      .select(
        "name, kana, birth, nationality, field, home_address, address, current_organization_id, application_prep_organization_id, specialty_grade, other_qualifications, residence_status, residence_period, residence_period_manual, residence_permit_date, residence_card_no, residence_expiry_date, passport_no, passport_expiry_date, current_situation",
      )
      .eq("id", workerId)
      .maybeSingle()
      .then(({ data }) => {
        const w = data as {
          name: string;
          kana: string | null;
          birth: string | null;
          nationality: string | null;
          field: string | null;
          home_address: string | null;
          address: string | null;
          current_organization_id: string | null;
          application_prep_organization_id: string | null;
          specialty_grade: string | null;
          other_qualifications: string | null;
          residence_status: string | null;
          residence_period: string | null;
          residence_period_manual?: boolean | null;
          residence_permit_date: string | null;
          residence_card_no: string | null;
          residence_expiry_date: string | null;
          passport_no: string | null;
          passport_expiry_date: string | null;
          current_situation: string | null;
        } | null;
        if (w) {
          setCurrentSituation(w.current_situation ?? "");
          setWorkerRow({
            name: w.name,
            kana: w.kana ?? "",
            birth: w.birth ?? "",
            nationality: w.nationality ?? "",
            field: w.field ?? "",
            home_address: w.home_address ?? "",
            address: w.address ?? "",
            current_organization_id: w.current_organization_id,
            application_prep_organization_id: w.application_prep_organization_id,
            specialty_grade: w.specialty_grade ?? "",
            other_qualifications: w.other_qualifications ?? "",
            residence_status: w.residence_status ?? "",
            // 外国人詳細と同じく、許可年月日と満了日から自動計算した在留期間（できなければ登録値）
            residence_period: effectiveResidencePeriod(w),
            residence_card_no: w.residence_card_no ?? "",
            residence_expiry_date: w.residence_expiry_date ?? "",
            passport_no: w.passport_no ?? "",
            passport_expiry_date: w.passport_expiry_date ?? "",
          });
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerId]);

  // 源泉徴収票セクションなど、他の場所で添付・削除されたときもここに反映する
  useWorkerDocsChanged(workerId, () => {
    void loadDocs();
    loadMovedDocs();
  });

  // 外国人詳細の見出しで登録された顔写真もここに反映する
  useWorkerPhotoChanged(workerId, (url) => {
    setPhotoExists(true);
    setPhotoUrl(url);
  });

  // 表示中のTODO番号に対応する準備リスト（番号の書き方の揺れ「1332」「TODO-1332」は正規化して突き合わせる）
  const selectedKey = selected != null ? normalizeTodoKey(selected) : "";
  const current =
    selected != null
      ? (lists.find((l) => l.todo_no === selected) ??
        lists.find((l) => normalizeTodoKey(l.todo_no) === selectedKey) ??
        null)
      : null;
  const meta: PrepChecklistMeta = current ?? EMPTY_PREP_META;
  // 参考様式の作成画面（・まとめて確認する画面）へ移るときにこの画面の位置を覚え、戻ってきたらそこへ戻す。
  // 書類の欄はあとから読み込むので、高さが足りるまで何度か合わせる（途中で自分でスクロールしたらやめる）
  useEffect(() => {
    const key = `prepScroll:${workerId}`;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      const href = a?.getAttribute("href") ?? "";
      if (/\/application-prep\/unified\/ref-form/.test(href)) {
        try {
          window.sessionStorage.setItem(key, JSON.stringify({ y: window.scrollY, t: Date.now() }));
        } catch {
          // 覚えられなくても移動はできる
        }
      }
    };
    document.addEventListener("click", onClick, true);
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
    try {
      const raw = window.sessionStorage.getItem(key);
      window.sessionStorage.removeItem(key);
      const saved = raw ? (JSON.parse(raw) as { y?: number; t?: number }) : null;
      if (saved && typeof saved.y === "number" && Date.now() - (saved.t ?? 0) < 30 * 60 * 1000) {
        const y = saved.y;
        let tries = 0;
        let ok = 0;
        window.addEventListener("wheel", stop, { passive: true });
        window.addEventListener("touchmove", stop, { passive: true });
        timer = setInterval(() => {
          tries++;
          window.scrollTo(0, y);
          ok = Math.abs(window.scrollY - y) < 4 ? ok + 1 : 0;
          if (ok >= 4 || tries > 40) stop();
        }, 150);
      }
    } catch {
      // 戻せなくても使える
    }
    return () => {
      document.removeEventListener("click", onClick, true);
      stop();
    };
  }, [workerId]);

  // 提出書類一覧表の行ごとの理由書（0233）。表示中のTODOの分
  const reasons = useReasonLetters(workerId, current?.todo_no ?? "");
  // 行に添付した理由書のファイル（基本キー＋枝番）
  const reasonFilesFor = (rowKey: string) =>
    docs.filter((d) => d.storage_path && isPrepPageKeyOf(reasonLetterDocKey(rowKey), d.doc_key));

  // 見出しの名前の横に出す申請種別（表示中のTODOの分。TODOがまだ無いときは出さない）
  const headerAppContent = current
    ? meta.app_content
      ? prepSituationLabel(meta.app_content)
      : meta.app_type
        ? PREP_APP_TYPE_LABELS[meta.app_type]
        : ""
    : null;
  useEffect(() => {
    publishPrepAppContent(workerId, headerAppContent);
  }, [workerId, headerAppContent]);
  useEffect(() => () => publishPrepAppContent(workerId, null), [workerId]);


  // 表示中のTODO番号に対応する申請準備のTODO（番号の書き方の揺れは正規化して突き合わせる）
  const currentTodo = selectedKey
    ? (workerTodos.find((t) => normalizeTodoKey(t.todo_no) === selectedKey) ?? null)
    : (workerTodos[0] ?? null);
  // 番号が食い違っているとき（この外国人の申請準備TODOはあるが番号が違う）は、
  // あっせんなどTODOに保存する項目はそのTODOに保存する（ensurePrepTodo も同じTODOを返すため、
  // ここで同じものを指しておかないと「保存したのに未設定のまま」になる）
  const fallbackTodo = currentTodo ? null : (workerTodos[0] ?? null);


  // 申請準備の所属機関（転職先）が入っていればそちら、無ければ現在の所属機関
  const prepOrgId =
    workerRow?.application_prep_organization_id ?? workerRow?.current_organization_id ?? null;

  // 申請TODOのファイル名に使う所属機関名。一覧を渡されていればそこから、
  // 渡されていない画面（申請準備のページ）では名前だけを1件読む
  const orgNameFromProp = prepOrgId
    ? (organizations?.find((o) => o.id === prepOrgId)?.name ?? "")
    : "";
  const [orgNameCache, setOrgNameCache] = useState<{ orgId: string; name: string } | null>(null);
  useEffect(() => {
    if (!prepOrgId || orgNameFromProp) return;
    let cancelled = false;
    void createClient()
      .from("organizations")
      .select("name")
      .eq("id", prepOrgId)
      .maybeSingle()
      .then(({ data }) => {
        // 機関が切り替わった直後に前の機関の名前を出さないよう、どの機関のぶんかも持つ
        if (!cancelled) {
          setOrgNameCache({ orgId: prepOrgId, name: (data as { name: string } | null)?.name ?? "" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [prepOrgId, orgNameFromProp]);
  const prepOrgName =
    orgNameFromProp || (orgNameCache?.orgId === prepOrgId ? orgNameCache.name : "");

  // 所属機関に登録した「在留資格変更許可申請書の別紙」（最新版）。まとめた PDF で申請書のすぐ後に入れる
  const [orgAnnex, setOrgAnnex] = useState<{ orgId: string; files: BundleFile[]; agri: BundleFile[] } | null>(null);
  useEffect(() => {
    if (!prepOrgId) return;
    let cancelled = false;
    listOrganizationFiles(createClient(), prepOrgId)
      .then((rows) => {
        if (cancelled) return;
        const toFiles = (kind: string) =>
          (latestOrgFiles(rows, kind)?.files ?? []).map((f) => ({
            key: `org:${f.id}`,
            id: f.id,
            name: f.file_name || kind,
            source: "org" as const,
            link: false,
          }));
        // 在留資格変更許可申請書の別紙と、協議会の加入通知書（第3表 3 に使う）
        setOrgAnnex({ orgId: prepOrgId, files: toFiles(ORG_FILE_KIND_CHANGE_APP_ANNEX), agri: toFiles(ORG_FILE_KIND_AGRI_NOTICE) });
      })
      .catch(() => {
        if (!cancelled) setOrgAnnex({ orgId: prepOrgId, files: [], agri: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [prepOrgId, orgInfoKey]);
  const orgAnnexFiles = orgAnnex?.orgId === prepOrgId ? orgAnnex.files : [];
  const orgAgriNoticeFiles = orgAnnex?.orgId === prepOrgId ? orgAnnex.agri : [];
  // 人材サービス総合サイトの画面（全員共通・最新版 = いちばん新しいアップロード日の分）。7(2) に使う
  const [listingFiles, setListingFiles] = useState<BundleFile[]>([]);
  useEffect(() => {
    let cancelled = false;
    listSupportOrgFiles(SUPPORT_ORG_LISTING_FILE_KIND)
      .then((rows) => {
        if (cancelled) return;
        const day = rows[0]?.created_at.slice(0, 10) ?? "";
        setListingFiles(
          rows
            .filter((f) => f.created_at.slice(0, 10) === day)
            .reverse()
            .map((f) => ({ key: `support:${f.id}`, id: f.id, name: f.file_name || SUPPORT_ORG_LISTING_FILE_KIND, source: "support" as const, link: false })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 申請準備の所属機関の登録内容（収入印紙代の負担の既定と、申請種別ごとの売上明細）
  const [prepOrgIntake, setPrepOrgIntake] = useState<{ orgId: string; intake: OrganizationIntake } | null>(null);
  useEffect(() => {
    if (!prepOrgId) return;
    let cancelled = false;
    void createClient()
      .from("organizations")
      .select("intake")
      .eq("id", prepOrgId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) {
          setPrepOrgIntake({
            orgId: prepOrgId,
            intake: normalizeOrganizationIntake((data as { intake: unknown } | null)?.intake),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [prepOrgId]);
  const orgIntake = prepOrgIntake?.orgId === prepOrgId ? prepOrgIntake.intake : null;

  // 追加項目（単独/連名・連名相手・署名ステータス）の保存（0105）
  async function saveExtras(
    patch: Partial<
      Pick<
        PrepChecklistRow,
        | "joint_kind"
        | "joint_worker_id"
        | "joint_todo_no"
        | "joint_lead"
        | "sign_status"
        | "planned_app_on"
        | "memo"
        | "post_apply_tasks"
        | "post_apply_mailings"
        | "post_apply_notes"
        | "stamp_fee_payer"
        | "estimate_items"
        | "hire_check"
        | "print_marks"
        | "submission_marks"
        | "submission_past"
      >
    >,
  ) {
    if (current == null) return;
    const id = current.id;
    setLists((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    setError(null);
    try {
      await updatePrepChecklistExtras(createClient(), id, patch);
    } catch (err) {
      // あとから足した項目（筆頭者=0111・申請予定日=0112）は、その分の案内を出す
      const migration =
        "submission_past" in patch
          ? "0234_prep_submission_past.sql"
          : "submission_marks" in patch
          ? "0226_prep_submission_marks.sql"
          : "print_marks" in patch
          ? "0223_prep_print_marks.sql"
          : "hire_check" in patch
          ? "0218_prep_hire_check.sql"
          : "estimate_items" in patch
          ? "0214_prep_estimate_items.sql"
          : "stamp_fee_payer" in patch
          ? "0175_prep_stamp_fee_payer.sql"
          : "post_apply_notes" in patch
          ? "0172_prep_post_apply_notes.sql"
          : "post_apply_mailings" in patch
          ? "0168_prep_post_apply_mailings.sql"
          : "post_apply_tasks" in patch
          ? "0167_prep_post_apply_tasks.sql"
          : "memo" in patch
          ? "0160_prep_checklist_memo.sql"
          : "joint_lead" in patch
            ? "0111_prep_joint_lead.sql"
            : "planned_app_on" in patch
              ? "0112_prep_planned_app_on.sql"
              : "0105_prep_checklist_extras.sql";
      setError(dbErrorMessage(err, migration, "保存に失敗しました"));
    }
  }

  // 前回の準備リスト（前回の申請日にいちばん近いもの）。課税・納税証明書などの行に
  // 「前回はどの年度を添付したか」を出すのに使う。準備状況も読んでおく
  const prevList = previousChecklist(lists, selected, priorApp.prior?.applicationOn ?? null);
  const prevListId = prevList?.id ?? null;
  // 前回の準備リストで使った書類の年度（前回の申請の欄に出す）
  const prevListDocYears: Record<string, number | null> = prevList
    ? Object.fromEntries(
        PREP_DOC_DEFS.filter((d) => (PRIOR_YEAR_DOC_IDS as readonly string[]).includes(d.id)).map((d) => [
          d.id,
          priorDocYear(d, prevList),
        ]),
      )
    : {};

  // 表示中のリストを切り替えたら、そのリストの書類ステータスを読み込む
  const currentId = current?.id ?? null;
  const docStatuses: Record<string, PrepDocStatusInput> = currentId
    ? (docStatusesByList[currentId] ?? {})
    : {};
  useEffect(() => {
    if (!currentId) return;
    let cancelled = false;
    listPrepDocStatuses(createClient(), currentId)
      .then((rows) => {
        if (cancelled) return;
        const next: Record<string, PrepDocStatusInput> = {};
        for (const r of rows) {
          next[r.doc_id] = {
            status: r.status,
            note: r.note,
            amount: r.amount,
            date_on: r.date_on,
            tracking_out: r.tracking_out,
            tracking_back: r.tracking_back,
            mail_after_apply: r.mail_after_apply,
            // 申請後に発行はするが郵送しない（0174）。列が無い環境では false
            issue_no_mail: r.issue_no_mail ?? false,
            attach_items: r.attach_items ?? "",
            // 備考（0161）。列が無い環境では空
            memo: r.memo ?? "",
            // 使う年度（0164）。列が無い環境では付けない（付けると保存で列エラーになる）
            ...(r.use_reiwa !== undefined ? { use_reiwa: r.use_reiwa } : {}),
          };
        }
        setDocStatusesByList((prev) => ({ ...prev, [currentId]: next }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [currentId]);
  // 前回のリストの書類ステータス（前回の準備状況を行の案内に添える）
  useEffect(() => {
    if (!prevListId) return;
    let cancelled = false;
    listPrepDocStatuses(createClient(), prevListId)
      .then((rows) => {
        if (cancelled) return;
        const next: Record<string, PrepDocStatusInput> = {};
        for (const r of rows) {
          next[r.doc_id] = {
            status: r.status,
            note: r.note,
            amount: r.amount,
            date_on: r.date_on,
            tracking_out: r.tracking_out,
            tracking_back: r.tracking_back,
            mail_after_apply: r.mail_after_apply,
            // 申請後に発行はするが郵送しない（0174）。列が無い環境では false
            issue_no_mail: r.issue_no_mail ?? false,
            attach_items: r.attach_items ?? "",
            memo: r.memo ?? "",
          };
        }
        setDocStatusesByList((prev) => ({ ...prev, [prevListId]: next }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [prevListId]);

  // 課税・納税証明書などの行に出す「前回提出」の案内。
  // 申請日・申請番号（申請一覧または手入力）＋ 前回のリストで使った年度と添付の有無 ＋ 前回の準備状況
  function priorNoteFor(def: PrepDocDef): string {
    if (!isPriorAppDoc(def.id)) return "";
    const head = priorApplicationText(priorApp.prior);
    // 特定活動の申請の申請番号は転用できないので、年度の案内は出さない
    if (isNonTransferable(priorApp.prior)) return head;
    if (!prevList) {
      // 前回の準備リストが無いときは、手入力の「前回使った年度」で案内する
      const manualNote = manualDocYearNote(def.yearKind, priorApp.manualDocYears[def.id], docYearOf(def));
      return [head, manualNote].filter(Boolean).join("　");
    }
    const yearNote = priorDocYearNote(def, prevList, prepDocYear(def, meta.target_reiwa, currentReiwa), docs);
    const prevStatus = prevListId ? (docStatusesByList[prevListId]?.[def.id]?.status ?? "") : "";
    const parts = [
      head || `前回のリスト（${prevList.todo_no || "番号なし"}）`,
      yearNote,
      prevStatus ? `前回の準備状況: ${prevStatus}` : "",
    ].filter(Boolean);
    return parts.join("　");
  }

  // 書類ステータスの更新。save=false はテキスト入力中（保存はフォーカスが外れた時）
  const patchDocStatus = (docId: string, patch: Partial<PrepDocStatusInput>, save = true) => {
    if (!currentId) return;
    const before = docStatuses[docId] ?? EMPTY_PREP_DOC_STATUS;
    const next = {
      ...EMPTY_PREP_DOC_STATUS,
      ...before,
      ...(patch.status !== undefined ? exemptStatusChange(before, patch.status) : {}),
      ...patch,
    };
    // 「〜依頼中」に変えたときは、依頼日を今日にしておく（TODO ＞ 依頼中 の一覧で経過日数を出す）
    if (
      patch.status !== undefined &&
      patch.status !== before.status &&
      patch.status.includes("依頼中") &&
      !next.date_on
    ) {
      next.date_on = todayStr();
    }
    setDocStatusesByList((prev) => ({
      ...prev,
      [currentId]: { ...(prev[currentId] ?? {}), [docId]: next },
    }));
    if (save) {
      upsertPrepDocStatus(createClient(), currentId, docId, next).catch((err) =>
        setError(dbErrorMessage(err, "0045_prep_doc_statuses.sql", "準備状況の保存に失敗しました")),
      );
    }
  };

  // 書類ID → 使う年度（課税・納税証明書で対象年度と違う年度で対応するとき）
  const yearOverrides: Record<string, number | null | undefined> = Object.fromEntries(
    Object.entries(docStatuses).map(([id, v]) => [id, v.use_reiwa ?? null]),
  );
  // 年度付きの書類で実際に使う年度（使う年度が無ければ対象年度）
  const docYearOf = (def: PrepDocDef): number | null => docYearFor(def, meta, yearOverrides);

  // 証明書類の請求に届いた課税・納税証明書を読む（添付した書類をまとめた PDF に入れられるように）
  const currentTodoNo = current?.todo_no ?? "";
  // 課税・納税証明書の行の年度（令和）。変わったときだけ読み直すよう文字列にしておく
  const taxYearsKey = JSON.stringify(
    Object.fromEntries(
      [...PREP_BUNDLE_CHOOSE_IDS].map((id) => [id, docYearFor({ id, source: { kind: "docYear", baseKey: "" } } as PrepDocDef, meta, yearOverrides)]),
    ),
  );
  useEffect(() => {
    let cancelled = false;
    const taxYears = JSON.parse(taxYearsKey) as Record<string, number | null>;
    void (async () => {
      const out: Record<string, BundleFile[]> = {};
      const cache = new Map<string, Awaited<ReturnType<typeof listMailingFiles>>>();
      for (const id of PREP_BUNDLE_CHOOSE_IDS) {
        const { record } = pickPrepMailingRecord(mailingRecords, "tax", id, currentTodoNo);
        if (!record) continue;
        try {
          if (!cache.has(record.id)) cache.set(record.id, await listMailingFiles(createClient(), record.id));
        } catch {
          continue;
        }
        // 行の年度（令和）と違う年度の証明書は出さない
        const reiwa = taxYears[id] ?? null;
        out[id] = receivedCertFilesFor(record, cache.get(record.id) ?? [], id, reiwa != null ? reiwa + 2018 : null).map((f) => ({
          key: `mail:${f.id}`,
          id: f.id,
          name: f.file_name || "届いた証明書",
          source: "mailing" as const,
          link: false,
        }));
      }
      if (!cancelled) setMailCertFiles(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [mailingRecords, currentTodoNo, taxYearsKey]);

  const today = todayStr();
  const filledDocKeys = new Set(docs.filter((d) => d.storage_path).map((d) => d.doc_key));
  // 健康診断書の完了判定は詳細（様式・受診項目・就労可の後日結果）まで含める
  const healthComplete = isHealthDetailComplete(
    healthDetail,
    filledDocKeys.has("kenshin"),
    healthOn,
    today,
  );
  // 完了判定は「添付＋準備状況が完了」の両方（ステータスの無い書類は添付のみ）
  const statusValues = Object.fromEntries(
    Object.entries(docStatuses).map(([docId, v]) => [docId, v.status]),
  );
  const { items, missing } = evaluatePrepChecklist(
    meta,
    {
      filledDocKeys,
      photoPath: photoExists ? "yes" : null,
      healthComplete,
      hasResidenceCard,
      hasPassportFile,
      yearOverrides,
    },
    statusValues,
    // 推薦状はカンボジア国籍と、いまの在留資格が技能実習のベトナム国籍だけ必要（国籍が未登録のときは出す）
    prepNationality,
    workerRow?.residence_status ?? "",
  );

  // 特定技能２号の申請か（合格証の組み合わせ・在留カード/パスポートの扱いが変わる）
  const isSsw2Prep = meta.app_content === SSW2_APP_CONTENT;

  // 必要書類がどれだけ揃ったか（0%〜100%）。申請準備のTODO一覧と同じ計算
  const progress = prepProgressOf(items);

  const currentReiwa = reiwaYear(today);
  // 課税・納税証明書の基準日（対象年度の1月1日）時点の住所
  const kazeiRefAddress =
    meta.target_reiwa != null ? addressOnDate(addresses, reiwaJan1(meta.target_reiwa)) : null;

  // 書類の実際の保存キー（源泉徴収票は対象年度の前年分で変わる）。写真はキーなし。
  const resolveDocKey = (def: PrepDocDef): string | null => {
    switch (def.source.kind) {
      case "doc":
        return def.source.docKey;
      case "docYear": {
        // 課税・納税証明書は対象年度ごとに別ファイルとして蓄積する。
        // 別の年度で対応すると決めた書類はその年度のキー
        const year = docYearOf(def);
        return year != null ? prepYearDocKey(def.source.baseKey, year) : null;
      }
      case "gensenYear":
        return meta.target_reiwa != null ? gensenDocKey(meta.target_reiwa - 1) : null;
      case "health":
        return "kenshin";
      case "photo":
      // 在留カード・パスポートは移行先（在留カード・指定書／パスポートの記録）で管理するためキーなし
      case "residenceCardDoc":
      case "passportFile":
        return null;
    }
  };

  // 保存に失敗したときに画面を元の値へ戻すための、変更前の値
  function currentValuesOf(
    row: PrepChecklistMeta | null,
    patch: Partial<PrepChecklistMeta>,
  ): Partial<PrepChecklistMeta> {
    if (!row) return {};
    const keys = Object.keys(patch) as (keyof PrepChecklistMeta)[];
    return Object.fromEntries(keys.map((k) => [k, row[k]])) as Partial<PrepChecklistMeta>;
  }

  // 保存できなかったときに案内するマイグレーション（選択肢を増やしたものを優先して案内する）
  function metaMigrationFor(patch: Partial<PrepChecklistMeta>): string {
    if ("cert_pattern" in patch) return "0113_prep_cert_pattern_senmongai_chosho.sql";
    if ("app_content" in patch) return "0121_prep_app_content.sql";
    if ("app_type" in patch) return "0046_prep_tokutei_katsudo.sql";
    if ("tantou" in patch) return "0044_prep_checklist_tantou.sql";
    return "0036_application_prep_checklist.sql";
  }

  // 申請種別（準備の内容）を変えたときに、外国人詳細の「只今の状況」と
  // 申請準備のTODOの内容を同じ名前にそろえる。
  // 只今の状況は、準備中の部分だけを入れ替えて「特定技能1号＜支援委託中＞」などの併記は残す。
  // すでに審査中などに進んでいる人（準備中の部分が無い人）は書き換えない
  async function syncAppContent(appContent: string) {
    const supabase = createClient();
    const info = await fetchWorkerSituationInfo(supabase, workerId).catch(() => null);
    const situation = info?.current_situation ?? "";
    if (prepSituationOfSituation(situation)) {
      const nextSituation = replacePrepSituation(situation, appContent);
      if (nextSituation !== situation) {
        await updateWorker(supabase, workerId, { current_situation: nextSituation }).catch(
          () => undefined,
        );
        setCurrentSituation(nextSituation);
      }
    }
    // TODO一覧の「内容」も、選んだ申請種別と同じ言い方にする
    const title = appContent ? prepSituationLabel(appContent) : "";
    if (title && currentTodo && currentTodo.title !== title) {
      await updateTodo(supabase, currentTodo.id, { title }).catch(() => undefined);
    }
  }

  async function patchMeta(patch: Partial<PrepChecklistMeta>) {
    if (selected == null || current == null) return;
    const next: PrepChecklistMeta = {
      app_type: current.app_type,
      app_content: current.app_content ?? "",
      has_kokuho: current.has_kokuho,
      has_nenkin: current.has_nenkin,
      target_reiwa: current.target_reiwa,
      kenshin_items_ok: current.kenshin_items_ok,
      tantou: current.tantou,
      cert_pattern: current.cert_pattern,
      ...patch,
    };
    setLists((ls) => ls.map((l) => (l.todo_no === selected ? { ...l, ...patch } : l)));
    setError(null);
    try {
      await upsertPrepChecklist(createClient(), workerId, selected, next);
      // 申請種別を変えたら、外国人詳細の「只今の状況」とTODOの内容も合わせる。
      // 合わせないと、前の申請種別の名前が外国人詳細に残ってしまう
      if ("app_content" in patch) await syncAppContent(next.app_content);
    } catch (err) {
      // 保存できなかった理由（選択肢がDB側の制約に無い・列が無い など）と、
      // 適用すべきマイグレーションまで出す。失敗した項目は画面も元に戻す
      setLists((ls) =>
        ls.map((l) => (l.todo_no === selected ? { ...l, ...currentValuesOf(current, patch) } : l)),
      );
      setError(dbErrorMessage(err, metaMigrationFor(patch), "保存に失敗しました"));
    }
  }

  // 申請種別が未選択なら、登録時に選んだ内容（申請準備のTODOの内容・只今の状況）から引き当てて保存する。
  // 以前の登録や、TODO一覧で内容を変えたぶんも、この画面を開いたときに紐づく
  const derivedAppContent = derivePrepAppContent({
    todoTitle: currentTodo?.title,
    currentSituation,
  });
  const autoFillKey = current && !current.app_content && derivedAppContent ? current.todo_no : null;
  useEffect(() => {
    if (!autoFillKey || !canEdit || autoFilledRef.current.has(autoFillKey)) return;
    autoFilledRef.current.add(autoFillKey);
    void patchMeta({
      app_content: derivedAppContent,
      app_type: appTypeOfPrepSituation(derivedAppContent),
      ...(derivedAppContent === SSW2_APP_CONTENT ? { cert_pattern: "特定技能2号" as const } : {}),
    });
    // patchMeta は保存のあと画面に反映する。同じリストに二度は入れない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFillKey, canEdit, derivedAppContent]);

  // 新しい準備リストを作成する。番号が空なら通し番号で自動採番し、TODO一覧にも登録する
  async function createList() {
    let todo = newTodo.trim();
    if (todo && lists.some((l) => l.todo_no === todo)) {
      setSelected(todo);
      setNewTodo("");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      // 申請種別は、只今の状況（登録時に選んだ準備の内容）から引き当てて入れておく
      const appContent = derivePrepAppContent({ currentSituation });
      const title = appContent ? prepSituationLabel(appContent) : "申請準備";
      if (!todo) {
        // 自動採番（既存のNotion由来の番号の続き）。TODO一覧（/todos）にも行を作る
        const row = await insertTodo(createClient(), {
          kind: "申請準備",
          worker_id: workerId,
          title,
        });
        todo = row.todo_no;
      } else {
        // 手入力の番号もTODO一覧に登録する（TODO機能が未適用・番号重複なら黙って続行）
        await insertTodo(createClient(), {
          kind: "申請準備",
          worker_id: workerId,
          title,
          todo_no: todo,
        }).catch(() => undefined);
      }
      await upsertPrepChecklist(createClient(), workerId, todo, {
        ...EMPTY_PREP_META,
        app_content: appContent,
        app_type: appTypeOfPrepSituation(appContent),
        cert_pattern: appContent === SSW2_APP_CONTENT ? "特定技能2号" : "",
      });
      // 申請準備で番号を入れたときと同じように、この番号で「準備中」にする。
      // これで申請一覧の「申請前＜入管提出！！＞」にも出る（すでに対応状況が
      // 入っている人は、その状況を変えない）
      if (worker) {
        await updateWorker(createClient(), workerId, {
          residence_renewal_todo: todo,
          ...(worker.residence_renewal_status === "" ? { residence_renewal_status: "準備中" } : {}),
        });
        setRenewalWorker((w) =>
          w
            ? {
                ...w,
                residence_renewal_todo: todo,
                residence_renewal_status: w.residence_renewal_status || "準備中",
              }
            : w,
        );
      }
      const rows = await listPrepChecklists(createClient(), workerId);
      setLists(rows);
      setSelected(todo);
      setNewTodo("");
    } catch (err) {
      setError(dbErrorMessage(err, "0102_todos.sql", "作成に失敗しました"));
    } finally {
      setCreating(false);
    }
  }

  // 表示中のリストのTODO番号を変更する（TODO一覧側の番号も一緒にそろえる）
  async function renameList() {
    if (selected == null || current == null) return;
    const next = window.prompt("新しいTODO番号を入力してください", selected)?.trim();
    if (!next) return;
    await assignTodoNo(next);
  }

  // 番号未設定のリストにあとから番号を入れる欄（チップの下に出す）
  const [assignNo, setAssignNo] = useState("");
  const [assigning, setAssigning] = useState(false);

  // 表示中のリストに TODO番号を付ける／付け替える。
  // 番号未設定（""）のリストにあとから番号を入れるときと、番号の変更で共用
  async function assignTodoNo(raw: string) {
    if (selected == null || current == null) return;
    const next = raw.trim();
    if (!next || next === selected) return;
    if (lists.some((l) => l.todo_no === next)) {
      setError(`TODO番号「${next}」の準備リストはすでにあります。`);
      return;
    }
    setError(null);
    setAssigning(true);
    try {
      await updatePrepChecklistTodoNo(createClient(), current.id, next);
      // TODO一覧（/todos）と申請準備の対応状況の番号もそろえる（無ければ何もしない）
      await renameTodoNo(createClient(), "申請準備", workerId, selected, next).catch(() => undefined);
      if (worker && renewalWorker?.residence_renewal_todo === selected) {
        await updateWorker(createClient(), workerId, { residence_renewal_todo: next });
        setRenewalWorker((w) => (w ? { ...w, residence_renewal_todo: next } : w));
      }
      const rows = await listPrepChecklists(createClient(), workerId);
      setLists(rows);
      setSelected(next);
      setAssignNo("");
      loadWorkerTodos();
    } catch (err) {
      setError(dbErrorMessage(err, "0102_todos.sql", "番号の変更に失敗しました"));
    } finally {
      setAssigning(false);
    }
  }

  // 表示中のTODOの準備リストを削除する（添付済みの書類ファイル自体は消えない）。
  // 間違えて「リストを追加」したときは、番号のチップの🗑からもここに来る
  async function removeList() {
    if (selected == null) return;
    const label = selected || "（番号未設定）";
    if (!window.confirm(`「${label}」の準備リストを削除します。添付済みの書類ファイルは削除されません。TODO一覧の同じ番号のTODOは削除フォルダに移動します。よろしいですか？`))
      return;
    setError(null);
    try {
      await deletePrepChecklist(createClient(), workerId, selected);
      // TODO一覧（/todos）にできた同じ番号の行も削除フォルダへ移す（無ければ何もしない）
      if (selected) {
        const supabase = createClient();
        const { data: t } = await supabase
          .from("todos")
          .select("id")
          .eq("kind", "申請準備")
          .eq("worker_id", workerId)
          .eq("todo_no", selected)
          .is("deleted_at", null)
          .limit(1)
          .then((res) => (res.error ? { data: null } : res));
        const todoId = ((t as { id: string }[] | null) ?? [])[0]?.id;
        if (todoId) await deleteTodo(supabase, todoId).catch(() => undefined);
      }
      const rows = lists.filter((l) => l.todo_no !== selected);
      setLists(rows);
      setSelected(rows[0]?.todo_no ?? null);
      loadWorkerTodos();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました");
    }
  }

  function startAttach(def: PrepDocDef) {
    setError(null);
    if (def.source.kind === "photo") {
      photoInputRef.current?.click();
      return;
    }
    // 在留カード・パスポートは移行先（在留カード・指定書／パスポートの記録）へ保存する
    if (def.source.kind === "residenceCardDoc" || def.source.kind === "passportFile") {
      uploadRef.current = {
        docKey: def.source.kind === "residenceCardDoc" ? CARD_BUSY_KEY : PASSPORT_BUSY_KEY,
        label: def.label,
        kind: def.source.kind === "residenceCardDoc" ? "card" : "passport",
      };
      docInputRef.current?.click();
      return;
    }
    const key = resolveDocKey(def);
    if (!key) {
      setError("先に対象年度（令和）を入力してください。");
      return;
    }
    uploadRef.current = { docKey: key, label: prepDocLabel(def, docYearOf(def), currentReiwa), def };
    docInputRef.current?.click();
  }

  // 画像の追加添付（2枚目以降）。空いている枝番キー（{base}_p2, _p3 …）へ保存する
  function startAttachPage(def: PrepDocDef, files: OnboardingDocumentRow[]) {
    setError(null);
    const key = resolveDocKey(def);
    if (!key) {
      setError("先に対象年度（令和）を入力してください。");
      return;
    }
    const keys = new Set(files.map((f) => f.doc_key));
    let page = 2;
    while (keys.has(prepPageKey(key, page))) page++;
    uploadRef.current = {
      docKey: prepPageKey(key, page),
      label: `${prepDocLabel(def, docYearOf(def), currentReiwa)}（${page}枚目）`,
      def,
    };
    docInputRef.current?.click();
  }

  // その書類に添付済みのファイル一覧（基本キー＋追加添付の枝番キー。年度なしの旧形式も含む）
  function docFilesFor(def: PrepDocDef): OnboardingDocumentRow[] {
    const key = resolveDocKey(def);
    if (!key) return [];
    let files = docs.filter((d) => d.storage_path && isPrepPageKeyOf(key, d.doc_key));
    if (files.length === 0 && def.source.kind === "docYear") {
      const base = def.source.baseKey;
      files = docs.filter((d) => d.storage_path && isPrepPageKeyOf(base, d.doc_key));
    }
    return files.sort((a, b) => a.doc_key.localeCompare(b.doc_key, "en"));
  }

  async function uploadDoc(
    target: { docKey: string; label: string },
    file: File | undefined,
  ) {
    if (!file) return;
    setBusyKey(target.docKey);
    setError(null);
    try {
      await uploadOnboardingDoc(workerId, { key: target.docKey, label: target.label, num: 0 }, file);
      await loadDocs();
      // 源泉徴収票など、外国人詳細の他のセクションと共有している書類にも反映する
      notifyWorkerDocsChanged(workerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusyKey(null);
    }
  }

  // 隠しファイル入力で選んだファイル（複数可）。
  // 1枚目は選んだ保存先へ、2枚目以降は空いている枝番キー（_p2, _p3 …）へ順に保存する
  async function handleDocFiles(fileList: FileList | null) {
    const target = uploadRef.current;
    const files = Array.from(fileList ?? []);
    if (!target || files.length === 0) return;
    if (target.kind === "card") {
      for (const f of files) await uploadResidenceCard(f);
      return;
    }
    if (target.kind === "passport") {
      for (const f of files) await uploadPassportFile(f);
      return;
    }
    await uploadDoc(target, files[0]);
    if (files.length > 1 && target.def) {
      await uploadDocPages(target.def, files.slice(1), [target.docKey]);
    }
  }

  // 複数の画像を、その書類の空いている枝番キーへ順に保存する。
  // assigned はこの操作で先に使ったキー（docs の再読込を待たずに次の枝番を決めるため）
  async function uploadDocPages(def: PrepDocDef, files: File[], assigned: string[]) {
    const key = resolveDocKey(def);
    if (!key) return;
    const used = new Set([...docFilesFor(def).map((f) => f.doc_key), ...assigned]);
    for (const f of files) {
      let page = 2;
      while (used.has(prepPageKey(key, page))) page++;
      const docKey = prepPageKey(key, page);
      used.add(docKey);
      await uploadDoc(
        { docKey, label: `${prepDocLabel(def, docYearOf(def), currentReiwa)}（${page}枚目）` },
        f,
      );
    }
  }

  // 在留カード（worker_documents）への保存。差し替えても前の分は履歴として残る
  async function uploadResidenceCard(file: File) {
    setBusyKey(CARD_BUSY_KEY);
    setError(null);
    try {
      await uploadWorkerDoc(workerId, "在留カード", file);
      loadMovedDocs();
      notifyWorkerDocsChanged(workerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusyKey(null);
    }
  }

  // パスポート（worker_passport_files）への保存。出入国の記録のページと共有する
  async function uploadPassportFile(file: File) {
    setBusyKey(PASSPORT_BUSY_KEY);
    setError(null);
    try {
      const { blob, mimeType, fileName } = await compressImage(file);
      const ticket = await createPassportFileTicket(workerId, fileName, mimeType);
      if (!ticket.ok) throw new Error(ticket.message);
      const { error: upErr } = await createClient()
        .storage.from("app-files")
        .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: mimeType });
      if (upErr) throw new Error(`アップロードに失敗しました: ${upErr.message}`);
      const res = await registerPassportFile(
        workerId,
        "スタンプページ",
        ticket.path,
        fileName,
        mimeType,
      );
      if (!res.ok) throw new Error(res.message);
      loadMovedDocs();
    } catch (err) {
      setError(
        dbErrorMessage(err, "0096_worker_passport_files.sql", "アップロードに失敗しました"),
      );
    } finally {
      setBusyKey(null);
    }
  }

  // パスポートの記録に添付したファイルを開く
  async function previewPassportFile(id: string) {
    const res = await getPassportFilePreviewUrl(id);
    if (res.ok) window.open(res.url, "_blank", "noopener");
    else setError(res.message);
  }

  // ドラッグ&ドロップでの添付。顔写真はそのまま、書類は既存の枚数に応じた枝番キーへ保存する
  // ドロップしたファイル（複数可）。まだ無ければ1枚目、あれば追加の枝番へ順に保存する
  async function dropAttach(def: PrepDocDef, fileList: FileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setError(null);
    if (def.source.kind === "photo") {
      await handlePhotoFile(files[0]);
      return;
    }
    if (def.source.kind === "residenceCardDoc") {
      for (const f of files) await uploadResidenceCard(f);
      return;
    }
    if (def.source.kind === "passportFile") {
      for (const f of files) await uploadPassportFile(f);
      return;
    }
    const key = resolveDocKey(def);
    if (!key) {
      setError("先に対象年度（令和）を入力してください。");
      return;
    }
    const existing = docFilesFor(def);
    let rest = files;
    const assigned: string[] = [];
    if (existing.length === 0) {
      await uploadDoc(
        { docKey: key, label: prepDocLabel(def, docYearOf(def), currentReiwa) },
        files[0],
      );
      rest = files.slice(1);
      assigned.push(key);
    }
    if (rest.length > 0) await uploadDocPages(def, rest, assigned);
  }

  async function handlePhotoFile(file: File | undefined) {
    if (!file) return;
    setBusyKey("photo");
    setError(null);
    try {
      const url = await uploadWorkerPhoto(workerId, file);
      setPhotoExists(true);
      setPhotoUrl(url);
      // 外国人詳細の見出しの写真もこの最新版に差し替える
      notifyWorkerPhotoChanged(workerId, url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "写真のアップロードに失敗しました");
    } finally {
      setBusyKey(null);
    }
  }

  // 申請する書類（最後に添付する、入管へ提出する完成した書類一式）。
  // TODO番号ごとのキーに、何枚でも（_p2, _p3 …）ためられる
  const applyDocBase = prepApplyDocKey(current?.todo_no ?? "");
  // ファイルをアップロードした分と、Google ドライブのリンクで登録した分（0159）の両方
  const applyDocFiles = docs
    .filter((d) => (d.storage_path || d.external_url) && isPrepPageKeyOf(applyDocBase, d.doc_key))
    .sort((a, b) => a.doc_key.localeCompare(b.doc_key, "en"));
  const applyDocBusy = busyKey != null && busyKey.startsWith(applyDocBase);
  // Google ドライブのリンクの入力欄
  const [applyDocLink, setApplyDocLink] = useState("");

  const applyDocLabel = (page: number) => {
    const no = current?.todo_no ? `（${current.todo_no}）` : "";
    return `申請する書類${no} ${page}枚目`;
  };

  // 空いている枝番キーを1つ返す（1枚目は基本キーのまま）
  function nextApplyDocKey(used: Set<string>): { docKey: string; label: string } {
    let page = 1;
    while (used.has(prepPageKey(applyDocBase, page))) page++;
    return { docKey: prepPageKey(applyDocBase, page), label: applyDocLabel(page) };
  }

  function startAttachApplyDoc() {
    setError(null);
    uploadRef.current = nextApplyDocKey(new Set(applyDocFiles.map((f) => f.doc_key)));
    docInputRef.current?.click();
  }

  // Google ドライブのリンクで登録する（ファイルはアップロードしない。空いている枝番キーに入れる）
  async function registerApplyDocLink() {
    const url = applyDocLink.trim();
    if (!url) return;
    const target = nextApplyDocKey(new Set(applyDocFiles.map((f) => f.doc_key)));
    setBusyKey(target.docKey);
    setError(null);
    try {
      const res = await registerOnboardingDocLink(workerId, target.docKey, target.label, url);
      if (!res.ok) throw new Error(res.message);
      setApplyDocLink("");
      await loadDocs();
      notifyWorkerDocsChanged(workerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "リンクの登録に失敗しました");
    } finally {
      setBusyKey(null);
    }
  }

  // ドラッグ&ドロップでの添付（複数ファイルをまとめて添付できる）
  async function dropApplyDocs(list: FileList) {
    setError(null);
    const used = new Set(applyDocFiles.map((f) => f.doc_key));
    for (const file of Array.from(list)) {
      const target = nextApplyDocKey(used);
      used.add(target.docKey);
      await uploadDoc(target, file);
    }
  }

  async function removeDoc(key: string, label: string) {
    if (!window.confirm(`「${label}」の保存データを削除します。よろしいですか？`)) return;
    setBusyKey(key);
    setError(null);
    try {
      const res = await clearOnboardingDocFile(workerId, key);
      if (!res.ok) throw new Error(res.message);
      await loadDocs();
      notifyWorkerDocsChanged(workerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました");
    } finally {
      setBusyKey(null);
    }
  }

  async function previewDoc(id: string) {
    // リンクで登録した書類はそのリンクをそのまま開く
    const link = docs.find((d) => d.id === id)?.external_url;
    if (link) {
      window.open(link, "_blank", "noopener,noreferrer");
      return;
    }
    const res = await getOnboardingDocPreviewUrl(id);
    if (!res.ok) return setError(res.message);
    window.open(res.url, "_blank", "noopener,noreferrer");
  }

  async function downloadDoc(id: string) {
    const res = await getOnboardingDocDownloadUrl(id);
    if (!res.ok) return setError(res.message);
    const a = document.createElement("a");
    a.href = res.url;
    a.download = res.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function previewPhoto() {
    let url = photoUrl;
    if (!url && photoPath) url = await getWorkerPhotoUrl(photoPath);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  const inputCls =
    "rounded-lg border border-border bg-surface px-2.5 py-2 text-sm focus:border-brand focus:outline-none disabled:opacity-60";

  // 所属機関の業種が農業なら、農業特定技能加入通知書の章を出す
  useEffect(() => {
    if (!prepOrgId) return;
    let cancelled = false;
    void createClient()
      .from("organizations")
      .select("industry")
      .eq("id", prepOrgId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const industry = ((data as { industry?: string | null } | null)?.industry ?? "").trim();
        setPrepOrgAgri(isAgricultureIndustry(industry));
        setPrepOrgIndustry(industry || null);
      });
    return () => {
      cancelled = true;
    };
  }, [prepOrgId]);

  // 書類ごとの「誰に・いつ」（依頼先と依頼日からの日数）
  const docRequesteeOf = (item: (typeof items)[number]) => {
    const ds = docStatuses[item.def.id];
    if (!ds) return null;
    const opt = prepStatusOption(item.def.id, ds.status);
    const r = prepDocRequestee(ds.status, ds.note, {
      hasIssuerField: !!opt?.extras?.some((e) => e.kind === "issuer"),
      done: item.satisfied || !!opt?.done,
    });
    return r ? { ...r, days: daysSince(ds.date_on, today) } : null;
  };
  // 4つのグループ: まだ揃っていない（しるし無し）／申請後に郵送／申請後に発行のみ（郵送しない）／揃った
  const missingItems = items.filter(
    (i) =>
      !i.satisfied &&
      !docStatuses[i.def.id]?.mail_after_apply &&
      !docStatuses[i.def.id]?.issue_no_mail,
  );
  const mailItems = items.filter((i) => !i.satisfied && !!docStatuses[i.def.id]?.mail_after_apply);
  // 申請後に発行はするが入管へは郵送しない書類（0174）。郵送のしるしが付いているものは郵送が優先
  const issueOnlyItems = items.filter(
    (i) =>
      !i.satisfied &&
      !docStatuses[i.def.id]?.mail_after_apply &&
      !!docStatuses[i.def.id]?.issue_no_mail,
  );
  const doneItems = items.filter((i) => i.satisfied);
  const requesteeChips = requesteeCounts(missingItems.map(docRequesteeOf));
  const shownMissing = whoFilter
    ? missingItems.filter((i) => docRequesteeOf(i)?.who === whoFilter)
    : missingItems;
  const docLabelOf = (item: (typeof items)[number]) => prepDocLabel(item.def, docYearOf(item.def), currentReiwa);

  // 提出書類一覧表（在留資格変更。特定技能2号の準備なら2号の一覧表。在留期間更新なら更新の一覧表）。
  // 準備の内容が「特定技能2号更新の準備中」か、更新でいまの在留資格が特定技能2号
  // （か、2号の申請準備・合格証の組み合わせが2号）なら2号の更新の一覧表。
  // 保存した有／無と、申請準備の情報からの見当
  const submissionSsw2 =
    isSsw2Prep ||
    meta.app_content === SSW2_RENEWAL_APP_CONTENT ||
    meta.cert_pattern === "特定技能2号" ||
    (meta.app_type === "更新" && isSsw2Holder(workerRow?.residence_status));
  const submissionRenewal = meta.app_type === "更新";
  const submissionRows =
    unified && current && (meta.app_type === "変更" || submissionRenewal)
      ? buildSubmissionRows(
          current.submission_marks ?? {},
          {
            jointKind: current.joint_kind,
            hasKokuho: meta.has_kokuho,
            hasNenkin: meta.has_nenkin,
            flexYear: orgIntake ? needsFlexDocs(orgIntake.flex_hours_kind ?? "") : null,
            assen: (currentTodo ?? fallbackTodo)?.assen ?? "",
            nationality: prepNationality,
            certPattern: effectiveCertPattern(meta),
          },
          {
            agri: prepOrgAgri || isAgricultureIndustry(workerRow?.field),
            // 建設の第3表は所属機関の業種か外国人の分野が建設のとき（「建設業」も建設）
            construction: isConstructionIndustry(prepOrgIndustry) || isConstructionIndustry(workerRow?.field),
            ssw2: submissionSsw2,
            renewal: submissionRenewal,
          },
        )
      : null;

  // 提出書類一覧表の行に直接添付するファイル（アプリの「必要な書類」に無い書類）。保存先は prep_sl_*
  const submissionAttachDef = (row: SubmissionRow): PrepDocDef => ({
    id: `sl:${row.key}`,
    label: `${isFieldSubmissionTable(row.table) ? "第3表 " : ""}${row.no}${row.sub ?? ""} ${row.label}`,
    appliesTo: ["変更", "更新"],
    source: { kind: "doc", docKey: submissionAttachKey(row.key) },
    manageInline: true,
  });

  // 添付した書類（在留カード・顔写真・パスポート以外）をまとめる計画と、添付の無い書類。
  // 課税・納税証明書は、証明書類の請求に届いた証明書も候補に入れ、2つ以上あれば選んでもらう
  const bundleChosen = applyBundleChoices<BundleFile>(
    items.map((i) => ({
      id: i.def.id,
      label: docLabelOf(i),
      kind: i.def.source.kind,
      satisfied: i.satisfied,
      mailAfterApply: !!docStatuses[i.def.id]?.mail_after_apply,
      issueNoMail: !!docStatuses[i.def.id]?.issue_no_mail,
      files: [
        ...docFilesFor(i.def).map((d) => ({
          key: `prep:${d.id}`,
          id: d.id,
          name: d.file_name || docLabelOf(i),
          source: "prep" as const,
          link: !d.storage_path,
        })),
        ...(PREP_BUNDLE_CHOOSE_IDS.has(i.def.id) ? (mailCertFiles[i.def.id] ?? []) : []),
      ],
    })),
    bundleChoices,
  );
  // 一本化（試験中）では、提出書類一覧表で「有」にした書類だけを、一覧表の順にまとめる
  const bundlePlan = (() => {
    if (!submissionRows) return prepBundlePlan(bundleChosen.items);
    const byId = new Map(bundleChosen.items.map((i) => [i.id, i]));
    const rowByKey = new Map(submissionRows.map((r) => [r.key, r]));
    // 理由書を作った（または添付した）行
    const reasonKeys = new Set(submissionRows.map((r) => r.key).filter((k) => reasonFilesFor(k).length > 0));
    const ordered = submissionBundleOrder(submissionRows, reasonKeys).flatMap((o) => {
      if (o.id.startsWith("reason:")) {
        const key = o.id.slice(7);
        const row = rowByKey.get(key);
        return [
          {
            id: o.id,
            label: `理由書（${row ? `${row.no}${row.sub ?? ""} ${row.label}` : key}）`,
            kind: "doc",
            satisfied: true,
            mailAfterApply: false,
            issueNoMail: false,
            files: reasonFilesFor(key).map((d) => ({
              key: `prep:${d.id}`,
              id: d.id,
              name: d.file_name || "理由書",
              source: "prep" as const,
              link: !d.storage_path,
            })),
          },
        ];
      }
      if (!o.id.startsWith("sl:")) {
        const it = byId.get(o.id);
        return it ? [it] : [];
      }
      const row = rowByKey.get(o.id.slice(3));
      if (!row) return [];
      const def = submissionAttachDef(row);
      // 在留資格変更許可申請書の行のすぐ後に、所属機関の別紙を入れる（無ければ何も足さない。更新申請書には入れない）
      const annex =
        isChangeAppSubmissionRow(row.key) && orgAnnexFiles.length > 0
          ? [
              {
                id: `org-annex:${row.key}`,
                label: `${def.label}の別紙（所属機関）`,
                kind: "doc",
                satisfied: true,
                mailAfterApply: false,
                issueNoMail: false,
                files: orgAnnexFiles,
              },
            ]
          : [];
      // この行に添付したファイル。無ければ、全員共通の人材サービス総合サイトの画面（7(2)）・
      // 所属機関の協議会の加入通知書（第3表 3）を使う（どちらも行に添付しなくてよい書類）
      const own: BundleFile[] = docFilesFor(def).map((d) => ({
        key: `prep:${d.id}`,
        id: d.id,
        name: d.file_name || def.label,
        source: "prep" as const,
        link: !d.storage_path,
      }));
      const ck = canonicalSubmissionKey(row.key);
      const rowFiles =
        own.length > 0 ? own : ck === "t1-7-2" ? listingFiles : ck === "t3a-3" || row.key === "s2a-3" ? orgAgriNoticeFiles : own;
      return [
        {
          id: o.id,
          label: def.label,
          kind: "doc",
          // 「必要な書類」でも揃える書類（15・20）は、この行の添付が無くてもお知らせに出さない
          satisfied: (submissionLink(row.key)?.docs ?? []).length > 0,
          mailAfterApply: false,
          issueNoMail: false,
          files: rowFiles,
        },
        ...annex,
      ];
    });
    return prepBundlePlan(ordered, { keepOrder: true });
  })();
  const toggleBundleChoice = (docId: string, key: string) =>
    setBundleChoices((prev) => {
      const cur = new Set(prev[docId] ?? []);
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      return { ...prev, [docId]: [...cur] };
    });
  const previewBundleFile = async (f: BundleFile) => {
    if (f.source === "prep") return void previewDoc(f.id);
    const res =
      f.source === "org"
        ? await getOrgFilePreviewUrl(f.id)
        : f.source === "support"
          ? await getSupportOrgFilePreviewUrl(f.id)
          : await getMailingFilePreviewUrl(f.id);
    if (res.ok) window.open(res.url, "_blank", "noopener,noreferrer");
    else setError(res.message);
  };
  // 添付した書類を1つの PDF にしてダウンロードする（画像は A4 に1枚ずつ。PDF はそのままページを足す）
  async function downloadBundle() {
    if (bundlePlan.targets.length === 0) {
      setBundleNotice("まとめられる添付がありません。");
      return;
    }
    const warnLines = [
      ...bundlePlan.missing.map((m) => `・${m.label}（${m.reason}）`),
      ...bundleChosen.unchosen.map((c) => `・${c.label}（どの証明書を入れるか未選択）`),
    ];
    if (
      warnLines.length > 0 &&
      !window.confirm(
        `PDF に入らない書類があります（${warnLines.length}件）:\n\n${warnLines.join("\n")}\n\n添付されている書類だけで PDF を作りますか？`,
      )
    )
      return;
    setBundleBusy(true);
    setBundleNotice(null);
    try {
      const parts: PdfPart[] = [];
      const skipped: string[] = [];
      // 先頭に、○を付けた提出書類一覧表（入管の様式）を入れる（入管には一覧表を先頭に番号順で出す）
      let listIncluded = false;
      if (submissionRows && canFillSubmissionPdf(submissionRows)) {
        try {
          const listBytes = await buildSubmissionListPdf({
            rows: submissionRows,
            workerName: workerRow?.name ?? "",
            orgName: prepOrgName,
            past: current?.submission_past ?? {},
          });
          parts.push({ kind: "pdf", bytes: listBytes, name: "提出書類一覧表" });
          listIncluded = true;
        } catch (err) {
          skipped.push(`提出書類一覧表（${err instanceof Error ? err.message : "作れませんでした"}）`);
        }
      } else if (submissionRows) {
        skipped.push("提出書類一覧表（入管の様式の PDF がまだ無い一覧表なので、印刷から別に出してください）");
      }
      for (const t of bundlePlan.targets) {
        for (const f of t.files) {
          if (f.link) {
            skipped.push(`${t.label}（リンクで登録）`);
            continue;
          }
          const res =
            f.source === "prep"
              ? await getOnboardingDocDownloadUrl(f.id)
              : await (
                  f.source === "org"
                    ? getOrgFilePreviewUrl(f.id)
                    : f.source === "support"
                      ? getSupportOrgFilePreviewUrl(f.id)
                      : getMailingFilePreviewUrl(f.id)
                ).then((r) =>
                  r.ok ? { ...r, fileName: f.name } : r,
                );
          if (!res.ok) {
            skipped.push(`${t.label}（${res.message}）`);
            continue;
          }
          const blob = await (await fetch(res.url)).blob();
          const part = await blobToPdfPart(blob, f.name || res.fileName);
          if (part) parts.push(part);
          else skipped.push(`${t.label}（画像・PDF以外のファイル）`);
        }
      }
      if (parts.length === (listIncluded ? 1 : 0)) throw new Error("まとめられるファイルがありませんでした。");
      const bytes = await mergePdfParts(parts, { rasterize: rasterizePdfInBrowser });
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = prepBundleFileName(workerRow?.name ?? "", current?.todo_no ?? "");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setBundleNotice(
        `${listIncluded ? "提出書類一覧表を先頭にして、" : ""}${parts.length}ファイルを1つの PDF にまとめました。${skipped.length > 0 ? `まとめられなかったもの: ${skipped.join("、")}` : ""}`,
      );
    } catch (err) {
      setBundleNotice(err instanceof Error ? err.message : "PDF の作成に失敗しました");
    } finally {
      setBundleBusy(false);
    }
  }
  // 提出書類一覧表で「有」なのに何も添付していない行（申請後に郵送・発行のみにした書類は除く）。
  // 人材サービス総合サイトの画面（全員共通）と協議会の加入通知書（所属機関の添付）は、行に添付しなくてよいので除く
  const missingAttachKeys = (() => {
    if (!submissionRows) return [];
    const exempt = new Set(["t1-7-2", "t3a-3"]);
    const out = new Set<string>();
    for (const m of bundlePlan.missing) {
      if (m.reason !== "未添付") continue;
      if (m.id.startsWith("sl:")) out.add(m.id.slice(3));
      else
        for (const r of submissionRows)
          if (r.mark === "有" && (submissionLink(r.key)?.docs ?? []).includes(m.id)) out.add(r.key);
    }
    return submissionRows
      .filter((r) => r.mark === "有" && out.has(r.key) && !exempt.has(canonicalSubmissionKey(r.key)))
      .map((r) => r.key);
  })();

  // 「何の書類を待っていますか？」に1回で入れる文（まだ揃っていない書類と依頼先）
  const waitingSuggestion = waitingNoteFromMissing(
    missingItems.map((i) => ({ label: docLabelOf(i), who: docRequesteeOf(i)?.who })),
  );

  // あっせんは必須（有り、または無しで理由まで）
  const assenTodo = currentTodo ?? fallbackTodo;

  const assenOk = assenDecided(assenTodo?.assen, assenTodo?.assen_note);

  // ステータスを変える前の確認。「入管へ申請！！」にするときだけ、足りない書類とあっせんを確かめる
  const confirmBeforeStatus = async (next: string): Promise<boolean> => {
    if (!isImmigrationAppliedStatus(next) || current == null) return true;
    // あっせん有りなら、準備している所属機関での求職の記録（採用）があるかを先に確かめる。無ければ申請にしない
    if (assenTodo?.assen === "あり") {
      const { data, error: jErr } = await createClient()
        .from("job_applications")
        .select("organization_id, result")
        .eq("worker_id", workerId);
      if (!jErr) {
        const problem = assenJobRecordProblem(
          (data as { organization_id: string | null; result: string | null }[] | null) ?? [],
          prepOrgId ?? null,
        );
        if (problem) {
          setJobRecordAlert(problem);
          return false;
        }
      }
    }
    const missingDocs = meta.app_type ? missingItems : [];
    if (missingDocs.length === 0 && assenOk) return true;
    return new Promise<boolean>((resolve) => {
      applyResolveRef.current = resolve;
      setApplyConfirm({
        missing: missingDocs.map((i) => ({
          id: i.def.id,
          label: docLabelOf(i),
          note: docStatuses[i.def.id]?.status ?? "",
          mailable: !PREP_MAIL_AFTER_HIDDEN.has(i.def.id),
        })),
        mailList: mailItems.map(docLabelOf),
        assenMissing: !assenOk,
      });
    });
  };
  const closeApplyConfirm = (ok: boolean) => {
    applyResolveRef.current?.(ok);
    applyResolveRef.current = null;
    setApplyConfirm(null);
  };

  // 書類1行ぶん（必要な書類の4つのグループで共用）。mailMode: 申請後の扱いのチェック（toggle）／
  // 郵送の取り消し（undo）／発行のみの取り消し（undo-issue）／出さない（none）
  const renderDocRow = (
    item: (typeof items)[number],
    mailMode: "toggle" | "undo" | "undo-issue" | "none",
  ) => {
              const key = resolveDocKey(item.def);
              const files = docFilesFor(item.def);
              const isPhoto = item.def.source.kind === "photo";
              // 在留カード・パスポートは別のセクション（在留カード・指定書／出入国の記録）で
              // 管理しているファイルを、この行にも表示する
              const isCard = item.def.source.kind === "residenceCardDoc";
              const isPassport = item.def.source.kind === "passportFile";
              const sharedFiles = isCard
                ? cardDocs.map((d) => ({ id: d.id, name: d.fileName || "在留カード", url: d.url }))
                : isPassport
                  ? passportFiles.map((f) => ({ id: f.id, name: f.file_name, url: null }))
                  : [];
              const busyForRow = isPhoto
                ? busyKey === "photo"
                : isCard
                  ? busyKey === CARD_BUSY_KEY
                  : isPassport
                    ? busyKey === PASSPORT_BUSY_KEY
                    : busyKey != null && key != null && busyKey.startsWith(key);
              return (
                <DocRow
                  key={item.def.id}
                  item={item}
                  meta={meta}
                  workerId={workerId}
                  files={files}
                  sharedFiles={sharedFiles}
                  onPreviewShared={(f) => {
                    if (f.url) window.open(f.url, "_blank", "noopener");
                    else void previewPassportFile(f.id);
                  }}
                  isPhoto={isPhoto}
                  canEdit={canEdit}
                  busy={busyForRow}
                  periodNote={isCard ? periodNote : ""}
                  nationality={prepNationality}
                  ds={{ ...EMPTY_PREP_DOC_STATUS, ...(docStatuses[item.def.id] ?? {}) }}
                  // 源泉徴収票と課税証明書は金額を突き合わせるので、相手の金額も渡す
                  gensenKazei={
                    item.def.id === "gensen" || item.def.id === "kazei"
                      ? compareGensenKazei(
                          docStatuses.kazei?.amount ?? "",
                          docStatuses.gensen?.amount ?? "",
                        )
                      : null
                  }
                  custodyNo={custodyNo}
                  mailingRecords={mailingRecords}
                  todoNo={current?.todo_no ?? ""}
                  healthOn={healthOn}
                  plannedAppOn={current?.planned_app_on ?? null}
                  onSaveHealthOn={saveHealthOn}
                  onSavePlannedAppOn={(v) => void saveExtras({ planned_app_on: v })}
                  onPatchStatus={(patch, save) => patchDocStatus(item.def.id, patch, save)}
                  onAttach={() => startAttach(item.def)}
                  onDropFiles={(files) => void dropAttach(item.def, files)}
                  priorNote={priorNoteFor(item.def)}
                  docYear={docYearOf(item.def)}
                  otherYears={otherAttachedYears(item.def, docs, docYearOf(item.def)).map((y) => ({
                    year: y,
                    files: docs.filter(
                      (d) => d.storage_path && item.def.source.kind === "docYear" && yearOfPrepDocKey(item.def.source.baseKey, d.doc_key) === y,
                    ),
                  }))}
                  onUseYear={(y) => patchDocStatus(item.def.id, { use_reiwa: y })}
                  onAddPage={() => startAttachPage(item.def, files)}
                  onRemoveFile={(f) =>
                    void removeDoc(
                      f.doc_key,
                      `${prepDocLabel(item.def, docYearOf(item.def), currentReiwa)}（${f.file_name}）`,
                    )
                  }
                  onPreviewFile={(f) => void previewDoc(f.id)}
                  onPreviewPhoto={() => void previewPhoto()}
                  onDownloadFile={(f) => void downloadDoc(f.id)}
                  requestee={docRequesteeOf(item)}
                  mailMode={mailMode}
                  extraSection={
                    item.def.id === "suisenjo" ? (
                      <SuisenFormPanel
                        workerId={workerId}
                        nationality={prepNationality}
                        orgId={prepOrgId ?? null}
                        orgName={prepOrgName}
                        todoNo={current?.todo_no ?? ""}
                        canEdit={canEdit}
                        residenceStatus={workerRow?.residence_status ?? ""}
                        docs={docs}
                        passportFileCount={passportFiles.length}
                        mode="summary"
                        passportFiles={[
                          ...passportFiles.map((f) => ({
                            id: f.id,
                            source: "passport" as const,
                            label: `パスポート（${f.kind || "出入国の記録"}）${f.file_name ? `・${f.file_name}` : ""}`,
                            date: f.created_at.slice(0, 10),
                          })),
                          ...docs
                            .filter((d) => d.storage_path && d.doc_key.startsWith("cert_passport"))
                            .map((d) => ({
                              id: d.id,
                              source: "doc" as const,
                              label: `パスポートの写し（入社書類）${d.file_name ? `・${d.file_name}` : ""}`,
                              date: (d.created_at ?? "").slice(0, 10),
                            })),
                        ]}
                      />
                    ) : null
                  }
                />
              );
  };

  // 支援計画書の日付の章（一本化の試験中は提出書類一覧表の上、今の画面では「あっせん」の下に出す）
  const planDatesSection = current ? (
      <PrepSection id="prep-dates" title="支援計画書の日付">
        <div className="flex flex-col gap-3">
        {/* 支援計画書の日付計算ツール（求人日付のカレンダー表示付き）と保存済みの日付 */}
        <Link
          href={`/todos/plan-dates?workerId=${workerId}&name=${encodeURIComponent(
            workerRow?.name ?? "",
          )}&todo=${encodeURIComponent(current.todo_no)}`}
          className="flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-bold text-brand"
        >
          📅 日付計算: 支援計画書の日付計算ツール（求人日付のカレンダー表示付き）を開く →
        </Link>
        <SavedPlanDatesSection
          workerId={workerId}
          todoNo={current.todo_no}
          canEdit={canEdit}
          workerName={workerRow?.name ?? ""}
          appContent={meta.app_content ?? ""}
          renewal={meta.app_type === "更新"}
          onSaved={() => setPrepInfoKey((k) => k + 1)}
        />
        </div>
      </PrepSection>
  ) : null;

  return (
    <div>
      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}

      {/* 左にステータス・申請後に郵送するリスト・メモ（スクロールしてもついてくる）、右に章を上から並べる */}
      <div className="lg:flex lg:items-start lg:gap-4">
      <aside className="mb-4 flex flex-col gap-3 lg:sticky lg:top-20 lg:mb-0 lg:max-h-[calc(100vh-5.5rem)] lg:w-72 lg:shrink-0 lg:overflow-y-auto lg:pb-2">
        {/* ステータス（TODO一覧と同じ）・待っている書類・メモ */}
        <div className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-3">
          <p className="flex items-center gap-2 text-sm font-bold">
            <span className="flex-1">ステータス</span>
            {current != null && (
              <Link
                /* 同じタブで開く。別のタブだと戻る先が無く、「←」で行き来できなくなるため */
                href={`${prepDetailHref(workerId)}/print?todo=${encodeURIComponent(current.todo_no)}`}
                className="rounded-full bg-brand px-2.5 py-1 text-[10px] font-bold text-brand-foreground"
              >
                🖨 A4で印刷
              </Link>
            )}
          </p>
      {/* 申請準備TODOのステータス（本人の名前の下に常時表示・編集可） */}
      <PrepTodoStatusField
        todo={currentTodo}
        compact
        beforeStatusChange={confirmBeforeStatus}
        waitingSuggestion={waitingSuggestion}
        otherTodos={workerTodos.filter((t) => t.id !== currentTodo?.id)}
        listTodoNo={current?.todo_no ?? ""}
        options={todoOptions}
        canEdit={canEdit}
        onError={setError}
        onChanged={loadWorkerTodos}
        onUseTodoNo={(no) => void assignTodoNo(no)}
        onRenameTodo={
          current?.todo_no
            ? async (t) => {
                // TODO一覧の番号を準備リストの番号に変える（外国人の申請TODO番号も同じなら合わせる）
                const to = current.todo_no;
                await renameTodoNo(createClient(), "申請準備", workerId, t.todo_no, to);
                if (renewalWorker?.residence_renewal_todo === t.todo_no) {
                  await updateWorker(createClient(), workerId, { residence_renewal_todo: to });
                  setRenewalWorker((w) => (w ? { ...w, residence_renewal_todo: to } : w));
                }
                loadWorkerTodos();
              }
            : undefined
        }
        onCreate={
          current?.todo_no
            ? async () => {
                // この番号の申請準備TODOをTODO一覧に作る（あれば何もしない）
                await ensurePrepTodo(createClient(), {
                  worker_id: workerId,
                  title: meta.app_content ? prepSituationLabel(meta.app_content) : "申請準備",
                  todo_no: current.todo_no,
                });
                loadWorkerTodos();
              }
            : undefined
        }
      />
          {canEdit && (
            <SubmitListNotice workerId={workerId} todo={currentTodo} todos={workerTodos} />
          )}

          {current != null && (
            <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-1 border-t border-border pt-2 text-[11px]">
              <dt className="text-muted">担当者</dt>
              <dd className="font-bold">{meta.tantou || "未定"}</dd>
              <dt className="text-muted">取次士</dt>
              <dd className="font-bold">
                {(currentTodo ?? fallbackTodo)?.self_apply
                  ? "本人申請"
                  : (currentTodo ?? fallbackTodo)?.agent_name || "未定"}
              </dd>
              <dt className="text-muted">申請予定</dt>
              <dd className="font-bold">{current.planned_app_on || "未定"}</dd>
              <dt className="text-muted">署名</dt>
              <dd className="font-bold">{current.sign_status || "未選択"}</dd>
            </dl>
          )}
        </div>
        {current != null && (
          <>
          {/* ステータスの下: 申請後に入管へ郵送するリスト（申請一覧の「申請後の郵送・タスク」と同じ） */}
          <PostApplyList
            docIds={Object.entries(docStatuses)
              .filter(([, v]) => v.mail_after_apply)
              .map(([id]) => id)}
            issueOnlyDocs={Object.entries(docStatuses)
              .filter(([, v]) => v.issue_no_mail && !v.mail_after_apply)
              // 必要な書類の準備で「揃った」になっている書類（添付あり・対象外など）は発行済み
              .map(([id, v]) => ({
                docId: id,
                done: isIssueOnlyDocDone(id, v.status, new Set(items.filter((i) => i.satisfied).map((i) => i.def.id))),
              }))}
            tasks={current.post_apply_tasks ?? []}
            canEdit={canEdit}
            mailings={current.post_apply_mailings ?? []}
            onSaveMailings={(post_apply_mailings) => void saveExtras({ post_apply_mailings })}
            onSaveTasks={(post_apply_tasks) => void saveExtras({ post_apply_tasks })}
            notes={current.post_apply_notes ?? {}}
            onSaveNotes={(post_apply_notes) => void saveExtras({ post_apply_notes })}
            compact
          />
          </>
        )}

        {/* メモ（いま何を依頼していて何を待っているか）。A4印刷のメモ欄にも印字される */}
        {current && (
          <PrepMemoField
            key={current.id}
            memo={current.memo}
            canEdit={canEdit}
            onSave={(memo) => saveExtras({ memo })}
          />
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
      {/* 1. 基本情報・所属機関（TODO番号・連名・申請種別・所属機関・合格証・外国人の情報・保険） */}
      <PrepSection id="prep-basic" title="基本情報・所属機関">
      {/* 現在の住所（未登録なら入力して保存できる） */}
      <PrepAddressField
        workerId={workerId}
        address={workerRow?.address ?? ""}
        canEdit={canEdit}
        onSaved={(a) => setWorkerRow((w) => (w ? { ...w, address: a } : w))}
      />

      {/* TODO番号ごとの準備リスト切り替え */}
      <div className="mb-3 rounded-xl border border-border bg-background p-3">
        <p className="mb-2 text-xs font-bold text-muted">申請TODO番号</p>
        {lists.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {lists.map((l) => (
              <span
                key={l.id}
                className={`inline-flex items-center overflow-hidden rounded-full ${
                  selected === l.todo_no
                    ? "bg-brand text-brand-foreground"
                    : "border border-border text-muted"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelected(l.todo_no)}
                  className="px-3 py-1.5 text-xs font-bold"
                >
                  {l.todo_no || "（番号未設定）"}
                </button>
                {/* 間違えて追加したリストはここからすぐ削除できる（選択中のものだけ表示） */}
                {canEdit && selected === l.todo_no && (
                  <button
                    type="button"
                    aria-label={`準備リスト ${l.todo_no || "（番号未設定）"} を削除`}
                    onClick={removeList}
                    className="py-1.5 pl-0.5 pr-2.5"
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {/* 番号未設定のリスト: あとからここで番号を入れられる（TODO一覧の申請準備TODOの番号を候補に出す） */}
        {current != null && !current.todo_no && canEdit && (
          <div className="mb-2 rounded-lg border border-status-notice-fg/40 bg-status-notice-bg px-2.5 py-2 text-xs">
            <p className="font-bold text-status-notice-fg">
              TODO番号が未設定です。番号が決まったらここで入力してください（申請一覧・TODO一覧と紐づきます）。
            </p>
            <div className="mt-1.5 flex gap-2">
              <input
                value={assignNo}
                onChange={(e) => setAssignNo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && assignNo.trim() && !assigning) void assignTodoNo(assignNo);
                }}
                placeholder="例：TODO-2008"
                className={`${inputCls} min-w-0 flex-1`}
              />
              <button
                type="button"
                onClick={() => void assignTodoNo(assignNo)}
                disabled={assigning || !assignNo.trim()}
                className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                {assigning ? "登録中…" : "番号を登録"}
              </button>
            </div>
            {/* この外国人の申請準備TODO（TODO一覧）で、まだ準備リストに使っていない番号は1回で付けられる */}
            {(() => {
              const used = new Set(lists.map((l) => normalizeTodoKey(l.todo_no)));
              const candidates = workerTodos
                .map((t) => t.todo_no)
                .filter((no) => no && !used.has(normalizeTodoKey(no)));
              if (candidates.length === 0) return null;
              return (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-muted">TODO一覧の番号を使う：</span>
                  {candidates.map((no) => (
                    <button
                      key={no}
                      type="button"
                      disabled={assigning}
                      onClick={() => void assignTodoNo(no)}
                      className="rounded-full border border-brand bg-surface px-2.5 py-1 font-bold text-brand disabled:opacity-50"
                    >
                      {no} を使う
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
        {/* TODO番号の下: そのまま貼れる名称（メッセンジャー用・ファイル名用）。
            毎回手で組み立てなくてよいように、右のボタンでコピーできる */}
        {current != null && (
          <PrepTodoNames
            messenger={prepTodoName(current.todo_no, meta.app_content, meta.app_type)}
            fileName={prepTodoFileName(
              current.todo_no,
              meta.app_content,
              workerRow?.name ?? "",
              prepOrgName,
              meta.app_type,
            )}
          />
        )}

        {/* 追加フォームはTODO番号がまだ無いときだけ出す（1人1番号が基本。
            間違えて登録した番号は上のチップの🗑で削除してから登録し直す） */}
        {canEdit ? (
          lists.length === 0 && (
            <div className="flex gap-2">
              <input
                value={newTodo}
                onChange={(e) => setNewTodo(e.target.value)}
                placeholder="空のまま追加でTODO番号を自動採番"
                className={`${inputCls} min-w-0 flex-1`}
              />
              <button
                type="button"
                onClick={createList}
                disabled={creating}
                className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                {creating ? "作成中…" : "リストを追加"}
              </button>
            </div>
          )
        ) : (
          lists.length === 0 && <p className="text-xs text-muted">準備リストはまだありません。</p>
        )}

        {/* この番号が単独申請か連名申請か。連名なら相手を名前検索してTODO番号と紐づける */}
        {current != null && (
          <JointApplicationField
            workerId={workerId}
            workerName={workerRow?.name ?? ""}
            row={current}
            canEdit={canEdit}
            onChange={(patch) => void saveExtras(patch)}
          />
        )}

        {/* あっせんの有無（必須）。先にここで選び、有りなら下の「あっせんについて」に職業紹介事業者の情報が出る */}
        {current != null && (
          <div
            className={`mt-3 rounded-xl border-2 p-3 ${assenOk ? "border-border bg-background" : "border-seal/50 bg-seal/5"}`}
            id="prep-assen-choice"
          >
            <PrepAssenSection
              part="choice"
              workerId={workerId}
              todo={currentTodo ?? fallbackTodo}
              mismatch={!currentTodo && fallbackTodo != null}
              todoNo={current.todo_no}
              todoTitle={meta.app_content ? prepSituationLabel(meta.app_content) : "申請準備"}
              prepOrgId={prepOrgId}
              prepOrgName={prepOrgName}
              isRenewal={meta.app_type === "更新"}
              canEdit={canEdit}
              onError={setError}
              onChanged={loadWorkerTodos}
            />
          </div>
        )}

        {/* 所属機関への採用条件の確認（LINEグループで時給・居住費用を聞く）。
            ①所属機関の月給制／時給制 ②THANHに居住場所を聞く ③文章をコピー ＋ 履歴書の画像 */}
        {current != null && (
          <div className="mt-3" id="hire-check">
            <HireCheckPanel
              key={current.id}
              checklistId={current.id}
              workerName={workerRow?.name ?? ""}
              orgId={prepOrgId}
              orgName={prepOrgName}
              orgPaySystem={orgIntake?.pay_system ?? ""}
              stampFeePayer={effectiveStampFeePayer(current.stamp_fee_payer, prepOrgName, orgIntake?.stamp_fee_payer ?? "", current.app_content, { rules: stampRules, prepCreatedAt: current.created_at })}
              askStampFee={!defaultStampFeePayer(prepOrgName, orgIntake?.stamp_fee_payer ?? "", current.app_content, { rules: stampRules, prepCreatedAt: current.created_at })}
              onStampFeeSave={(v) => void saveExtras({ stamp_fee_payer: v })}
              value={current.hire_check ?? EMPTY_HIRE_CHECK}
              canEdit={canEdit}
              onSave={(next) => saveExtras({ hire_check: next })}
              newHireStatus={newHireStatusOfPrep(current.app_content ?? "", meta.app_type ?? "")}
              newHireWage={pickNewHireWage(orgIntake?.new_hire_wages, newHireStatusOfPrep(current.app_content ?? "", meta.app_type ?? ""))}
              newHireHousing={orgIntake?.new_hire_housing ?? ""}
              assen={assenTodo?.assen ?? ""}
              onAssenSave={
                assenTodo
                  ? (v) =>
                      void updateTodo(createClient(), assenTodo.id, { assen: v })
                        .then(loadWorkerTodos)
                        .catch((err) => setError(err instanceof Error ? err.message : "あっせんの保存に失敗しました"))
                  : undefined
              }
              wages={
                embedEmployment ? (
                  <PrepEmploymentSection workerId={workerId} canEdit={canEdit} showWages showContracts={false} />
                ) : (
                  <PrepWageSummary workerId={workerId} />
                )
              }
              onOrgPaySaved={(pay) =>
                setPrepOrgIntake((x) => (x && orgIntake ? { ...x, intake: { ...orgIntake, pay_system: pay } } : x))
              }
            />
          </div>
        )}

        {/* 申請準備（在留更新対象）と同じ入力欄。ここで「準備中」にすると
            申請一覧の「申請前＜入管提出！！＞」に出る（担当者は下の欄で選ぶ） */}
        {renewalWorker && canEdit && (
          <div className="mt-3 border-t border-dashed border-border pt-3">
            <p className="mb-2 text-xs font-bold text-muted">
              申請準備の対応状況（申請一覧の「申請前＜入管提出！！＞」に反映されます）
            </p>
            <WorkerRenewalFields
              key={`${renewalWorker.residence_renewal_todo}/${renewalWorker.residence_renewal_status}`}
              worker={renewalWorker}
              organizations={organizations}
              canEdit={canEdit}
              today={today}
              fixedTodo={selected ?? renewalWorker.residence_renewal_todo ?? ""}
              showTantou={false}
              showLinks={false}
              showPrepKind
              showSsw2Instructees={false}
            />
          </div>
        )}
      </div>

      {/* 条件の選択（申請種別の下に所属機関の情報を表示する） */}
      {current != null && (
      <div className="mb-3 space-y-2.5 rounded-xl border border-border bg-background p-3">
        {/* 収入印紙代の負担（申請種別の上）。特定技能2号に関わる申請は自動で本人負担、國崎青果の1号に関わる申請は自動で会社立替。
            未設定のまま（國崎青果以外）だと「収入印紙代の負担が未設定」の一覧に出る */}
        <StampFeePayerField
          value={current.stamp_fee_payer ?? ""}
          orgName={prepOrgName}
          orgDefault={orgIntake?.stamp_fee_payer ?? ""}
          appContent={meta.app_content}
          canEdit={canEdit}
          onSave={(v) => saveExtras({ stamp_fee_payer: v })}
          estimateHref={`${prepDetailHref(workerId)}/estimate?todo=${encodeURIComponent(current.todo_no)}`}
          rules={stampRules}
          prepCreatedAt={current.created_at}
        />
        {/* 見積・請求の明細（所属機関の売上明細から読み込んで、この申請の明細として登録する） */}
        <PrepEstimateItemsPanel
          key={current.id}
          saved={current.estimate_items ?? null}
          orgItems={
            meta.app_content || meta.app_type
              ? salesItemsForKind(orgIntake, salesKindOfPrep(meta.app_content, meta.app_type), prepOrgName)
              : []
          }
          orgId={prepOrgId}
          orgName={prepOrgName}
          salesKind={meta.app_content || meta.app_type ? salesKindOfPrep(meta.app_content, meta.app_type) : ""}
          orgUsesDefault={
            !!(meta.app_content || meta.app_type) &&
            !hasCustomSalesItems(orgIntake, salesKindOfPrep(meta.app_content, meta.app_type))
          }
          canEdit={canEdit}
          estimateHref={`${prepDetailHref(workerId)}/estimate?todo=${encodeURIComponent(current.todo_no)}`}
          onSave={(items) => saveExtras({ estimate_items: items })}
        />
        <div className="flex flex-wrap items-center gap-3">
          {/* 候補の文字が長いので、横並びにすると欄が枠からはみ出す。
              縦に並べて幅いっぱいにし、文字が長くても収まるようにする */}
          <label className="flex w-full min-w-0 flex-col gap-1 text-xs font-bold text-muted">
            申請種別
            {/* 準備の内容（只今の状況）と同じ7つから選ぶ。必要書類のチェックリストを
                決める app_type は、選んだ内容から自動で決まる */}
            <select
              value={meta.app_content}
              disabled={!canEdit}
              onChange={(e) => {
                void patchMeta({
                  app_content: e.target.value,
                  app_type: appTypeOfPrepSituation(e.target.value),
                  // 特定技能２号は２号の合格証だけ。ほかへ切り替えたときは未選択に戻す
                  cert_pattern:
                    e.target.value === SSW2_APP_CONTENT
                      ? "特定技能2号"
                      : meta.cert_pattern === "特定技能2号"
                        ? ""
                        : meta.cert_pattern,
                });
                // 申請種別で収入印紙代の負担が決まるもの（2号に関わる申請は本人負担、
                // 國崎青果の1号に関わる申請は会社立替）は、選んだときに負担も合わせる
                const autoPayer = autoStampFeePayer(e.target.value, prepOrgName, {
                  rules: stampRules,
                  prepCreatedAt: current?.created_at,
                });
                if (autoPayer && autoPayer !== (current?.stamp_fee_payer ?? "")) {
                  void saveExtras({ stamp_fee_payer: autoPayer });
                }
              }}
              className={`${inputCls} w-full min-w-0`}
            >
              <option value="">
                {/* 0121より前に申請種別だけ選んでいたぶんは、その言い方のまま出す */}
                {!meta.app_content && meta.app_type
                  ? `${PREP_APP_TYPE_LABELS[meta.app_type]}（以前の選び方）`
                  : "選択してください"}
              </option>
              {PREP_SITUATION_CHOICES.map((c) => (
                <option key={c.situation} value={c.situation}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
            対象年度 令和
            <input
              type="number"
              min={1}
              max={99}
              value={meta.target_reiwa ?? ""}
              disabled={!canEdit}
              placeholder={`${reiwaYear(today)}`}
              onChange={(e) =>
                patchMeta({ target_reiwa: e.target.value ? Number(e.target.value) : null })
              }
              className={`${inputCls} w-20 tabular-nums`}
            />
            年
          </label>
          <label className="flex items-center gap-1.5 text-xs font-bold text-muted">
            担当者
            <select
              value={meta.tantou}
              disabled={!canEdit}
              onChange={(e) => patchMeta({ tantou: e.target.value })}
              className={inputCls}
            >
              <option value="">未定（あとで申請一覧から設定可）</option>
              {PREP_TANTOU_OPTIONS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {/* 申請取次士（申請準備のTODOに保存。申請登録へ進むと申請登録の画面に転記される） */}
          <PrepAgentField
            todo={currentTodo ?? fallbackTodo}
            canEdit={canEdit}
            onChanged={loadWorkerTodos}
            onError={setError}
          />
        </div>

        {/* 申請種別の下: 所属機関の情報（住所・電話・代表者・協力確認書・売上高） */}
        <PrepOrgInfo
          key={`${prepOrgId ?? "none"}-${orgInfoKey}`}
          orgId={prepOrgId}
          canEdit={canEdit}
          workerId={workerId}
          currentOrganizationId={workerRow?.current_organization_id ?? null}
          onOrgChanged={(id) =>
            setWorkerRow((w) => (w ? { ...w, application_prep_organization_id: id } : w))
          }
        />

        {/* 合格証の組み合わせ（申請内容で必要な合格証が変わる。更新申請では不要）。
            特定技能２号の申請では２号の合格証だけなので、選び直せないようにする */}
        {meta.app_type && meta.app_type !== "更新" && (
          <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-xs font-bold text-muted">
              合格証の組み合わせ
              <select
                value={effectiveCertPattern(meta)}
                disabled={!canEdit}
                onChange={(e) =>
                  patchMeta({ cert_pattern: e.target.value as PrepChecklistMeta["cert_pattern"] })
                }
                className={inputCls}
              >
                {/* 特定技能２号の申請では、要るのは２号の合格証だけ。ほかの組み合わせは出さない */}
                {!isSsw2Prep && <option value="">未選択（合格証3種をすべて表示）</option>}
                {PREP_CERT_PATTERNS.filter((p) =>
                  isSsw2Prep ? p.value === "特定技能2号" : p.value !== "特定技能2号",
                ).map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            {/* 本人の合格証の登録状況。下までスクロールしなくても組み合わせを選べるようにする */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted">本人の登録状況:</span>
              {(
                [
                  ["専門級", "cert_senmonkyu"],
                  ["日本語", "cert_nihongo"],
                  ["専門外", "cert_senmongai"],
                  ["技能評価調書", "prep_hyoka_chosho"],
                ] as const
              ).map(([certLabel, certKey]) => {
                // 合格証は受験情報ごとに分けて添付できるため、枝番のキーも登録済みとして数える
                const has = [...filledDocKeys].some((k) => isCertDocKeyOf(certKey, k));
                return (
                  <span
                    key={certKey}
                    className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      has
                        ? "bg-status-approved-bg text-status-approved-fg"
                        : "bg-seal/10 text-seal"
                    }`}
                  >
                    {has && <CheckCircle2 size={11} />}
                    {certLabel} {has ? "登録済み" : "未登録"}
                  </span>
                );
              })}
            </div>
            {/* 外国人詳細で登録している合格証の項目と、アップロード済みの合格証データ。
                ここで内容を確認してから上の組み合わせを選べる */}
            <div className="space-y-1 rounded-lg bg-surface/60 p-2">
              <p className="text-[11px] font-bold text-muted">外国人詳細で登録している合格証</p>
              <p className="text-[11px]">
                専門級の合格名: {workerRow?.specialty_grade || "未登録"}
                <span className="mx-1 text-muted">／</span>
                その他の資格・合格名: {workerRow?.other_qualifications || "未登録"}
              </p>
              {(
                [
                  ["専門級の合格証", "cert_senmonkyu"],
                  ["日本語の合格証", "cert_nihongo"],
                  ["専門外の合格証", "cert_senmongai"],
                  ["技能評価調書", "prep_hyoka_chosho"],
                ] as const
              ).map(([certLabel, certKey]) => {
                const certFiles = docs.filter(
                  (d) =>
                    d.storage_path &&
                    (isPrepPageKeyOf(certKey, d.doc_key) || isCertDocKeyOf(certKey, d.doc_key)),
                );
                return (
                  <div key={certKey} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold">{certLabel}:</span>
                    {certFiles.length === 0 ? (
                      <span className="text-muted">データなし</span>
                    ) : (
                      certFiles.map((f) => (
                        <span key={f.id} className="inline-flex items-center gap-1">
                          <AttachedFileButton
                            fileName={f.file_name}
                            onOpen={() => void previewDoc(f.id)}
                            className="max-w-[14rem]"
                          />
                          <IconButton label="ダウンロード" onClick={() => void downloadDoc(f.id)}>
                            <Download size={11} />
                          </IconButton>
                        </span>
                      ))
                    )}
                  </div>
                );
              })}
              <p className="text-[10px] text-muted">
                この登録状況とデータを見て、上の「合格証の組み合わせ」を選んでください。
              </p>
              {/* まだ添付していない合格証・調書はここから添付できる（外国人詳細と同じ保存先） */}
              <div className="border-t border-dashed border-border pt-1.5">
                <p className="mb-1 text-[10px] font-bold text-muted">
                  添付・差し替え（外国人詳細と同じ保存先に入ります）
                </p>
                <WorkerCertDocRows
                  workerId={workerId}
                  canEdit={canEdit}
                  defs={[
                    { key: "cert_senmonkyu", label: "専門級の合格証" },
                    { key: "cert_nihongo", label: "日本語の合格証" },
                    { key: "cert_senmongai", label: "専門外の合格証" },
                    { key: "prep_hyoka_chosho", label: "技能評価調書" },
                  ]}
                />
              </div>
              {/* 良好に修了した技能実習2号（職種名・作業名・良好修了の証明）もこの場で入力できる */}
              <Jisshu2Section workerId={workerId} canEdit={canEdit} />
            </div>
          </div>
        )}
        {/* 特定技能２号のときだけ、誓約書に書く指導対象者をここで選ぶ。
            申請種別のすぐ下に置いて、探さなくても目に入るようにする */}
        {(isSsw2Prep || meta.app_content === SSW2_RENEWAL_APP_CONTENT) && workerRow && (
          <div id="prep-ssw2-instructees" className="scroll-mt-24">
          <Ssw2Instructees
            workerId={workerId}
            workerName={workerRow.name}
            organizationId={prepOrgId || workerRow.current_organization_id}
            field={workerRow.field}
            canEdit={canEdit}
          />
          </div>
        )}
        {/* 特定技能２号のときだけ、誓約書（参考様式第１－３２号）に貼る文章のページへの導線を出す */}
        {isSsw2Prep && (
          <Link
            href={`/workers/${workerId}/ssw2-pledge`}
            className="flex items-center gap-1.5 rounded-lg border border-brand bg-brand/5 px-3 py-2 text-xs font-bold text-brand"
          >
            <FileText size={14} />
            ２号の誓約書（参考様式第１－３２号）に貼る文章を開く →
          </Link>
        )}
        {isSsw2Prep && (
          <Link href={SSW2_PLEDGE_GUIDE_HREF} className="text-[11px] font-bold text-brand underline">
            どこに何を入れるかの案内（所属機関・申請準備・貼る文章）→
          </Link>
        )}
        {/* 在留カード・パスポート情報（外国人詳細から自動反映。どの申請種別でも表示） */}
        {workerRow && (
          <div className="space-y-0.5 rounded-lg bg-surface/60 p-2">
            <p className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold text-muted">
              外国人の情報（外国人詳細から自動反映）
              <Link
                href={`/workers/${workerId}`}
                className="font-bold text-brand hover:underline"
              >
                外国人詳細で直す →
              </Link>
            </p>
            {(
              [
                ["氏名", workerRow.kana ? `${workerRow.name}（${workerRow.kana}）` : workerRow.name],
                ["生年月日", workerRow.birth],
                ["国籍", workerRow.nationality],
                ["本国における居住地", workerRow.home_address],
                ["住所", workerRow.address],
                ["在留資格", workerRow.residence_status],
                ["在留期間", workerRow.residence_period],
                ["在留カード番号", workerRow.residence_card_no],
                ["在留期限", workerRow.residence_expiry_date],
                ["パスポート番号", workerRow.passport_no],
                ["パスポート有効期限", workerRow.passport_expiry_date],
              ] as const
            ).map(([label, value]) => {
              // 未登録の欄は、この場で入力して外国人詳細に保存できる（外国人詳細の列と1対1のものだけ）
              const fill = WORKER_INFO_FILL[label];
              if (!value && canEdit && fill) {
                return (
                  <WorkerInfoFillLine
                    key={label}
                    label={label}
                    type={fill.type}
                    onSave={async (v) => {
                      await updateWorker(createClient(), workerId, { [fill.column]: v });
                      setWorkerRow((w) => (w ? { ...w, [fill.column]: v } : w));
                    }}
                  />
                );
              }
              return (
                <p key={label} className="text-[11px] leading-relaxed">
                  <span className="text-muted">{label}: </span>
                  {value ? (
                    <span className="font-bold">{value}</span>
                  ) : (
                    <span className="text-seal">未登録</span>
                  )}
                </p>
              );
            })}
            {/* 外国人詳細の登録内容から自動で作られる履歴書もここから確認できる */}
            <p className="border-t border-dashed border-border pt-1 text-[11px]">
              <Link
                href={`/workers/${workerId}/resume`}
                target="_blank"
                className="font-bold text-brand hover:underline"
              >
                📄 履歴書を開く →
              </Link>
              <span className="ml-1 text-muted">
                （外国人詳細の登録内容から自動作成。職歴・住所もここで確認できます）
              </span>
            </p>
          </div>
        )}
        {/* 在留資格認定・特定活動は国保・国民年金の加入を問わないため、チェック欄を出さない */}
        {meta.app_type !== "認定" && meta.app_type !== "特定活動" && (
          // 健康保険・年金の種類（申請時点）。小さなチェックでは見逃すので、2つのうち1つを押す大きなボタンにする
          <div className="flex flex-col gap-2">
            <p className="text-xs font-black">いまの健康保険・年金（申請時点）</p>
            <InsuranceChoice
              title="健康保険（保険証）"
              value={meta.has_kokuho}
              disabled={!canEdit}
              onChange={(v) => patchMeta({ has_kokuho: v })}
              off={{ label: "会社の健康保険（社会保険）", hint: "協会けんぽ・健康保険組合など。会社で加入" }}
              on={{ label: "国民健康保険", hint: "市区町村で加入" }}
              docs="必要な書類: 医療保険の資格情報（または資格確認書）の写し・国民健康保険料（税）の納付証明書"
            />
            <InsuranceChoice
              title="年金"
              value={meta.has_nenkin}
              disabled={!canEdit}
              onChange={(v) => patchMeta({ has_nenkin: v })}
              off={{ label: "厚生年金", hint: "会社で加入" }}
              on={{ label: "国民年金", hint: "自分で加入" }}
              docs="必要な書類: 被保険者記録照会回答票・被保険者記録照会（納付Ⅱ）または24か月分の領収証書の写し"
            />
            {isNenkinAlwaysRequired(meta.app_content) && (
              <span className="text-[11px] font-bold text-seal">
                この準備の内容（特定技能の更新・変更・2号）では、年金の種類にかかわらず年金記録が必ず必要です
              </span>
            )}
          </div>
        )}
      </div>
      )}

      </PrepSection>

      {/* 2. 前回の申請（1年以内）。必要な書類の前に置き、転用できるかを先に確かめる */}
          {/* 前回の申請（1年以内）の申請日・申請番号。課税・納税証明書などの再提出を省くときに書く */}
      <PrepSection id="prep-prior" title="前回の申請（1年以内）">
          <div>
            <PriorApplicationCard
              workerId={workerId}
              state={priorApp}
              canEdit={canEdit}
              prepOrganization={prepOrgId ? { id: prepOrgId, name: prepOrgName } : null}
              organizations={organizations}
              autoDocYears={prevListDocYears}
            />
          </div>
      </PrepSection>

      {current == null ? (
        <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">
          TODO番号を追加すると、そのTODOに対する準備リストが表示されます。
        </p>
      ) : (
        <>
      {/* 3. 必要な書類（まだ揃っていない／申請後に郵送／揃った） */}
      <PrepSection
        id="prep-docs"
        title="必要な書類の準備"
        right={
          meta.app_type ? (
            <span className="text-xs text-muted">
              {progress.done} / {progress.total} 件（{progress.percent}%）
            </span>
          ) : undefined
        }
      >
      {!meta.app_type ? (
        <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">
          申請種別を選ぶと、必要書類のチェックリストが表示されます。
        </p>
      ) : (
        <>
          {/* 全員分をまとめて見る（書類別・外国人別・所属機関別・依頼先別にしぼれる） */}
          <Link
            href="/todos/prep-docs"
            className="mb-3 inline-block text-xs font-bold text-brand underline"
          >
            ほかの人も含めて、まだ揃っていない書類を見る（書類別・所属機関別）→
          </Link>
          {/* 添付した書類（在留カード・顔写真・パスポート以外）を1つの PDF にまとめてダウンロード。
              添付の無い書類があれば赤字で知らせる */}
          <div className="mb-3 space-y-1.5 rounded-xl border border-border bg-background p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bundleBusy || bundlePlan.targets.length === 0}
                onClick={() => void downloadBundle()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                {bundleBusy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                添付した書類をまとめて PDF でダウンロード
              </button>
              <span className="text-[11px] text-muted">
                在留カード・顔写真・パスポートを除く、下の「PDF にまとめる書類」を、この並び順で1つの PDF にします
              </span>
            </div>
            {/* PDF に入る書類（並び順のとおり）。書類ごとにファイル名と、どこに添付したものかを出す */}
            {bundlePlan.targets.length > 0 ? (
              <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs">
                <p className="font-bold text-brand">
                  PDF にまとめる書類（{bundlePlan.targets.length}件・{bundlePlan.targets.reduce((n, t) => n + t.files.length, 0)}ファイル）
                </p>
                <ol className="mt-1 list-decimal space-y-1 pl-5">
                  {bundlePlan.targets.map((t) => (
                    <li key={t.id}>
                      <span className="font-bold">{t.label}</span>
                      <span className="ml-1 text-[11px] text-muted">（{t.files.length}ファイル）</span>
                      <ul className="mt-0.5 space-y-0.5">
                        {t.files.map((f) => (
                          <li key={f.key} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className={f.link ? "text-muted line-through" : ""}>{f.name}</span>
                            <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] text-muted">
                              {f.source === "prep"
                                ? "申請準備に添付"
                                : f.source === "org"
                                  ? "所属機関の添付"
                                  : f.source === "support"
                                    ? "登録支援機関の情報（全員共通）"
                                    : "証明書類の請求で届いた証明書"}
                            </span>
                            {f.link && <span className="text-[10px] text-seal">リンクのため PDF に入りません</span>}
                            <button
                              type="button"
                              onClick={() => void previewBundleFile(f)}
                              className="text-[11px] font-bold text-brand underline"
                            >
                              見る
                            </button>
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </div>
            ) : (
              <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted">
                PDF にまとめられる添付はまだありません（在留カード・顔写真・パスポートは入りません）。
              </p>
            )}
            {bundlePlan.missing.length > 0 && (
              <div className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
                <p className="flex items-center gap-1 font-bold">
                  <TriangleAlert size={13} />
                  まだ添付されていない書類があります（{bundlePlan.missing.length}件）
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {bundlePlan.missing.map((m) => (
                    <li key={m.id}>
                      {m.label}
                      {m.reason !== "未添付" && <span className="ml-1 text-[11px]">（{m.reason}）</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {/* 課税・納税証明書で候補が2つ以上あるとき、PDF に入れる証明書を選ぶ */}
            {bundleChosen.choosable.map((c) => {
              const picked = new Set(bundleChoices[c.id] ?? []);
              return (
                <div
                  key={c.id}
                  className={`rounded-lg border px-3 py-2 text-xs ${picked.size === 0 ? "border-seal/40 bg-seal/5" : "border-border bg-surface"}`}
                >
                  <p className="font-bold">
                    {c.label}：PDF に入れる証明書を選んでください（{c.files.length}件あります）
                    {picked.size === 0 && <span className="ml-1 text-seal">← 未選択のため、まだ入りません</span>}
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {c.files.map((f) => (
                      <li key={f.key} className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" checked={picked.has(f.key)} onChange={() => toggleBundleChoice(c.id, f.key)} className="h-4 w-4" />
                          <span>{f.name}</span>
                        </label>
                        <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] text-muted">
                          {f.source === "prep"
                                ? "申請準備に添付"
                                : f.source === "org"
                                  ? "所属機関の添付"
                                  : f.source === "support"
                                    ? "登録支援機関の情報（全員共通）"
                                    : "証明書類の請求で届いた証明書"}
                        </span>
                        <button type="button" onClick={() => void previewBundleFile(f)} className="text-[11px] font-bold text-brand underline">
                          見る
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {bundleNotice && <p className="text-[11px] font-bold text-brand">{bundleNotice}</p>}
          </div>
          {/* 全部揃ったときだけ知らせる（足りない書類は下の「まだ揃っていない」に並ぶ） */}
          {missing.length === 0 && (
            <p className="mb-3 flex items-center gap-1.5 rounded-xl bg-status-approved-bg px-3 py-2.5 text-sm font-bold text-status-approved-fg">
              <CheckCircle2 size={15} />
              必要書類はすべて揃っています（100%・{progress.total}件）
            </p>
          )}
          {/* 課税・納税証明書の「1月1日時点の住所」案内（郵送請求先の判断用） */}
          {meta.target_reiwa != null && (
            <div className="mb-3 rounded-xl border border-status-applied-fg/30 bg-status-applied-bg/40 px-3 py-2.5 text-xs text-status-applied-fg">
              <p className="font-bold">
                令和{meta.target_reiwa}年1月1日（{reiwaJan1(meta.target_reiwa)}）時点の住所
              </p>
              <p className="mt-0.5">
                {kazeiRefAddress
                  ? `${kazeiRefAddress.address} → この住所の市区町村へ課税・市県民税納税証明書を郵送請求してください。`
                  : "住所歴が未登録です。外国人詳細の「住所歴」に転入日と住所を登録すると、請求先を判定できます。"}
              </p>
            </div>
          )}

          {/* いま誰に何を頼んでいるか（押すとその人の分だけ表示） */}
          {requesteeChips.length > 0 && (
            <div className="mb-3">
              <p className="mb-1.5 text-xs font-bold text-muted">いま誰に何を頼んでいるか（押すとその人の分だけ表示）</p>
              <div className="flex flex-wrap gap-1.5">
                {requesteeChips.map((c) => (
                  <button
                    key={c.who}
                    type="button"
                    aria-pressed={whoFilter === c.who}
                    onClick={() => setWhoFilter((w) => (w === c.who ? null : c.who))}
                    className={`flex min-h-[36px] items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-xs ${
                      whoFilter === c.who ? "border-brand bg-brand/10" : "border-border bg-surface"
                    }`}
                  >
                    <RequesteeAvatar who={c.who} kind={c.kind} />
                    <span className="font-bold">{c.who}</span>
                    <span className="text-muted">{c.count}件</span>
                  </button>
                ))}
                {whoFilter && (
                  <button type="button" onClick={() => setWhoFilter(null)} className="px-2 text-xs font-bold text-brand underline">
                    絞り込みを外す
                  </button>
                )}
              </div>
            </div>
          )}

          {/* まだ揃っていない */}
          <p className="mb-1.5 border-b-2 border-seal/20 pb-1 text-sm font-bold text-seal">
            まだ揃っていない {missingItems.length}件
          </p>
          <p className="mb-2 rounded-lg border border-status-notice-fg/30 bg-status-notice-bg px-3 py-2 text-[11px] leading-relaxed">
            申請までに揃わない書類は、各行の<span className="font-bold">「申請後に郵送」</span>にチェックすると、下の「申請後に郵送」に移ります。ステータスを「入管へ申請！！」にしたときの確認でも追加できます。
          </p>
          {canEdit && (
            <p className="mb-2 flex items-start gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 py-2 text-[11px] leading-relaxed">
              <Upload size={14} className="mt-px shrink-0 text-brand" aria-hidden />
              <span>
                <span className="font-bold text-brand">画像・PDF は、その書類の行にドラッグ＆ドロップで添付できます</span>
                （パソコンのフォルダやデスクトップから、ファイルをつかんで行の上で離します。何枚でもまとめて添付できます）。
                ファイルを持ってくると添付できる行が点線で囲まれ、行に重ねると「ここに離すと◯◯に添付します」と出ます。「添付」ボタンから選んでも同じです。
              </span>
            </p>
          )}
          {shownMissing.length === 0 ? (
            <p className="mb-3 rounded-xl bg-background p-3 text-center text-xs text-muted">
              {whoFilter ? `${whoFilter}に頼んでいる書類はありません。` : "まだ揃っていない書類はありません。"}
            </p>
          ) : (
            <div className="mb-3 overflow-hidden rounded-xl border border-border">
              {shownMissing.map((item) => renderDocRow(item, "toggle"))}
            </div>
          )}

          {/* 申請後に郵送（上でチェックしたもの。申請一覧の「申請後の郵送・タスク」にも出る） */}
          {mailItems.length > 0 && (
            <>
              <p className="mb-1.5 flex flex-wrap items-center gap-2 border-b-2 border-status-notice-fg/30 pb-1 text-sm font-bold text-status-notice-fg">
                <span className="flex-1">申請後に郵送 {mailItems.length}件</span>
                <Link href="/applications" className="text-[11px] font-bold text-brand hover:underline">
                  申請一覧の「申請後の郵送・タスク」で見る →
                </Link>
              </p>
              <div className="mb-3 overflow-hidden rounded-xl border border-status-notice-fg/30">
                {mailItems.map((item) => renderDocRow(item, "undo"))}
              </div>
            </>
          )}

          {/* 申請後に発行はするが入管へは郵送しない（郵送待ちと分けて出す） */}
          {issueOnlyItems.length > 0 && (
            <>
              <p className="mb-1.5 flex flex-wrap items-center gap-2 border-b-2 border-border pb-1 text-sm font-bold text-muted">
                <span className="flex-1">
                  申請後に発行（入管へは郵送しない） {issueOnlyItems.length}件
                </span>
                <Link href="/applications" className="text-[11px] font-bold text-brand hover:underline">
                  申請一覧の「申請後の郵送・タスク」で見る →
                </Link>
              </p>
              <div className="mb-3 overflow-hidden rounded-xl border border-border">
                {issueOnlyItems.map((item) => renderDocRow(item, "undo-issue"))}
              </div>
            </>
          )}

          {/* 揃った（たたんでおく） */}
          <details className="group">
            <summary className="flex min-h-[40px] cursor-pointer items-center border-b-2 border-status-approved-fg/30 pb-1 text-sm font-bold text-status-approved-fg">
              <span className="flex-1">揃った {doneItems.length}件</span>
              <span className="text-xs text-brand group-open:hidden">開く ▾</span>
              <span className="hidden text-xs text-brand group-open:inline">閉じる ▴</span>
            </summary>
            {doneItems.length > 0 && (
              <div className="mt-2 overflow-hidden rounded-xl border border-border">
                {doneItems.map((item) => renderDocRow(item, "none"))}
              </div>
            )}
          </details>

        </>
      )}
      </PrepSection>

      {/* 支援計画書の日付（一本化の試験中は、提出書類一覧表の上） */}
      {submissionRows && planDatesSection}

      {/* 提出書類一覧表（特定技能1号・2号の在留資格変更・在留期間更新。一本化の試験中だけ）。入管の一覧表の番号順に有／無を選び、
          ○を付けて印刷する。「必要な書類の準備」のすぐ下に置く */}
      {submissionRows && (
        <PrepSection
          id="prep-list"
          title={`提出書類一覧表（特定技能${submissionSsw2 ? "2" : "1"}号・${submissionRenewal ? "在留期間更新" : "在留資格変更"}）`}
          tone={submissionRows.some((r) => r.mark == null) ? "alert" : "normal"}
        >
          {/* 理由書の表（0233）が無いなどで読めないとき */}
          {reasons.error && (
            <p className="mb-2 rounded-lg bg-status-notice-bg px-3 py-2 text-xs text-status-notice-fg">{reasons.error}</p>
          )}
          <PrepSubmissionList
            rows={submissionRows}
            workerId={workerId}
            field={workerRow?.field ?? ""}
            nationality={prepNationality}
            orgId={prepOrgId ?? null}
            canEdit={canEdit}
            workerName={workerRow?.name ?? ""}
            orgName={prepOrgName}
            todoNo={current?.todo_no ?? ""}
            onError={setError}
            // 過去に提出した申請情報（入管の様式の欄に書く）。前回の申請（1年以内）から入れられる
            past={current?.submission_past ?? {}}
            onPast={(key, v) => {
              if (!current) return;
              const next = { ...(current.submission_past ?? {}) };
              if (v) next[key] = v;
              else delete next[key];
              void saveExtras({ submission_past: next });
            }}
            missingAttachKeys={missingAttachKeys}
            onDownloadBundle={() => void downloadBundle()}
            bundleBusy={bundleBusy}
            onAttachedFiles={async () => {
              await loadDocs();
              notifyWorkerDocsChanged(workerId);
            }}
            renewal={meta.app_type === "更新"}
            orgPastCandidates={priorApp.orgCandidates(prepOrgId ?? null).map((c) => ({
              on: c.applicationOn,
              no: c.applicationNo,
              label: `${c.applicationOn}・${c.applicationNo}${c.content ? `（${c.content}）` : ""}${c.source === "manual" ? "・手入力" : ""}`,
            }))}
            pastCandidates={priorApp.candidates.map((c) => ({
              on: c.applicationOn,
              no: c.applicationNo,
              label: `${c.applicationOn}・${c.applicationNo}${c.content ? `（${c.content}）` : ""}${c.source === "manual" ? "・手入力" : ""}`,
            }))}
            // どの行にも「理由書を添付する」（作って添付し、内容を記録する）
            renderReason={(row) =>
              current ? (
                <ReasonLetterControl
                  workerId={workerId}
                  todoNo={current.todo_no}
                  rowKey={row.key}
                  rowLabel={`${row.no}${row.sub ?? ""} ${row.label}`}
                  person={{ name: workerRow?.name ?? "", nationality: prepNationality, birth: workerRow?.birth || null }}
                  record={reasons.records[row.key] ?? null}
                  files={reasonFilesFor(row.key)}
                  canEdit={canEdit}
                  onChanged={async () => {
                    await Promise.all([reasons.reload(), loadDocs()]);
                    notifyWorkerDocsChanged(workerId);
                  }}
                  onPreview={(f) => void previewDoc(f.id)}
                />
              ) : null
            }
            renderAction={(row) => (
              <SubmissionRowAction
                row={row}
                canEdit={canEdit}
                busy={busyKey != null}
                docs={(submissionLink(row.key)?.docs ?? []).map((id) => {
                  const item = items.find((i) => i.def.id === id);
                  return {
                    id,
                    label: item ? docLabelOf(item) : (PREP_DOC_DEFS.find((d) => d.id === id)?.label ?? id),
                    inList: !!item,
                    satisfied: !!item?.satisfied,
                    fileCount: item ? docFilesFor(item.def).length : 0,
                    files: item ? docFilesFor(item.def) : [],
                  };
                })}
                onAttachDoc={(id) => {
                  const item = items.find((i) => i.def.id === id);
                  if (item) startAttach(item.def);
                }}
                attachFiles={canAttachToSubmissionRow(row.key) ? docFilesFor(submissionAttachDef(row)) : null}
                onAttach={() => startAttach(submissionAttachDef(row))}
                onDrop={(files) => void dropAttach(submissionAttachDef(row), files)}
                onPreview={(f) => void previewDoc(f.id)}
                onRemove={(f) => void removeDoc(f.doc_key, `${submissionAttachDef(row).label}（${f.file_name}）`)}
                orgId={prepOrgId ?? null}
                onOrgFilesChanged={() => setOrgInfoKey((k) => k + 1)}
              />
            )}
            onMark={(key, mark) => {
              const next = { ...current.submission_marks };
              if (mark) next[key] = mark;
              else delete next[key];
              void saveExtras({ submission_marks: next });
            }}
          />
        </PrepSection>
      )}

      {/* 4. 申請書類に貼る情報のコピー（80項目・今と同じ） */}
      <PrepSection id="prep-copy">
        {/* 申請書に貼る情報（外国人・所属機関・賃金・職歴・日付から自動で抽出してコピー） */}
        <ApplicationCopyPanel
          workerId={workerId}
          orgId={prepOrgId}
          todoNo={current.todo_no}
          desiredStatus={desiredResidenceStatus(meta.app_content, meta.app_type, workerRow?.residence_status ?? "")}
          agentName={(currentTodo ?? fallbackTodo)?.self_apply ? "" : ((currentTodo ?? fallbackTodo)?.agent_name ?? "")}
          selfApply={(currentTodo ?? fallbackTodo)?.self_apply ?? false}
          assen={(currentTodo ?? fallbackTodo)?.assen ?? ""}
          appType={meta.app_type}
          canEdit={canEdit}
          refreshKey={prepInfoKey}
          onSaved={() => setPrepInfoKey((k) => k + 1)}
        />
      </PrepSection>

      {/* 5. 署名・賃金（1-6号別紙）。雇用契約書・雇用条件書の欄は外した（外国人詳細で保管している）。
          一本化の試験中は出さない（署名はステータス欄、賃金は「所属機関への採用条件の確認」で扱う） */}
      {!unified && (
      <PrepSection id="prep-sign" title="署名・賃金">
        <div className="flex flex-col gap-3">
        {/* 本人から署名をもらったかどうかのステータス */}
        <PrepSignStatusField
          value={current.sign_status}
          canEdit={canEdit}
          onChange={(v) => void saveExtras({ sign_status: v })}
        />
        {/* 賃金（1-6号別紙）: モーダル表示ではこの中で直接入力し、
            「申請の時点でこの内容」という記録を申請準備に残す。
            外国人詳細では賃金の記録カードが別にあるため、要約とリンクのみ */}
        {/* 賃金（時給・月給）は、上の「所属機関への採用条件の確認」④（所属機関からの返答）の下で入れる。
            ここには案内だけを出す */}
        <p className="rounded-lg bg-background px-3 py-2 text-[11px] text-muted">
          賃金（時給・月給）は、上の「所属機関への採用条件の確認」の ④ 所属機関からの返答 の下で入れます。
          <a href="#hire-check" className="ml-1 font-bold text-brand underline">賃金の欄へ</a>
        </p>
        </div>
      </PrepSection>
      )}

      {/* 6. あっせん（必須） */}
      <PrepSection
        id="prep-assen"
        title="あっせんについて"
        tone={assenOk ? "normal" : "alert"}
        right={
          assenOk ? undefined : (
            <span className="rounded-md bg-seal px-2 py-0.5 text-[11px] font-bold text-seal-foreground">必須</span>
          )
        }
      >
        {/* あっせん有りのときの職業紹介事業者の情報・採用の流れ（有無は上の基本情報で選ぶ） */}
        <PrepAssenSection
          part="detail"
          workerId={workerId}
          todo={currentTodo ?? fallbackTodo}
          mismatch={!currentTodo && fallbackTodo != null}
          todoNo={current.todo_no}
          todoTitle={meta.app_content ? prepSituationLabel(meta.app_content) : "申請準備"}
          prepOrgId={prepOrgId}
          prepOrgName={prepOrgName}
          isRenewal={meta.app_type === "更新"}
          canEdit={canEdit}
          onError={setError}
          onChanged={loadWorkerTodos}
        />
      </PrepSection>

      {/* 7. 支援計画書の日付（一本化の試験中は、提出書類一覧表の上に出す） */}
      {!submissionRows && planDatesSection}

      {/* 8. １－１７号の特定技能外国人支援計画書に記載する項目（在留期間の更新申請では出さない） */}
      {meta.app_type !== "更新" && (
      <PrepSection id="prep-plan" title="１－１７号の特定技能外国人支援計画書に記載する項目">
        <Prep117Section
          orgId={prepOrgId}
          workerIds={[workerId, ...(current.joint_worker_id ? [current.joint_worker_id] : [])]}
          todoNo={current.todo_no}
          refreshKey={prepInfoKey}
          canEdit={canEdit}
          rosterPrintedOn={current.print_marks?.roster ?? null}
          onRosterPrinted={() => void saveExtras({ print_marks: { ...current.print_marks, roster: todayStr() } })}
        />
      </PrepSection>
      )}

      {/* 9. 農業分野だけ（所属機関の業種か外国人の分野が農業）: 農業特定技能協議会の加入通知書 */}
      {(prepOrgAgri || isAgricultureIndustry(workerRow?.field)) && prepOrgId && (
        <PrepSection id="prep-farm" title="農業特定技能協議会の加入通知書">
          <PrepAgriNoticeSection orgId={prepOrgId} canEdit={canEdit} onChanged={() => setOrgInfoKey((k) => k + 1)} />
        </PrepSection>
      )}

      {/* 10. 入管へ出す完成した書類・申請後の郵送 */}
      <PrepSection id="prep-submit" title="入管へ出す完成した書類">
        <div className="flex flex-col gap-3">
        {/* 支援責任者・支援担当者の名簿は必ず印刷する。未印刷ならここでも知らせる */}
        {!current.print_marks?.roster && (
          <a
            href="#prep-plan"
            className="rounded-lg border border-seal/40 bg-seal/5 px-3 py-2 text-xs font-bold text-seal"
          >
            ⚠ 支援責任者・支援担当者の名簿をまだ印刷していません。「１－１７号」の 4. の「名簿をA4で印刷」を押して、必ず印刷してください →
          </a>
        )}
        {/* 申請する書類（最後に添付する、入管へ提出する完成した書類一式） */}
        <FileDropArea
          onFiles={(list) => void dropApplyDocs(list)}
          disabled={!canEdit || busyKey != null}
          className="rounded-xl border border-dashed border-border bg-background p-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-bold">📎 申請する書類（入管へ提出する完成した書類）</p>
              <p className="mt-0.5 text-[11px] text-muted">
                必要な書類がそろったら、実際に申請する書類（申請書・理由書など）をここに添付します。
                Google ドライブの「リンクをコピー」を貼って登録するか、ファイルをドラッグ＆ドロップ・添付できます（画像・PDF／何枚でも）。
              </p>
            </div>
            {canEdit &&
              (applyDocBusy ? (
                <Loader2 size={15} className="animate-spin text-muted" />
              ) : (
                <IconButton label="申請する書類を添付" onClick={startAttachApplyDoc}>
                  <Upload size={13} />
                  添付
                </IconButton>
              ))}
          </div>
          {/* Google ドライブのリンクの登録欄（ストレージ容量を使わない） */}
          {canEdit && (
            <div className="mt-2 flex items-center gap-1.5">
              <input
                value={applyDocLink}
                onChange={(e) => setApplyDocLink(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void registerApplyDocLink();
                  }
                }}
                disabled={applyDocBusy}
                placeholder="Google ドライブのリンクを貼る（https://drive.google.com/…）"
                aria-label="申請する書類の Google ドライブのリンク"
                className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 text-[11px] focus:border-brand focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void registerApplyDocLink()}
                disabled={applyDocBusy || !applyDocLink.trim()}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-brand px-2.5 py-2 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
              >
                <Link2 size={12} />
                リンクを登録
              </button>
            </div>
          )}
          {applyDocFiles.length === 0 ? (
            <p className="mt-2 text-[11px] text-muted">まだ添付はありません。</p>
          ) : (
            <div className="mt-2 space-y-1">
              {applyDocFiles.map((f, i) => (
                <div key={f.id} className="flex items-center gap-1.5">
                  <AttachedFileButton
                    fileName={f.external_url ? `${f.file_name || "リンク"}（リンク）` : f.file_name}
                    prefix={`${i + 1}枚目:`}
                    onOpen={() => void previewDoc(f.id)}
                    className="flex-1"
                  />
                  {/* リンク登録には保存するファイルが無いのでダウンロードは出さない */}
                  {!f.external_url && (
                    <IconButton label="ダウンロード" onClick={() => void downloadDoc(f.id)}>
                      <Download size={12} />
                    </IconButton>
                  )}
                  {canEdit && (
                    <IconButton
                      label="削除"
                      tone="danger"
                      onClick={() => void removeDoc(f.doc_key, `申請する書類（${f.file_name}）`)}
                    >
                      <Trash2 size={12} />
                    </IconButton>
                  )}
                </div>
              ))}
            </div>
          )}
        </FileDropArea>

        {/* 添付した完成書類の記載チェック（申請準備の「申請書に貼る情報」と突き合わせる） */}
        <PrepPdfCheck
          workerId={workerId}
          orgId={prepOrgId}
          todoNo={current.todo_no}
          desiredStatus={desiredResidenceStatus(meta.app_content, meta.app_type, workerRow?.residence_status ?? "")}
          docs={applyDocFiles}
          refreshKey={prepInfoKey}
        />
        </div>
      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={renameList}
            className="flex items-center gap-1 text-xs font-bold text-brand"
          >
            TODO番号を変更（{current.todo_no || "番号未設定"}）
          </button>
          <button
            type="button"
            onClick={removeList}
            className="flex items-center gap-1 text-xs font-bold text-seal"
          >
            <Trash2 size={13} />
            この準備リスト（{(current.todo_no || "番号未設定")}）を削除
          </button>
        </div>
      )}
      </PrepSection>
        </>
      )}
      </div>
      </div>

      {/* あっせん有りなのに求職の記録が無い・採用が未登録で「入管へ申請！！」にしようとしたとき */}
      {jobRecordAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="alertdialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-xl">
            <p className="mb-2 text-base font-black text-seal">
              {jobRecordAlert === "none" ? "求職記録がありません" : "求職記録の「採用」が登録されていません"}
            </p>
            <p className="mb-1 text-sm leading-relaxed">
              あっせんが「有り」ですが、
              {prepOrgName ? `${prepOrgName}への` : ""}
              {jobRecordAlert === "none" ? "求職の記録（応募）がありません。" : "応募の結果が「採用」になっていません。"}
            </p>
            <p className="mb-4 text-sm font-bold leading-relaxed">
              ちゃんと求職記録してから、入管へ提出（入管へ申請！！）に切り替えてください。
            </p>
            <p className="mb-4 text-[11px] text-muted">ステータスは変えていません。</p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setJobRecordAlert(null)}
                className="min-h-[44px] rounded-lg border border-border bg-surface px-4 text-sm font-bold"
              >
                戻る
              </button>
              <Link
                href="/jobs"
                target="_blank"
                onClick={() => setJobRecordAlert(null)}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-brand px-4 text-sm font-bold text-brand-foreground"
              >
                求職一覧で登録する →
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ステータスを「入管へ申請！！」にしたときの確認（足りない書類を申請後に郵送するリストへ） */}
      <PrepApplyConfirmDialog
        open={applyConfirm != null}
        missing={applyConfirm?.missing ?? []}
        mailList={applyConfirm?.mailList ?? []}
        assenMissing={applyConfirm?.assenMissing ?? false}
        onCancel={() => closeApplyConfirm(false)}
        onConfirm={async (ids) => {
          for (const id of ids) patchDocStatus(id, { mail_after_apply: true }, true);
          closeApplyConfirm(true);
        }}
      />

      {/* 書類（画像・PDF）用の隠しファイル入力 */}
      <input
        ref={docInputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleDocFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {/* 顔写真用の隠しファイル入力（画像のみ） */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handlePhotoFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

// 申請TODOの名称を2つ並べて、それぞれコピーできるようにする。
// メッセンジャー用は「TODO番号 申請種別：準備中」、ファイル名用は
// 「TODO番号_申請種別_名前_所属機関名」。まだ組み立てられないものは出さない。
function PrepTodoNames({ messenger, fileName }: { messenger: string; fileName: string }) {
  const names = [
    { label: "メッセンジャー用", value: messenger },
    { label: "ファイル名用", value: fileName },
  ].filter((n) => !!n.value);
  if (!names.length) return null;
  return (
    <div className="mb-2 space-y-1.5">
      {names.map((n) => (
        <div key={n.label} className="rounded-lg bg-surface/60 px-2.5 py-1.5">
          <p className="text-[10px] font-bold text-muted">{n.label}</p>
          <div className="flex items-start gap-1.5">
            <p className="min-w-0 flex-1 break-all text-xs font-bold">{n.value}</p>
            <CopyButton
              value={n.value}
              label={`${n.label}の名称をコピー`}
              size={13}
              className="mt-0.5"
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function DocRow({
  item,
  meta,
  workerId,
  files,
  sharedFiles = [],
  onPreviewShared,
  isPhoto,
  canEdit,
  busy,
  ds,
  gensenKazei = null,
  custodyNo,
  mailingRecords = [],
  todoNo = "",
  healthOn = null,
  plannedAppOn = null,
  onSaveHealthOn,
  onSavePlannedAppOn,
  onPatchStatus,
  onAttach,
  onDropFiles,
  onAddPage,
  onRemoveFile,
  onPreviewFile,
  onPreviewPhoto,
  onDownloadFile,
  priorNote = "",
  docYear = null,
  otherYears = [],
  onUseYear,
  requestee = null,
  mailMode = "none",
  periodNote = "",
  nationality = "",
  extraSection = null,
}: {
  extraSection?: ReactNode; // この行だけの欄（推薦状の発行に出す書類など）
  item: PrepDocStatus;
  periodNote?: string; // 在留期間の注意事項（在留カードの行だけ。備考の上に薄い赤で出す）
  nationality?: string; // 本人の国籍（立替払いのとき、国籍別の口座案内の画像を出す）
  // 誰に・いつ（依頼先と依頼日からの日数）。読み取れないときは null
  requestee?: { who: string; kind: PrepRequesteeKind; days: number | null } | null;
  // 申請後に郵送: toggle=チェックで郵送リストへ / undo=郵送リストから取り消すだけ / none=出さない
  mailMode?: "toggle" | "undo" | "undo-issue" | "none";
  priorNote?: string; // 前回の申請（1年以内）で提出済みなら、その申請日・申請番号の案内
  docYear?: number | null; // 年度付きの書類で実際に使う年度（別の年度で対応しているときはその年度）
  otherYears?: { year: number; files: OnboardingDocumentRow[] }[]; // 対象年度以外で添付されている年度とそのファイル
  onUseYear?: (year: number | null) => void; // 対応する年度を切り替える（null で対象年度に戻す）
  meta: PrepChecklistMeta;
  workerId: string;
  mailingRecords?: JudgmentRecord[]; // 郵送請求ツールの記録（この外国人分）
  todoNo?: string; // 表示中のTODO番号（記録のTODO番号と突き合わせる）
  files: OnboardingDocumentRow[];
  // 他のセクションで管理している添付（在留カード・パスポート）。この行では表示のみ
  sharedFiles?: { id: string; name: string; url: string | null }[];
  onPreviewShared?: (f: { id: string; name: string; url: string | null }) => void;
  isPhoto: boolean;
  canEdit: boolean;
  busy: boolean;
  ds: PrepDocStatusInput;
  gensenKazei?: GensenKazeiCheck | null; // 源泉徴収票・課税証明書の行だけ: 金額の照合結果
  custodyNo: number | null;
  healthOn?: string | null; // 健康診断の受診日（健康診断書の行で使う）
  plannedAppOn?: string | null; // 申請予定日（健康診断書の有効チェックに使う）
  onSaveHealthOn?: (v: string | null) => void;
  onSavePlannedAppOn?: (v: string | null) => void;
  onPatchStatus: (patch: Partial<PrepDocStatusInput>, save?: boolean) => void;
  onAttach: () => void;
  onDropFiles: (files: FileList) => void;
  onAddPage: () => void;
  onRemoveFile: (f: OnboardingDocumentRow) => void;
  onPreviewFile: (f: OnboardingDocumentRow) => void;
  onPreviewPhoto: () => void;
  onDownloadFile: (f: OnboardingDocumentRow) => void;
}) {
  const { def, satisfied, fileSatisfied } = item;
  // 別の年度で対応しているときは、その年度で見出しを出す
  const effectiveYear = def.source.kind === "docYear" ? docYear : meta.target_reiwa;
  const label = prepDocLabel(def, effectiveYear, reiwaYear(todayStr()));
  const hasFile = files.length > 0;
  const overriding = def.source.kind === "docYear" && docYear != null && docYear !== meta.target_reiwa;

  // 書類ごとの準備状況（ステータス）。選択肢と、選択に応じた付随入力を表示する。
  // 申請種別の指定がある選択肢（例: 認定のみの「画像を送ってもらった」）はその種別のときだけ出す。
  // 申請の内容（特定技能2号など）で出し分ける選択肢もある。
  // すでに選んである値は、条件から外れても選択肢に残す（保存済みの内容が消えないように）
  // 古い言い方で保存されている準備状況は今の言い方にそろえて扱う（「転用番号で対応する」など）
  const currentStatus = normalizePrepStatus(ds.status);
  const statusOptions = PREP_DOC_STATUS_OPTIONS[def.id]
    ?.filter((o) => {
      if (o.value === currentStatus) return true;
      if (o.appTypes && !(meta.app_type !== "" && o.appTypes.includes(meta.app_type))) return false;
      if (o.appContents && !o.appContents.includes(meta.app_content)) return false;
      if (o.hideAppContents?.includes(meta.app_content)) return false;
      return true;
    })
    // 「対象外」（この人には要らない書類）はどの書類でも最後に選べる。完了扱い
    .concat(PREP_STATUS_NOT_APPLICABLE_OPTION);
  const selectedOption = prepStatusOption(def.id, ds.status);
  const extras: PrepStatusExtra[] = [
    ...(selectedOption?.extras ?? []),
    ...(PREP_DOC_ALWAYS_EXTRAS[def.id] ?? []),
  ];

  return (
    <FileDropArea
      id={`prep-doc-${item.def.id}`}
      onFiles={onDropFiles}
      disabled={!canEdit || busy}
      dropLabel={label}
      className="border-b border-border bg-background px-3 py-2.5 text-sm last:border-b-0"
    >
      <div className="flex items-center gap-2.5">
        <span
          className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${satisfied ? "bg-status-approved-fg" : "bg-seal"}`}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold">{label}</span>
            {def.viaMail && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-status-applied-bg px-1.5 py-0.5 text-[10px] font-bold text-status-applied-fg">
                <Mail size={10} />
                郵送請求
              </span>
            )}
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                satisfied
                  ? "bg-status-approved-bg text-status-approved-fg"
                  : "bg-seal/10 text-seal"
              }`}
            >
              {/* 準備状況が完了なら完了。アプリにファイルが無いものはその旨も出す
                  （発行できない等、そもそもファイルが出ない選択肢は「完了」のまま） */}
              {satisfied
                ? fileSatisfied || selectedOption?.noFile
                  ? "完了"
                  : "完了（添付なし）"
                : "不足"}
            </span>
            {!satisfied && fileSatisfied && (
              <span className="rounded-full bg-background px-1.5 py-0.5 text-[10px] font-bold text-muted ring-1 ring-border">
                添付済み・準備状況が未完了
              </span>
            )}
          </span>
          {/* 誰に・いつ（発行依頼中なら依頼先、本人に依頼中なら本人、郵送請求中なら郵送請求） */}
          {requestee && (
            <span className="mt-1 flex items-center gap-1.5">
              <RequesteeAvatar who={requestee.who} kind={requestee.kind} />
              <span className="flex flex-col leading-tight">
                <span className="text-xs font-bold">
                  {requestee.kind === "mail" ? requestee.who : `${requestee.who}に依頼`}
                </span>
                <span
                  className={`text-[11px] ${
                    requestee.days != null && requestee.days >= REQUEST_OVERDUE_DAYS ? "font-bold text-seal" : "text-muted"
                  }`}
                >
                  {requestee.days != null ? `依頼から${requestee.days}日` : "依頼日 未入力"}
                </span>
              </span>
            </span>
          )}
          {def.note && <span className="mt-0.5 block text-[11px] text-muted">※ {def.note}</span>}
          {priorNote && (
            <span className="mt-0.5 block text-[11px] font-bold text-status-applied-fg">{priorNote}</span>
          )}
          {/* 別の年度で対応中の表示と、対象年度に戻すボタン */}
          {overriding && (
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="rounded-full bg-status-notice-bg px-2 py-0.5 font-bold text-status-notice-fg">
                令和{docYear}{def.yearKind}で対応中（対象年度は令和{meta.target_reiwa ?? "?"}{def.yearKind}）
              </span>
              {canEdit && onUseYear && (
                <button type="button" onClick={() => onUseYear(null)} className="font-bold text-brand underline">
                  対象年度に戻す
                </button>
              )}
            </span>
          )}
          {/* 対象年度以外の年度の添付があれば出して、その年度で対応するかを選べる */}
          {otherYears.length > 0 && (
            <span className="mt-1 block space-y-1 rounded-lg border border-dashed border-border bg-surface px-2 py-1.5 text-[11px]">
              <span className="block font-bold text-muted">別の年度の{def.label}が添付されています</span>
              {otherYears.map((o) => (
                <span key={o.year} className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold">令和{o.year}{def.yearKind}</span>
                  {o.files.map((f) => (
                    <AttachedFileButton key={f.id} fileName={f.file_name} onOpen={() => onPreviewFile(f)} />
                  ))}
                  {canEdit && onUseYear && (
                    <button
                      type="button"
                      onClick={() => onUseYear(o.year === meta.target_reiwa ? null : o.year)}
                      className="rounded-lg border border-brand px-2 py-0.5 font-bold text-brand"
                    >
                      この年度で対応する
                    </button>
                  )}
                </span>
              ))}
            </span>
          )}
          {def.managedIn && (
            <span className="mt-0.5 block text-[11px] text-muted">「{def.managedIn}」と共有</span>
          )}
        </span>

        {/* 申請後に郵送（まだ揃っていない書類はチェックで郵送リストへ。郵送リストの書類は取り消しだけ） */}
        {canEdit && mailMode === "toggle" && !PREP_MAIL_AFTER_HIDDEN.has(def.id) && (
          <div className="flex shrink-0 flex-col items-center gap-1">
            <label className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-status-notice-fg">
              <input
                type="checkbox"
                checked={ds.mail_after_apply}
                // 郵送と「発行のみ」はどちらか一方（郵送を選んだら発行のみは外す）
                onChange={(e) =>
                  onPatchStatus(
                    e.target.checked
                      ? { mail_after_apply: true, issue_no_mail: false }
                      : { mail_after_apply: false },
                  )
                }
                aria-label={`${label}を申請後に郵送する`}
                className="h-5 w-5"
              />
              申請後に郵送
            </label>
            <label className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-muted">
              <input
                type="checkbox"
                checked={ds.issue_no_mail}
                onChange={(e) =>
                  onPatchStatus(
                    e.target.checked
                      ? { issue_no_mail: true, mail_after_apply: false }
                      : { issue_no_mail: false },
                  )
                }
                aria-label={`${label}を申請後に発行するが入管へは郵送しない`}
                className="h-5 w-5"
              />
              発行のみ
            </label>
          </div>
        )}
        {canEdit && mailMode === "undo" && (
          <button
            type="button"
            onClick={() => onPatchStatus({ mail_after_apply: false })}
            className="shrink-0 text-[11px] font-bold text-brand underline"
          >
            郵送をやめる
          </button>
        )}
        {canEdit && mailMode === "undo-issue" && (
          <button
            type="button"
            onClick={() => onPatchStatus({ issue_no_mail: false })}
            className="shrink-0 text-[11px] font-bold text-brand underline"
          >
            発行のみをやめる
          </button>
        )}
        {/* 添付・操作 */}
        <div className="flex shrink-0 items-center gap-1">
          {busy ? (
            <Loader2 size={15} className="animate-spin text-muted" />
          ) : (
            <>
              {isPhoto && fileSatisfied && (
                <IconButton label="表示" onClick={onPreviewPhoto}>
                  <Eye size={13} />
                </IconButton>
              )}
              {canEdit && (
                <IconButton label={hasFile || (isPhoto && fileSatisfied) ? "差し替え" : "添付"} onClick={onAttach}>
                  <Upload size={13} />
                  {hasFile || (isPhoto && fileSatisfied) ? "差し替え" : "添付"}
                </IconButton>
              )}
              {canEdit && !isPhoto && hasFile && (
                <IconButton label="画像を追加" onClick={onAddPage}>
                  <Upload size={13} />
                  追加
                </IconButton>
              )}
            </>
          )}
        </div>
      </div>

      {/* 添付ファイル一覧（複数添付に対応。1件ずつ表示・DL・削除できる） */}
      {files.length > 0 && (
        <div className="ml-[18px] mt-1.5 space-y-1">
          {files.map((f, i) => (
            <div key={f.id} className="flex items-center gap-1.5">
              <AttachedFileButton
                fileName={f.file_name}
                prefix={files.length > 1 ? `${i + 1}枚目:` : undefined}
                onOpen={() => onPreviewFile(f)}
                className="flex-1"
              />
              <IconButton label="ダウンロード" onClick={() => onDownloadFile(f)}>
                <Download size={12} />
              </IconButton>
              {canEdit && (
                <IconButton label="削除" tone="danger" onClick={() => onRemoveFile(f)}>
                  <Trash2 size={12} />
                </IconButton>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 他のセクションで管理している添付（在留カード・パスポート）。表示のみ・削除は元の画面で行う */}
      {sharedFiles.length > 0 && (
        <div className="ml-[18px] mt-1.5 space-y-1">
          {sharedFiles.map((f, i) => (
            <div key={f.id} className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                {sharedFiles.length > 1 && <span className="mr-1 font-bold">{i + 1}枚目:</span>}
                {f.name}
              </span>
              <IconButton label="表示" onClick={() => onPreviewShared?.(f)}>
                <Eye size={12} />
              </IconButton>
            </div>
          ))}
          <p className="text-[10px] text-muted">
            削除・並べ替えは「{def.managedIn}」で行えます。
          </p>
        </div>
      )}

      {/* 証明書類の請求への導線（課税・納税証明書。その人の記録の詳細を開く。無ければ請求の登録へ）。届いた証明書もここに出す */}
      {def.viaMail && (
        <PrepMailingLink kind="tax" docId={def.id} records={mailingRecords} workerId={workerId} todoNo={todoNo} />
      )}

      {/* 健康診断書: 様式・受診項目・就労可の後日結果は別ページで管理 */}
      {def.source.kind === "health" && (
        <div className="ml-[18px] mt-1.5 space-y-1.5">
          <Link
            href={`/workers/${workerId}/health-check`}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-brand hover:underline"
          >
            <ExternalLink size={11} />
            受診項目・就労可の詳細を確認/入力
          </Link>
          {/* 受診日から1年後まで使用できる。申請予定日に対して使えるかをその場でチェックする */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-muted">
            <label className="flex items-center gap-1.5">
              受診日
              <input
                type="date"
                value={healthOn ?? ""}
                disabled={!canEdit}
                onChange={(e) => onSaveHealthOn?.(e.target.value || null)}
                className="min-h-[32px] rounded-lg border border-border bg-surface px-1.5 text-xs focus:border-brand focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-1.5">
              申請予定日
              <input
                type="date"
                value={plannedAppOn ?? ""}
                disabled={!canEdit}
                onChange={(e) => onSavePlannedAppOn?.(e.target.value || null)}
                className="min-h-[32px] rounded-lg border border-border bg-surface px-1.5 text-xs focus:border-brand focus:outline-none"
              />
            </label>
          </div>
          {(() => {
            const until = healthCheckValidUntil(healthOn);
            if (!until) {
              return (
                <p className="text-[11px] leading-relaxed text-muted">
                  受診日を入力すると、申請予定日に対して使用できるか（受診日から1年後まで有効）を自動でチェックします。
                </p>
              );
            }
            const refDate = plannedAppOn || todayStr();
            const refLabel = plannedAppOn ? `申請予定日（${plannedAppOn}）` : `今日（${refDate}）`;
            const ok = refDate <= until;
            return (
              <p
                className={`rounded-lg px-2 py-1.5 text-[11px] font-bold leading-relaxed ${
                  ok
                    ? "bg-status-approved-bg text-status-approved-fg"
                    : "bg-seal/10 text-seal"
                }`}
              >
                {ok
                  ? `✓ ${refLabel}に使用できます（有効期限: ${until} まで）`
                  : `⚠ ${refLabel}には使用できません（有効期限: ${until}）。再受診が必要です。`}
              </p>
            );
          })()}
        </div>
      )}

      {extraSection}

      {/* 年金記録: 記号の意味と未納アラートは別ページで確認。その確認結果はここにも出す */}
      {def.id === "nenkin" && (
        <>
          <Link
            href={`/workers/${workerId}/pension`}
            className="ml-[18px] mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand hover:underline"
          >
            <ExternalLink size={11} />
            記号の確認・支払/免除の判定
          </Link>
          <PrepPensionSummary workerId={workerId} />
          <NenkinOfficeDocs workerId={workerId} canEdit={canEdit} />
        </>
      )}

      {/* 準備状況（ステータス）: 書類ごとの選択肢と付随入力 */}
      {statusOptions && (
        <div className="ml-[18px] mt-2 space-y-1.5 rounded-lg bg-surface/60 p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-muted">準備状況</span>
            <select
              value={currentStatus}
              disabled={!canEdit}
              onChange={(e) => onPatchStatus({ status: e.target.value })}
              className="min-h-[32px] max-w-full rounded-lg border border-border bg-background px-1.5 text-xs focus:border-brand focus:outline-none disabled:opacity-60"
            >
              <option value="">未選択</option>
              <optgroup label="準備中">
                {statusOptions
                  .filter((o) => !o.done)
                  .map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="完了">
                {statusOptions
                  .filter((o) => o.done)
                  .map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.value}
                    </option>
                  ))}
              </optgroup>
            </select>
            {selectedOption && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  selectedOption.done
                    ? "bg-status-approved-bg text-status-approved-fg"
                    : "bg-status-applied-bg text-status-applied-fg"
                }`}
              >
                {selectedOption.done ? "完了" : "準備中"}
              </span>
            )}
          </div>
          {extras.map((extra, i) => (
            <StatusExtraField
              key={`${ds.status}-${i}`}
              extra={extra}
              ds={ds}
              custodyNo={custodyNo}
              mailingRecords={mailingRecords}
              todoNo={todoNo}
              docId={def.id}
              docLabel={def.label}
              workerId={workerId}
              nationality={nationality}
              canEdit={canEdit}
              onPatch={onPatchStatus}
            />
          ))}
          {/* 源泉徴収票の合計と課税証明書の給与収入の照合（両方の行に同じ結果を出す） */}
          {gensenKazei && (
            <p
              className={`flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold ${
                gensenKazei.ok === true
                  ? "bg-status-approved-bg text-status-approved-fg"
                  : gensenKazei.ok === false
                    ? "bg-seal/10 text-seal"
                    : "bg-surface text-muted"
              }`}
            >
              {gensenKazei.ok === true ? (
                <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
              ) : gensenKazei.ok === false ? (
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
              ) : null}
              <span>源泉徴収票と課税証明書の照合: {gensenKazei.text}</span>
            </p>
          )}
          {/* 添付する資料項目の選択（年金記録: 年金記録／免除申請書） */}
          {PREP_DOC_ATTACH_ITEMS[def.id] && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] text-muted">添付する資料項目:</span>
              {PREP_DOC_ATTACH_ITEMS[def.id].map((item) => {
                const selected = parseAttachItems(ds.attach_items);
                const checked = selected.includes(item);
                return (
                  <label key={item} className="flex items-center gap-1.5 text-[11px] font-bold">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canEdit}
                      onChange={(e) =>
                        onPatchStatus({
                          attach_items: serializeAttachItems(
                            e.target.checked
                              ? [...selected, item]
                              : selected.filter((x) => x !== item),
                          ),
                        })
                      }
                      className="h-3.5 w-3.5"
                    />
                    {item}
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* 在留期間の注意事項（外国人詳細と同じ内容。申請詳細の許可情報で入れた最新の文） */}
      {periodNote.trim() && (
        <div className="ml-[18px] mt-1.5 rounded-lg bg-seal/10 px-2.5 py-1.5">
          <p className="text-[10px] font-bold text-seal">在留期間の注意事項</p>
          <p className="whitespace-pre-wrap text-xs font-bold text-seal">{periodNote}</p>
        </div>
      )}
      {/* 備考: 書類ごとの自由なメモ（催促した日・本人からの返事・注意点など）。
          TODO ＞ 依頼中 の一覧の「詳細」と同じメモで、どちらで書いても両方に出る */}
      <DocMemoField memo={ds.memo} canEdit={canEdit} onPatch={onPatchStatus} />
    </FileDropArea>
  );
}

// 書類ごとの備考欄。入力中は保存せず、欄から離れたときに保存する（他の入力欄と同じ）。
// 何も書いていなくて編集もできないときは出さない
function DocMemoField({
  memo,
  canEdit,
  onPatch,
}: {
  memo: string;
  canEdit: boolean;
  onPatch: (patch: Partial<PrepDocStatusInput>, save?: boolean) => void;
}) {
  if (!canEdit && !memo) return null;
  return (
    <label className="ml-[18px] mt-1.5 block">
      <span className="mb-0.5 flex items-center gap-1 text-[11px] font-bold text-muted">
        <StickyNote size={11} />
        備考
      </span>
      <textarea
        value={memo}
        readOnly={!canEdit}
        rows={memo.includes("\n") || memo.length > 60 ? 3 : 1}
        placeholder="メモ（催促した日・本人からの返事・注意点など）"
        onChange={(e) => onPatch({ memo: e.target.value }, false)}
        onBlur={() => onPatch({}, true)}
        className="w-full resize-y rounded-lg border border-border bg-background px-2 py-1.5 text-xs leading-relaxed focus:border-brand focus:outline-none disabled:opacity-60"
      />
    </label>
  );
}

// 準備状況に付随する入力・表示（依頼先・金額・受診日・預かり番号・郵送請求・レターパック追跡）
function StatusExtraField({
  extra,
  ds,
  custodyNo,
  mailingRecords = [],
  todoNo = "",
  docId = "",
  docLabel = "",
  workerId = "",
  nationality = "",
  canEdit,
  onPatch,
}: {
  extra: PrepStatusExtra;
  ds: PrepDocStatusInput;
  custodyNo: number | null;
  mailingRecords?: JudgmentRecord[];
  todoNo?: string;
  docId?: string; // 書類ID（源泉徴収票の行では納税証明書その3の記録を優先して出す）
  docLabel?: string; // 書類名（督促の内容に入れて、この書類の督促を見分ける）
  workerId?: string;
  nationality?: string; // 本人の国籍（口座案内の画像を国籍別に出す）
  canEdit: boolean;
  onPatch: (patch: Partial<PrepDocStatusInput>, save?: boolean) => void;
}) {
  const inputCls =
    "min-h-[32px] w-full rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";
  switch (extra.kind) {
    case "text":
      return (
        <label className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <input
            value={ds.note}
            readOnly={!canEdit}
            onChange={(e) => onPatch({ note: e.target.value }, false)}
            onBlur={() => onPatch({}, true)}
            className={inputCls}
          />
        </label>
      );
    case "tantou":
    case "issuer": {
      // 担当者（社内の名簿）と発行依頼先（社外も含む名簿）で、出す名簿だけが違う
      const names: readonly string[] =
        extra.kind === "issuer" ? PREP_ISSUE_REQUEST_OPTIONS : PREP_TANTOU_OPTIONS;
      return (
        <label className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <select
            value={ds.note}
            disabled={!canEdit}
            onChange={(e) => onPatch({ note: e.target.value })}
            className={inputCls}
          >
            <option value="">選択してください</option>
            {/* 名簿から外れた保存済みの値（旧・自由入力など）も選択肢として残す */}
            {ds.note && !names.includes(ds.note) && <option value={ds.note}>{ds.note}</option>}
            {names.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
      );
    }
    case "textarea":
      return (
        <label className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <textarea
            value={ds.note}
            readOnly={!canEdit}
            rows={2}
            onChange={(e) => onPatch({ note: e.target.value }, false)}
            onBlur={() => onPatch({}, true)}
            className={`${inputCls} min-h-[48px] py-1.5 leading-relaxed`}
          />
        </label>
      );
    case "amount":
      return (
        <label className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <input
            value={formatAmountInput(ds.amount)}
            readOnly={!canEdit}
            inputMode="numeric"
            placeholder="例: 12,000円"
            onChange={(e) => onPatch({ amount: formatAmountInput(e.target.value) }, false)}
            onBlur={() => onPatch({}, true)}
            className={inputCls}
          />
        </label>
      );
    case "amounts": {
      // 何件でも入れられる金額（源泉徴収票が複数枚のとき）。空の欄を1つは出しておく
      // 「もう1枚追加」で足した空の欄も出す（保存するときに空の欄は落とす）
      const rows = prepAmountRows(ds.amount);
      const total = sumPrepAmounts(ds.amount);
      const update = (next: string[], save: boolean) =>
        onPatch({ amount: serializePrepAmounts(next) }, save);
      return (
        <div className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <div className="space-y-1">
            {rows.map((v, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="w-10 shrink-0 text-[11px] text-muted">{i + 1}枚目</span>
                <input
                  value={formatAmountInput(v)}
                  readOnly={!canEdit}
                  inputMode="numeric"
                  placeholder="例: 871,608円"
                  onChange={(e) => {
                    const next = [...rows];
                    next[i] = e.target.value.replace(/[^0-9０-９]/g, "");
                    // 入力中は空欄も残す（保存は「+」区切りで空欄を落とす）
                    onPatch({ amount: next.join("+") }, false);
                  }}
                  onBlur={() => update(rows, true)}
                  className={inputCls}
                />
                {canEdit && rows.length > 1 && (
                  <button
                    type="button"
                    aria-label={`${i + 1}枚目を削除`}
                    onClick={() => update(rows.filter((_, j) => j !== i), true)}
                    className="shrink-0 text-muted hover:text-seal"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => onPatch({ amount: [...rows, ""].join("+") }, false)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-brand"
                >
                  <Plus size={12} />
                  源泉徴収票をもう1枚追加
                </button>
              ) : (
                <span />
              )}
              <span className="text-[11px] font-bold tabular-nums">
                合計 {total.toLocaleString("ja-JP")}円
                <span className="ml-1 font-medium text-muted">（{rows.filter((v) => v).length}枚）</span>
              </span>
            </div>
          </div>
        </div>
      );
    }
    case "date":
      return (
        <label className="block">
          <span className="mb-0.5 block text-[11px] text-muted">{extra.label}</span>
          <input
            type="date"
            value={ds.date_on ?? ""}
            disabled={!canEdit}
            onChange={(e) => onPatch({ date_on: e.target.value || null })}
            className={inputCls}
          />
        </label>
      );
    case "exempt_wait":
      return (
        <NenkinExemptWait
          appliedOn={ds.date_on}
          today={todayStr()}
          canEdit={canEdit}
          onReissue={() => onPatch({ status: NENKIN_REISSUE_STATUS })}
        />
      );
    case "custody":
      return (
        <p className="text-[11px] font-bold tabular-nums">
          預かり番号:{" "}
          {custodyNo != null ? (
            <span className="text-brand">{formatStorageNo(custodyNo)}</span>
          ) : (
            <span className="font-medium text-muted">
              未預かり（保管ボックスに登録すると表示されます）
            </span>
          )}
        </p>
      );
    case "mailing":
      return (
        <MailingStatusField records={mailingRecords} todoNo={todoNo} docId={docId} />
      );
    // 立替払いのとき: 本人から立替分を受け取る口座案内（国籍別の画像をコピーして Messenger に貼る）
    case "bank_guide":
      return (
        <BankAccountGuideCard
          nationality={nationality}
          title="本人に送る振込先の口座案内（立替分を受け取る口座）"
        />
      );
    // 立替払いのとき: 督促への登録・登録済みの督促へのリンク
    case "reminder":
      return workerId ? (
        <PrepReminderField
          workerId={workerId}
          docId={docId}
          docLabel={docLabel}
          todoNo={todoNo}
          amount={ds.amount}
          canEdit={canEdit}
        />
      ) : null;
    case "tracking":
      return (
        <div className="space-y-1.5">
          <TrackingNoField
            label="送付レターパックの追跡番号"
            value={ds.tracking_out}
            canEdit={canEdit}
            onChange={(v) => onPatch({ tracking_out: v }, false)}
            onBlur={() => onPatch({}, true)}
          />
          <TrackingNoField
            label="返信用レターパックの追跡番号"
            value={ds.tracking_back}
            canEdit={canEdit}
            onChange={(v) => onPatch({ tracking_back: v }, false)}
            onBlur={() => onPatch({}, true)}
          />
        </div>
      );
  }
}

// レターパック追跡番号の入力（コピー＋日本郵便の追跡ページへのリンク付き）
function TrackingNoField({
  label,
  value,
  canEdit,
  onChange,
  onBlur,
}: {
  label: string;
  value: string;
  canEdit: boolean;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* クリップボード非対応時は何もしない */
    }
  };
  return (
    <div>
      <span className="mb-0.5 block text-[11px] text-muted">{label}</span>
      <div className="flex items-center gap-1.5">
        <input
          value={value}
          readOnly={!canEdit}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder="例: 1234-5678-9012"
          className="min-h-[32px] min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-xs tabular-nums focus:border-brand focus:outline-none"
        />
        <button
          type="button"
          onClick={copy}
          aria-label={`${label}をコピー`}
          className="shrink-0 text-muted hover:text-brand disabled:opacity-40"
          disabled={!value.trim()}
        >
          {copied ? <CheckCircle2 size={14} className="text-status-approved-fg" /> : <Copy size={14} />}
        </button>
        {value.trim() && (
          <a
            href={letterPackTrackingUrl(value)}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 text-[11px] font-bold text-brand hover:underline"
          >
            追跡
          </a>
        )}
      </div>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold ${
        tone === "danger" ? "text-seal" : "text-brand"
      }`}
    >
      {children}
    </button>
  );
}

// 収入印紙代の負担（本人負担／会社負担／会社立替）のボタン。申請準備の詳細の申請種別の上に置く。
// 申請種別と所属機関で自動で決まる負担（特定技能2号に関わる申請は本人負担、
// 有限会社國崎青果の特定技能1号に関わる申請は会社立替）は、未設定なら自動で保存する（申請種別ごとに一度だけ）。
// 國崎青果でもそれ以外の申請は自動では決めず、申請ごとに選ぶ
function StampFeePayerField({
  value,
  orgName,
  orgDefault,
  appContent,
  canEdit,
  onSave,
  estimateHref,
  rules,
  prepCreatedAt,
}: {
  rules?: StampFeeOrgRule[]; // 所属機関ごとの印紙代の自動設定
  prepCreatedAt?: string; // この申請準備を登録した日時（自動設定の適用開始日と比べる）
  value: string;
  orgName: string;
  orgDefault: string; // 所属機関の情報で選んだ負担の既定（6,000円を超える場合）
  appContent: string; // 申請種別（準備の内容の保存値）
  canEdit: boolean;
  onSave: (v: string) => void;
  estimateHref: string; // 見積書の印刷ページ（負担を選ぶと開ける）
}) {
  const ctx = { rules, prepCreatedAt };
  const effective = effectiveStampFeePayer(value, orgName, orgDefault, appContent, ctx);
  const auto = autoStampFeePayer(appContent, orgName, ctx);
  const byOrgRule = orgRuleStampFeePayer(rules, appContent, orgName, prepCreatedAt);
  // 自動で保存する負担（申請種別で決まる負担）
  const autoSave = auto;
  const fromOrg = !value.trim() && !!effective && !autoSave && isStampFeePayer(orgDefault);
  // 未設定なら自動の負担を保存する（画面に出すだけでなく、一覧の「未設定」からも外れるように）
  const autoSavedRef = useRef("");
  useEffect(() => {
    if (!canEdit || !autoSave || value || autoSavedRef.current === appContent) return;
    autoSavedRef.current = appContent;
    onSave(autoSave);
    // onSave は親の関数で毎回変わるため依存に入れない（申請種別ごとに一度だけ保存する）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canEdit, autoSave, value, appContent]);
  const autoNote = byOrgRule
    ? `${orgName}の申請は印紙代の自動設定で${stampFeePayerLabel(byOrgRule)}です`
    : isSsw2StampAppContent(appContent)
    ? "特定技能2号に関わる申請は自動で本人負担です"
    : auto === "会社立替"
      ? "有限会社國崎青果の特定技能1号に関わる申請は自動で会社立替です"
      : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-bold" title="上の「THANHさんの答え（印紙代）」と同じ設定です（どちらで押しても両方に入ります）">
        収入印紙代
      </span>
      {/* 押して選ぶボタンだと分かるよう、1つずつ枠のあるボタンにする（選んだものは塗りつぶし＋✓） */}
      <div className="flex flex-wrap gap-1.5">
        {STAMP_FEE_PAYERS.map((p) => {
          const on = effective === p;
          return (
            <button
              key={p}
              type="button"
              disabled={!canEdit}
              onClick={() => onSave(on ? "" : p)}
              aria-pressed={on}
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border-2 px-3 text-xs font-bold shadow-sm transition-colors disabled:opacity-60 ${
                on
                  ? "border-brand bg-brand text-brand-foreground"
                  : "border-brand/40 bg-surface text-brand hover:border-brand hover:bg-brand/5"
              }`}
            >
              {on && <Check size={13} />}
              {stampFeePayerLabel(p)}
            </button>
          );
        })}
      </div>
      {fromOrg ? (
        <span className="text-[11px] text-muted">所属機関の情報で選んだ負担です（6,000円以下は会社負担）</span>
      ) : !effective ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal">
          <TriangleAlert size={12} />
          未設定（どちらが負担するか確認してください）
        </span>
      ) : autoNote ? (
        <span className="text-[11px] text-muted">{autoNote}</span>
      ) : null}
      {/* 以前に保存した負担が、いまの申請種別で自動で決まる負担と違うとき（申請種別を変えた・以前の自動保存など） */}
      {canEdit && auto && value.trim() && value.trim() !== auto && (
        <button
          type="button"
          onClick={() => onSave(auto)}
          className="rounded-full border border-seal/50 bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal"
        >
          この申請種別は{stampFeePayerLabel(auto)}です。{stampFeePayerLabel(auto)}にする
        </button>
      )}
      {/* 見積書（所属機関あて）。負担の選択と所属機関の売上明細から作る。
          未設定でも開けるが、印刷ページ側で負担を選ぶよう案内する */}
      <Link
        href={estimateHref}
        className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold ${
          effective ? "border-brand bg-background text-brand hover:bg-brand/5" : "border-border text-muted"
        }`}
      >
        🧾 見積書{effective ? `（${stampFeePayerLabel(effective)}）` : ""}
      </Link>
      {/* 所属機関ごとの自動設定の一覧（ここから今後の会社を登録していく） */}
      <Link href="/organizations/stamp-fee-rules" className="text-[11px] font-bold text-muted underline hover:text-brand">
        印紙代の自動設定
      </Link>
    </div>
  );
}

// 年金事務所あての委任状と交付申請書（年金記録(新)）のURL
export const NENKIN_ININJO_URL = "/forms/nenkin-ininjo.pdf";
export const nenkinFormUrl = (workerId: string) => `/api/nenkin-form?workerId=${encodeURIComponent(workerId)}`;

const NENKIN_DOC_BUTTON =
  "inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-brand bg-background px-2.5 text-[11px] font-bold text-brand hover:bg-brand/5";

// 交付申請書に入れる外国人の登録内容（足りないものはアラートを出してその場で入力する）
type NenkinWorkerInfo = Pick<NenkinFormData, "name" | "kana" | "address" | "birth" | "pensionNo" | "myNumber">;
const NENKIN_FILL: Record<NenkinMissingField, { column: keyof NenkinWorkerInfo; dbColumn: string; type: "text" | "date" }[]> = {
  氏名: [{ column: "name", dbColumn: "name", type: "text" }],
  フリガナ: [{ column: "kana", dbColumn: "kana", type: "text" }],
  住所: [{ column: "address", dbColumn: "address", type: "text" }],
  生年月日: [{ column: "birth", dbColumn: "birth", type: "date" }],
  // どちらか一方があればよい（基礎年金番号が無ければ個人番号を書く）
  "基礎年金番号（または個人番号）": [
    { column: "pensionNo", dbColumn: "pension_no", type: "text" },
    { column: "myNumber", dbColumn: "my_number", type: "text" },
  ],
};
const NENKIN_FILL_LABELS: Record<string, string> = { pensionNo: "基礎年金番号", myNumber: "個人番号" };

// 年金記録の行: 年金事務所へ提出する書類（交付申請書・委任状・在留カード）を印刷用に開く。
// 交付申請書は外国人の登録内容を書き込んで作る（/api/nenkin-form）。委任状は様式のまま。
// 在留カードは納税証明書その3と同じ印刷画面（現在の在留カードの両面）を使う。
// 交付申請書に入れる登録内容が足りないときはアラートを出し、その場で入力して保存できる（外国人詳細にも反映）
export function NenkinOfficeDocs({ workerId, canEdit }: { workerId: string; canEdit: boolean }) {
  const open = (url: string) => window.open(url, "_blank", "noopener");
  const [info, setInfo] = useState<NenkinWorkerInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("workers")
      .select("name, kana, address, birth, pension_no, my_number")
      .eq("id", workerId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const w = data as {
          name: string | null;
          kana: string | null;
          address: string | null;
          birth: string | null;
          pension_no: string | null;
          my_number: string | null;
        };
        setInfo({
          name: w.name ?? "",
          kana: w.kana ?? "",
          address: w.address ?? "",
          birth: w.birth ?? "",
          pensionNo: w.pension_no ?? "",
          myNumber: w.my_number ?? "",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [workerId]);
  const missing = info ? nenkinMissingFields(info) : [];
  return (
    <div className="ml-[18px] mt-2 rounded-lg border border-border bg-surface/60 p-2">
      <p className="text-[11px] font-bold text-muted">年金事務所へ提出する書類</p>
      {missing.length > 0 && (
        <div className="mt-1.5 space-y-1">
          <p className="flex items-start gap-1.5 rounded-lg bg-seal/10 px-2.5 py-1.5 text-[11px] font-bold text-seal">
            <TriangleAlert size={13} className="mt-0.5 shrink-0" />
            <span>
              交付申請書に入れる登録内容が足りません: {missing.join("・")}
              {canEdit
                ? "。下に入力して保存すると、そのまま交付申請書に入ります（外国人詳細にも反映されます）。"
                : "。外国人詳細で登録してください。"}
            </span>
          </p>
          {canEdit &&
            missing.flatMap((field) =>
              NENKIN_FILL[field].map((f) => (
                <WorkerInfoFillLine
                  key={f.column}
                  label={NENKIN_FILL_LABELS[f.column] ?? field}
                  type={f.type}
                  onSave={async (v) => {
                    await updateWorker(createClient(), workerId, { [f.dbColumn]: v });
                    setInfo((w) => (w ? { ...w, [f.column]: v } : w));
                  }}
                />
              )),
            )}
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => open(nenkinFormUrl(workerId))} className={NENKIN_DOC_BUTTON}>
          <FileText size={13} />
          交付申請書を作る（自動入力・印刷用）
        </button>
        <button type="button" onClick={() => open(NENKIN_ININJO_URL)} className={NENKIN_DOC_BUTTON}>
          <Printer size={13} />
          委任状を印刷する（様式のまま）
        </button>
        <button type="button" onClick={() => open(`/workers/${workerId}/residence-card`)} className={NENKIN_DOC_BUTTON}>
          <IdCard size={13} />
          在留カード（両面）を印刷する
        </button>
      </div>
      <p className="mt-1 text-[11px] text-muted">
        交付申請書には氏名（ローマ字の上にフリガナ）・住所・生年月日と基礎年金番号を入れます（基礎年金番号が未登録なら、代わりに個人番号を「1.
        交付申請者」の上に書きます）。性別の丸と申請日は手書きです。
      </p>
    </div>
  );
}

// 郵送請求ツールの記録をこの欄に出す（投函先・投函日・追跡番号・進捗）。
// 表示中のTODO番号と同じ番号の記録を優先し、無ければこの外国人の記録を新しい順に出す。
// 源泉徴収票の行では納税証明書その3（税務署）の記録を、課税・納税証明書の行では市区町村への請求を優先する
function MailingStatusField({
  records,
  todoNo,
  docId,
}: {
  records: JudgmentRecord[];
  todoNo: string;
  docId: string;
}) {
  const key = normalizeTodoKey(todoNo);
  const wantNozei3 = docId === "gensen";
  // 推薦状の行（住民票を郵送請求中）では住民票の郵送請求を出す
  const wantJuminhyo = docId === "suisenjo";
  const byKind = records.filter((r) =>
    wantJuminhyo
      ? r.requestKind === "juminhyo"
      : (r.requestKind === "nozei3") === wantNozei3 && r.requestKind !== "juminhyo",
  );
  const sameTodo = key ? byKind.filter((r) => normalizeTodoKey(r.todoNumber ?? "") === key) : [];
  const shown = (sameTodo.length > 0 ? sameTodo : byKind).slice(0, 3);
  // 記録一覧をその人・そのTODOで絞った状態で開く
  const q = sameTodo.length > 0 ? todoNo : (records[0]?.personName ?? "");
  return (
    <div className="space-y-1">
      {shown.length === 0 ? (
        <p className="text-[11px] text-muted">
          {wantNozei3
            ? "納税証明書その3の郵送請求はまだ記録されていません。証明書類の請求で税務署への投函を記録すると、ここに投函日・追跡番号・進捗が出ます。"
            : wantJuminhyo
              ? "住民票の郵送請求はまだ記録されていません。証明書類の請求の「住民票を郵送請求」で記録すると、ここに請求先・投函日が出ます。"
              : "郵送請求はまだ記録されていません。証明書類の請求で記録すると、ここに請求先・投函日が出ます。"}
        </p>
      ) : (
        shown.map((r) => (
          <div key={r.id} className="rounded-lg bg-surface/60 px-2 py-1">
            <MailingRecordSummary record={r} />
          </div>
        ))
      )}
      <Link
        href={q ? `/mailing?q=${encodeURIComponent(q)}` : "/mailing"}
        className="inline-flex items-center gap-1 text-[11px] font-bold text-brand hover:underline"
      >
        <ExternalLink size={11} />
        証明書類の請求で請求状況を確認する
      </Link>
    </div>
  );
}

// 外国人の情報で、未登録ならこの場で入力できる欄（表示名 → workers の列）
const WORKER_INFO_FILL: Record<string, { column: string; type: "text" | "date" }> = {
  生年月日: { column: "birth", type: "date" },
  国籍: { column: "nationality", type: "text" },
  本国における居住地: { column: "home_address", type: "text" },
  在留カード番号: { column: "residence_card_no", type: "text" },
  在留期限: { column: "residence_expiry_date", type: "date" },
  パスポート番号: { column: "passport_no", type: "text" },
  パスポート有効期限: { column: "passport_expiry_date", type: "date" },
};

// 未登録の欄を入力して保存する1行（外国人詳細にも反映される）
function WorkerInfoFillLine({
  label,
  type,
  onSave,
}: {
  label: string;
  type: "text" | "date";
  onSave: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-seal/40 bg-seal/5 px-2 py-1 text-[11px]">
      <span className="shrink-0 font-bold text-seal">{label}（未登録）</span>
      <input
        type={type}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={label}
        placeholder="ここに入力"
        className="min-h-[32px] min-w-[10rem] flex-1 rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none"
      />
      {value.trim() && (
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            setSaving(true);
            setError(null);
            onSave(value.trim())
              .catch((err) => setError(dbErrorMessage(err, "0001_init.sql", "保存に失敗しました")))
              .finally(() => setSaving(false));
          }}
          className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存"}
        </button>
      )}
      {error && <span className="text-seal">{error}</span>}
    </div>
  );
}

// 健康保険・年金の種類を、2つのうち1つを押す大きなボタンで選ぶ（申請準備の詳細）。
// value が true なら on（国民健康保険・国民年金）、false なら off（会社の健康保険・厚生年金）
function InsuranceChoice({
  title,
  value,
  disabled,
  onChange,
  off,
  on,
  docs,
}: {
  title: string;
  value: boolean | null; // null = 未選択
  disabled: boolean;
  onChange: (v: boolean) => void;
  off: { label: string; hint: string };
  on: { label: string; hint: string };
  docs: string; // on のときに要る書類
}) {
  const btn = (selected: boolean) =>
    `flex min-h-[52px] min-w-[200px] flex-1 flex-col justify-center rounded-xl border-2 px-3 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-70 ${
      selected ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface hover:border-brand/60"
    }`;
  return (
    <div role="radiogroup" aria-label={title} className="rounded-xl border border-border p-2">
      <p className="mb-1.5 text-xs font-bold">
        {title}
        {value == null && <span className="ml-2 rounded bg-seal/10 px-1.5 py-0.5 text-[11px] text-seal">未選択（どちらかを選んでください）</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        {[
          { v: false, o: off },
          { v: true, o: on },
        ].map(({ v, o }) => (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={value === v}
            disabled={disabled}
            onClick={() => value !== v && onChange(v)}
            className={btn(value === v)}
          >
            <span className="text-sm font-black">
              {value === v ? "✓ " : ""}
              {o.label}
            </span>
            <span className={`text-[11px] ${value === v ? "text-brand-foreground/85" : "text-muted"}`}>{o.hint}</span>
          </button>
        ))}
      </div>
      {value && <p className="mt-1.5 rounded-md bg-background px-2 py-1 text-[11px]">{docs}</p>}
    </div>
  );
}

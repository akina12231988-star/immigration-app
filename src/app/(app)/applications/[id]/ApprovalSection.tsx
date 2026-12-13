"use client";

import { grantVisaFromSituation } from "@/lib/support-end";
import { messengerWebUrl } from "@/lib/messenger-link";
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, MapPin, MessageCircle, Plus, Printer, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { workerSheetPrintHref } from "@/lib/estimate-summary";
import { staffLabel, type StaffNameSource } from "@/lib/staff-name";
import { useStaffNames } from "@/lib/use-staff-names";
import { Button } from "@/components/ui/Button";
import { FileGroup } from "@/components/applications/FileGroup";
import { ResidenceCardConfirmDialog } from "@/components/applications/ResidenceCardConfirmDialog";
import { generateApprovalReport } from "@/lib/line-report";
import { createClient } from "@/lib/supabase/client";
import { suggestSupportScope } from "@/lib/worker-support";
import { updateWorker } from "@/lib/supabase/queries/workers";
import { advanceSituationOnApproval } from "@/lib/application-approval";
import {
  insertWorkerAddress,
  listWorkerAddresses,
} from "@/lib/supabase/queries/worker-addresses";
import { ensureOrientationForApplication } from "@/lib/supabase/queries/orientations";
import {
  deleteApplicationMemo,
  insertApplicationMemo,
  listApplicationMemos,
} from "@/lib/supabase/queries/memos";
import { orientationBaseDate, orientationDate } from "@/lib/orientation";
import { todayStr } from "@/lib/application-alerts";
import { approvalStampFeeSuggestion } from "@/lib/estimate";
import { dbErrorMessage } from "@/lib/errors";
import { updateApplicationRow } from "@/lib/supabase/queries/applications";
import { StampFeeCollectionBox } from "./StampFeeCollectionBox";
import {
  normalizeOrgEmploymentStarts,
  upsertOrgEmploymentStart,
} from "@/lib/org-employment";
import {
  RESIDENCE_PERIODS,
  periodLengthText,
  residencePeriodCandidates,
  residencePeriodFromDates,
  residencePeriodPatch,
} from "@/lib/residence-card";
import { RESIDENCE_STATUSES, type WorkerInput, type WorkerOrgEmploymentStart } from "@/types/db";
import {
  GRANT_VISA_OPTIONS,
  ORG_HONORIFICS,
  ORIENTATION_TARGET_VISA,
  type Application,
  type ApplicationFile,
  type ApplicationFileKind,
  type ApplicationMemo,
  type OrgHonorific,
} from "@/types/application";

const INPUT_CLASS =
  "min-h-[44px] w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-brand focus:outline-none";

// 許可処理: 「入管から許可がおりた通知あり」→受取情報・メモ履歴・カード/指定書画像・許可LINE報告文・雇用開始日/在留資格
export function ApprovalSection({
  app,
  files,
  uploading,
  onUpload,
  onDeleteFile,
  messengerLink,
  updateApplication,
}: {
  app: Application;
  files: ApplicationFile[];
  uploading: ApplicationFileKind | null;
  onUpload: (kind: ApplicationFileKind, list: FileList | null) => void;
  onDeleteFile: (file: ApplicationFile) => void; // 誤アップロード画像の削除
  messengerLink: string;
  updateApplication: (id: string, patch: Partial<Application>) => Promise<void>;
}) {
  const [form, setForm] = useState({
    receiptScheduledOn: app.receiptScheduledOn ?? "",
    grantedCardNo: app.grantedCardNo ?? "",
    // 在留許可日は、未登録ならこのページを開いた日（今日）を初期表示する
    // （在留カードを受け取った当日に入力することが多いため。違う日付なら直して保存）
    grantedPermitDate: app.grantedPermitDate || todayStr(),
    grantedExpiryDate: app.grantedExpiryDate ?? "",
  });
  const [honorific, setHonorific] = useState<OrgHonorific>(app.reportOrgHonorific ?? "御中");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 許可情報の在留資格・在留期間（外国人詳細の在留カードと同じ内容をここでも登録できる）。
  // いまの登録内容を初期表示し、変えて保存すると外国人情報にも反映される
  const [grantResidenceStatus, setGrantResidenceStatus] = useState("");
  const [grantResidencePeriod, setGrantResidencePeriod] = useState("");
  // 在留期間の注意事項（0192）。申請に残し、保存で外国人詳細（在留期間の下・書類タブ・申請準備）にも出す
  const [grantPeriodNote, setGrantPeriodNote] = useState(app.grantedPeriodNote ?? "");

  // 雇用開始日・在留資格（許可報告の下）
  const [employmentStartOn, setEmploymentStartOn] = useState(app.employmentStartOn ?? "");
  const [visaAtGrant, setVisaAtGrant] = useState(app.visaAtGrant ?? "");
  const [visaSaving, setVisaSaving] = useState(false);
  const [visaSaved, setVisaSaved] = useState<string | null>(null);

  // 「今回の許可の在留資格」が未選択なら、申請登録で選んだ申請内容（外国人の只今の状況に入る）から
  // 特定技能2号・特定活動（特定技能2号移行準備）を初期選択する（保存は今までどおり「保存」を押したとき）
  useEffect(() => {
    if (!app.workerId || (app.visaAtGrant ?? "").trim() || app.applicationContent !== "在留資格の変更許可") return;
    let cancelled = false;
    void createClient()
      .from("workers")
      .select("current_situation")
      .eq("id", app.workerId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        const v = grantVisaFromSituation((data as { current_situation?: string | null } | null)?.current_situation);
        if (v) setVisaAtGrant((cur) => cur || v);
      });
    return () => {
      cancelled = true;
    };
  }, [app.workerId, app.visaAtGrant, app.applicationContent]);

  // いまの登録内容（元の在留資格・所属機関・雇用開始日）を自動表示するために取る
  const [workerNow, setWorkerNow] = useState<{
    residence_status: string;
    current_organization_id: string | null;
    employment_start_on: string | null;
    org_employment_starts: WorkerOrgEmploymentStart[];
    orgName: string;
    // 最終確認の見本のカードに出す（外国人詳細の登録内容）
    name: string;
    birth: string | null;
    gender: string;
    nationality: string;
    address: string;
  } | null>(null);
  // 「許可情報を保存」を押したあとの最終確認（在留カード情報）
  const [confirmOpen, setConfirmOpen] = useState(false);
  useEffect(() => {
    if (!app.workerId) return;
    let cancelled = false;
    const supabase = createClient();
    const select = (columns: string) =>
      supabase.from("workers").select(columns).eq("id", app.workerId as string).maybeSingle();
    void (async () => {
      let res = await select(
        "name, birth, gender, nationality, address, residence_status, residence_period, residence_period_manual, current_organization_id, employment_start_on, org_employment_starts, organizations!workers_current_organization_id_fkey(name)",
      );
      if (res.error) {
        // residence_period が無い古いDB（0092未適用）でも表示できるように読み直す
        res = await select(
          "name, birth, gender, nationality, address, residence_status, current_organization_id, employment_start_on, org_employment_starts, organizations!workers_current_organization_id_fkey(name)",
        );
      }
      const data = res.data;
      if (cancelled || !data) return;
      {
        const d = data as unknown as {
          residence_status: string | null;
          residence_period: string | null;
          residence_period_manual?: boolean | null;
          current_organization_id: string | null;
          employment_start_on: string | null;
          org_employment_starts: unknown;
          organizations: { name: string } | null;
          name?: string | null;
          birth?: string | null;
          gender?: string | null;
          nationality?: string | null;
          address?: string | null;
        };
        setWorkerNow({
          residence_status: d.residence_status ?? "",
          current_organization_id: d.current_organization_id,
          employment_start_on: d.employment_start_on,
          org_employment_starts: normalizeOrgEmploymentStarts(d.org_employment_starts),
          orgName: d.organizations?.name ?? "",
          name: d.name ?? "",
          birth: d.birth ?? null,
          gender: d.gender ?? "",
          nationality: d.nationality ?? "",
          address: d.address ?? "",
        });
        // 許可情報の在留資格・在留期間に、いまの登録内容を初期表示する
        setGrantResidenceStatus((v) => v || (d.residence_status ?? ""));
        // 在留期間は、手入力で訂正してある（0176）ときだけ登録値を初期表示する。
        // それ以外は空にして、許可日・期限日からの自動計算をそのまま出す（古い登録値を引きずらない）
        setGrantResidencePeriod((v) => v || (d.residence_period_manual ? (d.residence_period ?? "") : ""));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [app.workerId]);

  // 在留許可日と在留期限日から在留期間を自動で出す（外国人詳細の在留カードと同じ計算）。
  // 手で入れていないときは自動計算の値を欄に出し、そのまま保存できるようにする
  const autoPeriod = residencePeriodFromDates(form.grantedPermitDate, form.grantedExpiryDate);
  // 許可日から期限日までの長さ（更新許可で在留期間と一致しないことがあるので別に出す）
  const spanText = periodLengthText(form.grantedPermitDate, form.grantedExpiryDate);
  const periodValue = grantResidencePeriod || autoPeriod || "";

  // ---- 印紙代（許可のときにかかった収入印紙代の金額） ----
  const [stampFee, setStampFee] = useState(app.stampFeeAmount != null ? String(app.stampFeeAmount) : "");
  const [stampSaving, setStampSaving] = useState(false);
  const [stampSaved, setStampSaved] = useState(false);
  const [stampError, setStampError] = useState<string | null>(null);
  const stampSuggestion = approvalStampFeeSuggestion({
    content: app.applicationContent,
    method: app.method,
    receivedOn: app.onlineReceivedOn || app.applicationDate,
    period: periodValue || null,
  });
  const stampFeeTrimmed = stampFee.replace(/[,，円\s]/g, "");
  const stampFeeValid = stampFeeTrimmed === "" || /^\d+$/.test(stampFeeTrimmed);
  const stampFeeDirty = (stampFeeTrimmed === "" ? null : Number(stampFeeTrimmed)) !== (app.stampFeeAmount ?? null);
  async function saveStampFee(value: string) {
    const v = value.replace(/[,，円\s]/g, "");
    if (v !== "" && !/^\d+$/.test(v)) return;
    setStampSaving(true);
    setStampError(null);
    try {
      const patch = { stampFeeAmount: v === "" ? null : Number(v) };
      // 申請ストアの更新はエラーを外に出さないので、先にDBへ直接書いて失敗（0213 未適用など）を拾う
      await updateApplicationRow(createClient(), app.id, patch);
      await updateApplication(app.id, patch);
      setStampFee(v);
      setStampSaved(true);
      setTimeout(() => setStampSaved(false), 2000);
    } catch (err) {
      setStampError(dbErrorMessage(err, "0213_application_stamp_fee_amount.sql", "印紙代の保存に失敗しました"));
    } finally {
      setStampSaving(false);
    }
  }
  // 自動で決められないときに、押すだけで入れられる候補（近い順）
  const periodChoices = autoPeriod
    ? []
    : residencePeriodCandidates(form.grantedPermitDate, form.grantedExpiryDate);

  // この申請の所属機関での、登録済みの雇用開始日
  const existingStart =
    (app.organizationId &&
      workerNow &&
      (workerNow.org_employment_starts.find((e) => e.organization_id === app.organizationId)
        ?.start_on ||
        (workerNow.current_organization_id === app.organizationId
          ? (workerNow.employment_start_on ?? "")
          : ""))) ||
    "";
  // 同じ所属機関での資格変更（現在の所属機関＝申請の所属機関で、雇用開始日が入力済み）。
  // この場合は雇用開始日の入力は不要（登録済みの日付をそのまま使う）
  const sameOrgChange = Boolean(
    app.organizationId &&
      workerNow?.current_organization_id === app.organizationId &&
      existingStart,
  );
  useEffect(() => {
    if (sameOrgChange && !employmentStartOn) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 登録済みの雇用開始日を自動で使う
      setEmploymentStartOn(existingStart);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sameOrgChange, existingStart]);

  // メモ履歴
  const [memos, setMemos] = useState<ApplicationMemo[]>([]);
  const [memoBody, setMemoBody] = useState("");
  const [memoBusy, setMemoBusy] = useState(false);
  const [authorName, setAuthorName] = useState("");
  // 以前にメールアドレスで保存したメモの記入者も、職員の名前で出す
  const staffName = useStaffNames();

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    void listApplicationMemos(supabase, app.id).then((m) => {
      if (!cancelled) setMemos(m);
    });
    // 記入者名（プロフィール表示名 or メール）
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return;
      const { data: p } = await supabase
        .from("profiles")
        .select("display_name, email")
        .eq("id", data.user.id)
        .maybeSingle();
      if (!cancelled && p) setAuthorName(staffLabel(p as StaffNameSource));
    });
    return () => {
      cancelled = true;
    };
  }, [app.id]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  function markApproved() {
    const today = new Date().toISOString().slice(0, 10);
    void updateApplication(app.id, {
      approved: true,
      approvalDate: today,
      status: "許可済",
      // 在留許可日は在留カードを受け取った日。ボタンを押した日では埋めず、「許可情報」で保存したときに入れる
    });
    // 特定技能の更新の許可なら、外国人の只今の状況を「更新」に進める（＜支援委託中＞は残す）
    void advanceSituationOnApproval(createClient(), app.workerId);
  }

  // ---- 許可後の住所変更 ----
  // 許可がおりて在留カードを受け取ると、住所が変わっていることがある。
  // ここで新しい住所を入れると、住所歴（転入）に残り、外国人情報の住所も更新される。
  const [currentAddress, setCurrentAddress] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [movedOn, setMovedOn] = useState("");
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressSaved, setAddressSaved] = useState(false);
  // 画面に出す（＝保存される）転入日。触っていなければ在留許可日、それも無ければ今日
  const movedOnValue = movedOn || form.grantedPermitDate || todayStr();

  useEffect(() => {
    if (!app.workerId) return;
    let cancelled = false;
    void createClient()
      .from("workers")
      .select("address")
      .eq("id", app.workerId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setCurrentAddress((data as { address?: string } | null)?.address ?? "");
      });
    return () => {
      cancelled = true;
    };
  }, [app.workerId]);

  async function saveAddress() {
    if (!app.workerId || !newAddress.trim()) return;
    setAddressSaving(true);
    setError(null);
    setAddressSaved(false);
    try {
      const supabase = createClient();
      const address = newAddress.trim();
      // 住所歴（課税・納税証明書の1月1日時点の住所判定に使う）にも残す
      await insertWorkerAddress(supabase, {
        worker_id: app.workerId,
        moved_on: movedOnValue,
        address,
        kind: "転入",
        note: "在留許可時に変更",
      });
      // 住所歴のいちばん新しい行を現在の住所にする（外国人詳細の住所歴と同じ扱い）
      const rows = await listWorkerAddresses(supabase, app.workerId);
      await updateWorker(supabase, app.workerId, { address: rows[0]?.address ?? address });
      setCurrentAddress(rows[0]?.address ?? address);
      setNewAddress("");
      setMovedOn("");
      setAddressSaved(true);
      setTimeout(() => setAddressSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "住所の更新に失敗しました");
    } finally {
      setAddressSaving(false);
    }
  }

  // 許可情報を保存。外国人の在留カード番号・許可日・期限日も自動更新する
  async function saveGrantInfo() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await updateApplication(app.id, {
        receiptScheduledOn: form.receiptScheduledOn || undefined,
        grantedCardNo: form.grantedCardNo,
        grantedPermitDate: form.grantedPermitDate || undefined,
        grantedExpiryDate: form.grantedExpiryDate || undefined,
        grantedPeriodNote: grantPeriodNote.trim(),
        reportOrgHonorific: honorific,
      });
      if (app.workerId) {
        await updateWorker(createClient(), app.workerId, {
          residence_card_no: form.grantedCardNo,
          residence_permit_date: form.grantedPermitDate || null,
          residence_expiry_date: form.grantedExpiryDate || null,
          // 在留期間の注意事項も外国人詳細に反映する（この申請の内容が最新になる）
          residence_period_note: grantPeriodNote.trim(),
          // 在留資格・在留期間も外国人詳細の在留カードと同じ内容として反映する（未入力なら変えない）
          ...(grantResidenceStatus ? { residence_status: grantResidenceStatus.normalize("NFKC").trim() } : {}),
          // 特定技能1号（特定活動を含む）→特定技能2号（移行準備の特定活動を含む）になったら支援委託は終了。
          // 支援区分を自動で「支援対象外」にする（2号の許可日の前日までの請求は名簿側で日割りする）
          ...(grantResidenceStatus && suggestSupportScope(grantResidenceStatus, "在籍中") === "支援対象外"
            ? { support: "支援対象外" as const }
            : {}),
          // 自動計算と違う値を入れたときは「手入力で訂正」として、以後は登録値を優先する（0176）
          ...(periodValue ? residencePeriodPatch(periodValue, form.grantedPermitDate, form.grantedExpiryDate) : {}),
          // 新しい在留期限が決まったら、申請準備の対応状況をリセットして次の更新サイクルに備える
          ...(form.grantedExpiryDate
            ? {
                residence_renewal_status: "" as const,
                residence_renewal_todo: "",
                application_prep_kind: "",
              }
            : {}),
        });
      }
      setSaved(true);
      setConfirmOpen(false);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
      setConfirmOpen(false); // エラーを画面で見てもらう
    } finally {
      setSaving(false);
    }
  }

  // 雇用開始日・在留資格を保存。紐づく外国人の「現在の在留資格」と
  // 所属機関別の雇用開始日（申請の所属機関の行）も自動更新し、
  // 特定技能1号なら生活オリエンテーションを自動登録
  async function saveVisaEmployment() {
    setVisaSaving(true);
    setError(null);
    setVisaSaved(null);
    try {
      await updateApplication(app.id, {
        employmentStartOn: employmentStartOn || undefined,
        visaAtGrant: visaAtGrant || "",
      });
      const supabase = createClient();
      const patch: Partial<WorkerInput> = {};
      if (visaAtGrant) patch.residence_status = visaAtGrant;
      // 雇用開始日を、申請の所属機関の「雇用開始日（所属機関別）」へ反映。
      // その機関が現在の所属機関なら既存の雇用開始年月日にも反映する
      let startSynced = false;
      if (app.workerId && app.organizationId && employmentStartOn) {
        const { data: w } = await supabase
          .from("workers")
          .select("org_employment_starts, current_organization_id")
          .eq("id", app.workerId)
          .maybeSingle();
        if (w) {
          const row = w as {
            org_employment_starts: unknown;
            current_organization_id: string | null;
          };
          patch.org_employment_starts = upsertOrgEmploymentStart(
            normalizeOrgEmploymentStarts(row.org_employment_starts),
            app.organizationId,
            employmentStartOn,
          );
          if (row.current_organization_id === app.organizationId) {
            patch.employment_start_on = employmentStartOn;
          }
          startSynced = true;
        }
      }
      const workerUpdated = Boolean(app.workerId && Object.keys(patch).length > 0);
      if (app.workerId && workerUpdated) {
        await updateWorker(supabase, app.workerId, patch);
      }
      const updatedParts = [
        visaAtGrant && "在留資格",
        startSynced && "所属機関別の雇用開始日",
      ].filter(Boolean);
      const savedMsg = workerUpdated
        ? `保存しました（外国人情報の${updatedParts.join("・")}も更新）。`
        : "保存しました。";
      if (
        app.workerId &&
        visaAtGrant === ORIENTATION_TARGET_VISA &&
        employmentStartOn
      ) {
        // すでに雇用が始まっている資格変更（雇用開始日＜在留許可日）は、
        // 特定技能としての許可日から予定日を数える
        const orientationBase = orientationBaseDate(
          employmentStartOn,
          form.grantedPermitDate || app.grantedPermitDate,
        );
        await ensureOrientationForApplication(createClient(), {
          applicationId: app.id,
          workerId: app.workerId,
          organizationId: app.organizationId,
          scheduledOn: orientationDate(orientationBase),
          employmentStartOn,
        });
        setVisaSaved(
          `${savedMsg}生活オリエンテーション（予定日 ${orientationDate(orientationBase)}${
            orientationBase !== employmentStartOn ? "・在留許可日から起算" : ""
          }）を未実施で登録しました。`,
        );
      } else {
        setVisaSaved(savedMsg);
      }
      setTimeout(() => setVisaSaved(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
    } finally {
      setVisaSaving(false);
    }
  }

  async function addMemo() {
    if (!memoBody.trim()) return;
    setMemoBusy(true);
    try {
      const memo = await insertApplicationMemo(createClient(), {
        applicationId: app.id,
        author: authorName,
        body: memoBody.trim(),
      });
      setMemos((prev) => [memo, ...prev]);
      setMemoBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "メモの保存に失敗しました");
    } finally {
      setMemoBusy(false);
    }
  }

  async function removeMemo(id: string) {
    await deleteApplicationMemo(createClient(), id).catch(() => undefined);
    setMemos((prev) => prev.filter((m) => m.id !== id));
  }

  const reportText = generateApprovalReport({
    ...app,
    reportOrgHonorific: honorific,
    employmentStartOn: employmentStartOn || undefined,
  });

  async function copyReport() {
    await navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <Button
        variant={app.approved ? "secondary" : "seal"}
        icon={<ShieldCheck size={18} />}
        fullWidth
        onClick={markApproved}
        disabled={app.approved}
      >
        {app.approved
          ? `許可通知あり（許可日: ${app.approvalDate}）`
          : "入管から許可がおりた通知あり"}
      </Button>

      {app.approved && (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          {error && (
            <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
              {error}
            </p>
          )}

          {/* 印紙代（許可通知ありのすぐ下。未入力なら目立たせる） */}
          <div
            className={`rounded-xl border p-3 ${
              app.stampFeeAmount == null ? "border-seal/50 bg-seal/5" : "border-border"
            }`}
          >
            <p className="mb-1 text-sm font-bold">
              印紙代（収入印紙・手数料）
              {app.stampFeeAmount == null ? (
                <span className="ml-2 text-xs font-medium text-seal">未入力</span>
              ) : (
                <span className="ml-2 text-xs font-medium text-muted">
                  保存済み: {app.stampFeeAmount.toLocaleString()}円
                </span>
              )}
            </p>
            <p className="mb-2 text-xs text-muted">許可のときに実際にかかった印紙代の金額を入れてください。</p>
            <div className="flex items-center gap-2">
              <input
                inputMode="numeric"
                value={stampFee}
                onChange={(e) => setStampFee(e.target.value)}
                placeholder="例: 6000"
                className={`${INPUT_CLASS} max-w-[200px]`}
                aria-label="印紙代（円）"
              />
              <span className="text-sm">円</span>
              <Button
                variant="secondary"
                onClick={() => void saveStampFee(stampFee)}
                disabled={stampSaving || !stampFeeValid || !stampFeeDirty}
              >
                {stampSaving ? "保存中…" : stampSaved ? "保存しました" : "保存"}
              </Button>
            </div>
            {!stampFeeValid && <p className="mt-1 text-xs text-seal">数字だけで入れてください（例: 6000）</p>}
            {stampSuggestion && (
              <p className="mt-2 text-xs text-muted">
                目安: <span className="font-bold text-foreground">{stampSuggestion.amount.toLocaleString()}円</span>
                （{stampSuggestion.label}）
                {String(stampSuggestion.amount) !== stampFeeTrimmed && (
                  <button
                    type="button"
                    className="ml-2 font-bold text-brand underline"
                    onClick={() => void saveStampFee(String(stampSuggestion.amount))}
                    disabled={stampSaving}
                  >
                    この金額で保存
                  </button>
                )}
              </p>
            )}
            {stampError && (
              <p role="alert" className="mt-1 text-xs text-seal">
                {stampError}
              </p>
            )}
          </div>

          {/* 収入印紙代が本人負担のとき: 振込の案内と、受け取った記録 */}
          <StampFeeCollectionBox
            app={app}
            workerName={workerNow?.name || app.name || ""}
            nationality={workerNow?.nationality ?? ""}
            updateApplication={updateApplication}
          />

          {/* 受取予定日（メモの前に配置） */}
          <Labeled label="受取予定日">
            <input type="date" value={form.receiptScheduledOn} onChange={(e) => set("receiptScheduledOn", e.target.value)} className={INPUT_CLASS} />
          </Labeled>

          {/* 入管許可通知後のメモ（時系列履歴） */}
          <div className="rounded-xl border border-border p-3">
            <p className="mb-2 text-sm font-bold">入管許可通知後のメモ</p>
            <div className="flex gap-2">
              <input
                value={memoBody}
                onChange={(e) => setMemoBody(e.target.value)}
                placeholder="メモを入力（受取までの経過など）"
                className={INPUT_CLASS}
              />
              <Button type="button" variant="secondary" icon={<Plus size={16} />} onClick={addMemo} disabled={memoBusy || !memoBody.trim()}>
                保存
              </Button>
            </div>
            {memos.length > 0 && (
              <ul className="mt-3 space-y-2">
                {memos.map((m) => (
                  <li key={m.id} className="rounded-lg bg-background p-2.5 text-sm">
                    <div className="mb-0.5 flex items-center justify-between text-[11px] text-muted">
                      <span>
                        {new Date(m.createdAt).toLocaleString("ja-JP")}
                        {m.author && ` ・ ${staffName(m.author)}`}
                      </span>
                      <button type="button" aria-label="削除" onClick={() => removeMemo(m.id)} className="text-seal">
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap">{m.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {messengerLink && (
            <a
              href={messengerWebUrl(messengerLink)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-sm font-bold text-brand"
            >
              <MessageCircle size={16} />
              外国人Messengerグループを開く
              <ExternalLink size={14} />
            </a>
          )}

          {/* 許可情報 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Labeled label="在留カード番号">
              <input value={form.grantedCardNo} onChange={(e) => set("grantedCardNo", e.target.value)} className={INPUT_CLASS} />
            </Labeled>
            <Labeled label="在留許可日">
              <input type="date" value={form.grantedPermitDate} onChange={(e) => set("grantedPermitDate", e.target.value)} className={INPUT_CLASS} />
            </Labeled>
            <Labeled label="在留期限日">
              <input type="date" value={form.grantedExpiryDate} onChange={(e) => set("grantedExpiryDate", e.target.value)} className={INPUT_CLASS} />
            </Labeled>
            {/* 外国人詳細の在留カードと同じ内容をここでも登録できる（候補から選ぶ）。
                一覧に無い表記が登録済みの場合はその表記も選択肢に残す */}
            <Labeled label="在留資格">
              <select
                value={grantResidenceStatus}
                onChange={(e) => setGrantResidenceStatus(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">選択してください</option>
                {(grantResidenceStatus &&
                !(RESIDENCE_STATUSES as readonly string[]).includes(grantResidenceStatus)
                  ? [grantResidenceStatus, ...RESIDENCE_STATUSES]
                  : [...RESIDENCE_STATUSES]
                ).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="在留期間">
              <input
                list="grant-residence-periods"
                value={periodValue}
                onChange={(e) => setGrantResidencePeriod(e.target.value)}
                placeholder="例: 1年"
                autoComplete="off"
                className={INPUT_CLASS}
              />
              <datalist id="grant-residence-periods">
                {RESIDENCE_PERIODS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              {/* 自動で決められないときは、押すだけで入れられる候補を出す */}
              {periodChoices.length > 0 && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted">候補:</span>
                  {periodChoices.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setGrantResidencePeriod(p)}
                      aria-pressed={periodValue === p}
                      className={`min-h-[32px] rounded-full border px-3 text-[11px] font-bold ${
                        periodValue === p
                          ? "border-brand bg-brand/10 text-brand"
                          : "border-border bg-surface text-foreground"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}
            </Labeled>
            <Labeled label="在留期間の注意事項">
              <textarea
                value={grantPeriodNote}
                onChange={(e) => setGrantPeriodNote(e.target.value)}
                rows={2}
                placeholder="例: 在留期間が6月のため、次の更新は満了日の3か月前（◯月）から準備"
                className={`${INPUT_CLASS} min-h-[44px] py-2`}
              />
              <p className="mt-1 text-[11px] text-muted">
                「許可情報を保存」で外国人詳細の在留期間の下・書類タブ・申請準備の在留カードの欄に薄い赤で出ます
              </p>
            </Labeled>
          </div>
          {/* 許可日と期限日から出した在留期間。空欄なら自動で入り、違う値を入れたときは知らせる */}
          {(autoPeriod || spanText) && (
            <p className="-mt-1 text-[11px] leading-relaxed text-muted">
              許可日と期限日から自動計算:
              {autoPeriod && <span className="ml-1 font-bold text-brand">在留期間 {autoPeriod}</span>}
              {spanText && <span className="ml-1">（許可日から期限日まで {spanText}）</span>}
              {autoPeriod && grantResidencePeriod.trim() && grantResidencePeriod.trim() !== autoPeriod && (
                <span className="ml-1 font-bold text-seal">
                  入力してある「{grantResidencePeriod}」と違います。このまま保存すると手入力の訂正として「{grantResidencePeriod.trim()}」を出します
                </span>
              )}
              {!autoPeriod && form.grantedPermitDate && form.grantedExpiryDate && (
                <span className="ml-1">
                  更新許可は期限日を前の満了日から数えるため、在留期間を自動では決められません。
                  在留期間の欄の「候補」から選ぶか、直接入れてください
                </span>
              )}
            </p>
          )}
          <p className="-mt-1 text-[11px] text-muted">
            在留カード番号・許可日・期限日・在留資格・在留期間・在留期間の注意事項は、「許可情報を保存」で外国人詳細の在留カードの内容にも反映されます。
            在留資格が特定技能2号（移行準備の特定活動を含む）なら、支援区分は自動で「支援対象外」になります（支援委託は許可日の前日で終了。それまでの月は名簿に載ります）。
          </p>

          {/* 許可後の住所変更（在留カードの住所が今の登録と違うとき） */}
          {app.workerId && (
            <div className="rounded-xl border border-border bg-background p-3">
              <p className="mb-1 flex items-center gap-1.5 text-sm font-bold text-muted">
                <MapPin size={14} />
                住所（在留カードの記載と違うとき）
              </p>
              <p className="mb-2 text-xs">
                今の登録：
                <span className="font-bold">{currentAddress || "未登録"}</span>
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="flex flex-1 flex-col gap-1">
                  <span className="text-[11px] font-bold text-muted">新しい住所</span>
                  <input
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    placeholder="例：熊本県八代市◯◯町1-2-3 ◯◯アパート101"
                    className={INPUT_CLASS}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-muted">転入日（住所歴に残ります）</span>
                  <input
                    type="date"
                    value={movedOnValue}
                    onChange={(e) => setMovedOn(e.target.value)}
                    className={`${INPUT_CLASS} sm:w-44`}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void saveAddress()}
                  disabled={addressSaving || !newAddress.trim()}
                  className="min-h-[44px] shrink-0 rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-50"
                >
                  {addressSaving ? "保存中…" : addressSaved ? "更新しました" : "住所を更新"}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-muted">
                住所歴に「転入」として残り、外国人情報の住所も新しい住所になります。
                転入日は在留許可日を初期表示しています（違うときは直してください）。
              </p>
            </div>
          )}

          {/* 在留カード画像・指定書画像。外国人詳細の在留カード・指定書と紐づいている */}
          <div className="space-y-4">
            <p className="text-[11px] leading-relaxed text-muted">
              ここで登録した画像は、外国人詳細の「在留カード・指定書」にも出ます。
              外国人詳細で登録した画像（この許可のあとに登録した分）もここに出て、どちらで削除しても両方から消えます。
            </p>
            <FileGroup
              label="在留カード画像（複数枚可）"
              files={files.filter((f) => f.kind === "在留カード")}
              uploading={uploading === "在留カード"}
              multiple
              onSelect={(list) => onUpload("在留カード", list)}
              onDelete={onDeleteFile}
            />
            <FileGroup
              label="在留カード等読取アプリケーションで照合結果（複数枚可）"
              files={files.filter((f) => f.kind === "照合結果")}
              uploading={uploading === "照合結果"}
              multiple
              onSelect={(list) => onUpload("照合結果", list)}
              onDelete={onDeleteFile}
            />
            <FileGroup
              label="指定書画像（複数枚可）"
              files={files.filter((f) => f.kind === "指定書")}
              uploading={uploading === "指定書"}
              multiple
              onSelect={(list) => onUpload("指定書", list)}
              onDelete={onDeleteFile}
            />
          </div>

          {/* 許可情報の保存（画像の下に配置） */}
          {/* 押すとすぐには保存せず、在留カード情報の最終確認を出す（「この内容で登録する」で保存） */}
          <Button fullWidth onClick={() => setConfirmOpen(true)} disabled={saving} icon={saved ? <Check size={17} /> : undefined}>
            {saving ? "保存中…" : saved ? "保存しました（外国人情報も更新）" : "許可情報を保存"}
          </Button>
          {confirmOpen && (
            <ResidenceCardConfirmDialog
              data={{
                name: workerNow?.name || app.workerName || app.name,
                birth: workerNow?.birth ?? null,
                gender: workerNow?.gender ?? "",
                nationality: workerNow?.nationality ?? "",
                address: workerNow?.address ?? "",
                residenceStatus: grantResidenceStatus,
                expiryDate: form.grantedExpiryDate,
                cardNo: form.grantedCardNo,
                period: periodValue,
                permitDate: form.grantedPermitDate,
                applicationContent: app.applicationContent,
                periodNote: grantPeriodNote.trim(),
              }}
              busy={saving}
              onBack={() => setConfirmOpen(false)}
              onConfirm={() => void saveGrantInfo()}
            />
          )}
          {/* 保存した内容（在留カード番号・許可日・期限・在留資格）で、現在の所属機関での個人票を印刷する。
              社内用（Messenger の QR あり）。別タブで開く */}
          {app.workerId && (
            <div className="rounded-xl border border-border bg-background p-3">
              <Link
                href={workerSheetPrintHref(app.workerId)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-brand px-4 text-sm font-bold text-brand hover:bg-brand/5"
              >
                <Printer size={16} />
                外国人の個人票（社内用QRあり）を印刷
              </Link>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                {workerNow?.orgName ? `現在の所属機関「${workerNow.orgName}」で、` : "現在の所属機関で、"}
                保存した在留カードの内容を使って A4 の個人票を出します。まだ保存していない内容は反映されないので、先に「許可情報を保存」を押してください。
              </p>
            </div>
          )}

          {/* 許可のLINE報告文（所属機関名＋御中/様） */}
          <div className="border-t border-border pt-4">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-bold text-muted">LINE報告文（許可）</h4>
              <div className="flex rounded-lg border border-border p-0.5">
                {ORG_HONORIFICS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHonorific(h)}
                    className={`rounded-md px-3 py-1 text-xs font-bold ${
                      honorific === h ? "bg-brand text-brand-foreground" : "text-muted"
                    }`}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
            <pre className="whitespace-pre-wrap rounded-xl bg-background p-3.5 text-sm leading-relaxed">
              {reportText}
            </pre>
            <Button
              variant="secondary"
              fullWidth
              className="mt-3"
              icon={copied ? <Check size={17} /> : <Copy size={17} />}
              onClick={copyReport}
            >
              {copied ? "コピーしました" : "報告文をコピー"}
            </Button>
          </div>

          {/* 雇用開始日・在留資格（特定技能1号で生活オリエンテーション自動登録）。
              元の登録内容を自動表示し、同じ所属機関の資格変更なら雇用開始日の入力を省く */}
          <div className="rounded-xl border border-border p-3">
            <p className="mb-2 text-sm font-bold">雇用開始日・在留資格</p>
            {visaSaved && (
              <p className="mb-2 rounded-lg bg-brand/10 px-3 py-2 text-sm text-brand">{visaSaved}</p>
            )}

            {/* いまの登録内容（元の在留カードの資格・所属機関・そのときの雇用開始日） */}
            {workerNow && (
              <dl className="mb-3 grid grid-cols-1 gap-x-3 gap-y-2 rounded-xl bg-background p-3 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-bold text-muted">元の在留資格</dt>
                  <dd className="font-bold">{workerNow.residence_status || "未登録"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-muted">現在の所属機関</dt>
                  <dd className="font-bold">{workerNow.orgName || "未所属"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-bold text-muted">そのときの雇用開始日</dt>
                  <dd className="font-bold tabular-nums">
                    {existingStart || workerNow.employment_start_on || "未登録"}
                  </dd>
                </div>
              </dl>
            )}

            {/* どう操作すればよいかの案内（同じ所属機関の資格変更かどうかで変わる） */}
            {sameOrgChange ? (
              <div className="mb-3 rounded-xl bg-brand/10 p-3 text-sm leading-relaxed">
                <p className="font-bold text-brand">
                  同じ所属機関（{app.organizationName || workerNow?.orgName}）での資格変更です。
                  雇用開始日の入力は不要です（{existingStart} で登録済み）。
                </p>
                <p className="mt-1">
                  下の在留資格で「{ORIENTATION_TARGET_VISA}」を選んで保存するだけで、
                  生活オリエンテーションの予定日は特定技能としての在留許可日
                  {form.grantedPermitDate || app.grantedPermitDate ? (
                    <>
                      （{form.grantedPermitDate || app.grantedPermitDate}）から2週間後の日曜（
                      <span className="font-bold tabular-nums">
                        {orientationDate(
                          orientationBaseDate(
                            existingStart,
                            form.grantedPermitDate || app.grantedPermitDate,
                          ),
                        )}
                      </span>
                      ）に自動でなります。
                    </>
                  ) : (
                    <>から数えます。先に上の「在留許可日」を入れてください。</>
                  )}
                </p>
              </div>
            ) : (
              <p className="mb-3 rounded-xl bg-background p-3 text-sm leading-relaxed text-muted">
                これから雇用が始まる人は「雇用開始日（予定でも可）」を入れてください。
                「{ORIENTATION_TARGET_VISA}」を選んで保存すると、雇用開始日から2週間後の日曜を
                予定日として生活オリエンテーションに未実施で登録します。
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* 同じ所属機関の資格変更では雇用開始日は入力済みのため、入力欄を出さない */}
              {!sameOrgChange && (
                <Labeled label="雇用開始日（予定でも可）">
                  <input type="date" value={employmentStartOn} onChange={(e) => setEmploymentStartOn(e.target.value)} className={INPUT_CLASS} />
                </Labeled>
              )}
              <Labeled label="今回の許可の在留資格">
                <select value={visaAtGrant} onChange={(e) => setVisaAtGrant(e.target.value)} className={INPUT_CLASS}>
                  <option value="">選択してください</option>
                  {GRANT_VISA_OPTIONS.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </Labeled>
            </div>
            <p className="mt-1.5 text-xs text-muted">
              保存すると、外国人の「現在の在留資格」と所属機関別の雇用開始日も自動で更新されます。
            </p>
            <Button fullWidth className="mt-3" onClick={saveVisaEmployment} disabled={visaSaving}>
              {visaSaving ? "保存中…" : "雇用開始日・在留資格を保存"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold text-muted">{label}</span>
      {children}
    </label>
  );
}

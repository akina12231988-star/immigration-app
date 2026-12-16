"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileText, Link2, Loader2, MailPlus, Printer, Trash2, TriangleAlert, Upload } from "lucide-react";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { Card } from "@/components/ui/Card";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { createClient } from "@/lib/supabase/client";
import {
  getOnboardingRecord,
  listOnboardingDocs,
  listOnboardingFollowups,
} from "@/lib/supabase/queries/onboarding";
import {
  clearOnboardingDocFile,
  getOnboardingDocDownloadUrl,
  getOnboardingDocPreviewUrl,
  linkWorkerDocToOnboarding,
  saveOnboardingRosterDraft,
} from "@/app/(app)/onboarding/actions";
import { uploadOnboardingDoc } from "@/lib/onboarding-files";
import { downloadBlob, toPdfBlob } from "@/lib/onboarding-pdf";
import {
  GeneratedDocPreviewModal,
  useGeneratedDocPreview,
} from "@/components/workers/GeneratedDocPreview";
import { isPrepDocKey } from "@/lib/application-prep";
import {
  DOC_REFERENCE_LINKS,
  isGensenYearKey,
  isPendingDocAlert,
  isPendingDocOverdue,
  isWorkerCertKey,
  HEALTH_CHECK_DOC_KEY,
  LINKABLE_DOC_KINDS,
  onboardingDocDefs,
  WORKER_DETAIL_DOC_KEYS,
  type OnboardingDocDef,
} from "@/lib/onboarding";
import { isBankTransferPay, isCashPay } from "@/lib/pay-proof";
import { HANDOVER_METHODS } from "@/lib/organization-intake";
import { isPaperHandover } from "@/lib/onboarding-index";
import { updateOrganization } from "@/lib/supabase/queries/organizations";
import { dbErrorMessage } from "@/lib/errors";
import { koyoFileName, needsKoyoJokyoForm } from "@/lib/koyo-jokyo";
import { downloadContractOrgForm } from "@/lib/contract-org-form";
import { todayStr } from "@/lib/ssw/calc";
import { FUYO_FORM_YEARS, defaultFuyoFormYear, fuyoFormYear } from "@/lib/fuyo-form-years";
import { missingRequestDocKeys } from "@/lib/onboarding-request-text";
import { OnboardingRequestTextPanel } from "@/components/workers/OnboardingRequestTextPanel";
import type {
  OnboardingDocumentRow,
  OnboardingFollowupRow,
  OnboardingRecordRow,
  Organization,
  OrganizationIntake,
} from "@/types/db";

// 入社書類メールで使うデータの管理。書類ごとに保存・差し替え・削除ができ、
// 在留カード・指定書は登録済みのものから紐付け（複製）できる。
// チェックで選んだファイルは画像もPDFに変換し「番号＋添付データ名＋外国人の氏名.pdf」でダウンロードできる。
export function OnboardingDocuments({
  workerId,
  canEdit = false,
  myNumber: myNumberProp,
  payMethod: payMethodProp = "",
  koyoCovered: koyoCoveredProp = "",
  org = null,
  contractOrgNotNeeded = false,
  nationality = null,
  workerName = "",
  askMissingDocs = false,
}: {
  workerId: string;
  canEdit?: boolean;
  // 個人番号（外国人詳細から渡す）。渡されていれば、詳細で登録・修正した内容がすぐ反映される
  myNumber?: string;
  // 現在の所属機関の給与支払い方法（通貨払いなら報酬支払証明書の印刷が要る）
  payMethod?: string;
  // 現在の所属機関が雇用保険の適用事業所か（いいえなら外国人雇用状況届出書が要る）
  koyoCovered?: string;
  // 現在の所属機関（会社に渡す外国人資料のやりとり方法を見出しの横に出し、未登録ならその場で決める）
  org?: Organization | null;
  // 特定技能1号の更新許可なので、契約機関に関する届出（参考様式1の5）が要らない
  contractOrgNotNeeded?: boolean;
  // 本人へ送ってもらう書類の依頼文（日本語＋母国語）用。国籍から母国語を決め、氏名を文面に入れる
  nationality?: string | null;
  workerName?: string;
  // 在留資格変更の申請をした人（申請のあと、まだ無い書類を本人へ必ず尋ねる）
  askMissingDocs?: boolean;
}) {
  const [record, setRecord] = useState<OnboardingRecordRow | null>(null);
  const [docs, setDocs] = useState<OnboardingDocumentRow[]>([]);
  const [followups, setFollowups] = useState<OnboardingFollowupRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 個人番号（マイナンバー）。扶養控除等申告書・労働者名簿はこれが無いと作れない。
  // 外国人詳細から渡されていればそれを使い（登録・修正がすぐ反映される）、
  // 渡されていないときだけ自分で読む
  const [loadedMyNumber, setLoadedMyNumber] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  // 扶養控除等申告書を何年分の様式で作るか（既定は今年の分。年末に翌年分を作るときに選び直す）
  const [fuyoYear, setFuyoYear] = useState<number>(() => defaultFuyoFormYear(todayStr()).year);
  // 外国人雇用状況届出書（様式第3号）の作成中
  const [koyoBusy, setKoyoBusy] = useState(false);
  const [contractBusy, setContractBusy] = useState(false);
  // 所属機関の申込書の項目のうち、入社書類に関わるもの（会社に渡す外国人資料のやりとり方法・
  // 雇用保険の適用事業所か・給与支払い方法）。未登録ならここで決めて所属機関に保存し、
  // 画面を読み直すまでは決めた値を優先して出す
  const [savedIntake, setSavedIntake] = useState<Partial<OrganizationIntake>>({});
  const [intakeSaving, setIntakeSaving] = useState<keyof OrganizationIntake | null>(null);
  const handoverMethod = savedIntake.handover_method ?? org?.intake?.handover_method ?? "";
  const payMethod = savedIntake.pay_method ?? payMethodProp;
  const koyoCovered = savedIntake.koyo_covered ?? koyoCoveredProp;
  // 作成した書類のプレビュー（内容を見てから添付する。労働者名簿はその場で直せる）
  const gen = useGeneratedDocPreview(workerId, setError);
  const myNumber = myNumberProp !== undefined ? myNumberProp : loadedMyNumber;

  const uploadDefRef = useRef<OnboardingDocDef | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = () => {
    const supabase = createClient();
    return Promise.all([
      getOnboardingRecord(supabase, workerId),
      listOnboardingDocs(supabase, workerId),
      // onboarding_followups 未作成でも表示できるように握りつぶす
      listOnboardingFollowups(supabase, workerId).catch(() => []),
    ])
      .then(([r, d, fus]) => {
        setRecord(r);
        setDocs(d);
        setFollowups(fus);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    void load();
    // 個人番号の有無だけ見る（未入力なら作成ボタンを押せないようにする）。
    // 外国人詳細から渡されているときは読まない
    if (myNumberProp === undefined) {
      void createClient()
        .from("workers")
        .select("my_number")
        .eq("id", workerId)
        .maybeSingle()
        .then(({ data, error: err }) => {
          // 読み込めなかったときは作成を止めない（保存時にサーバー側でも同じ確認をする）
          if (err || !data) return;
          const w = data as { my_number: string | null };
          setLoadedMyNumber(w.my_number ?? "");
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerId]);

  const today = todayStr();
  const managedDefs = onboardingDocDefs(today).filter((d) =>
    (WORKER_DETAIL_DOC_KEYS as readonly string[]).includes(d.key),
  );
  // 健康診断・源泉徴収票（令和年別）・外国人書類（cert_*）・申請準備（prep_*）は
  // それぞれ専用セクションで扱うため、この一覧からは除く
  const isDedicated = (key: string) =>
    key === HEALTH_CHECK_DOC_KEY ||
    isGensenYearKey(key) ||
    isWorkerCertKey(key) ||
    isPrepDocKey(key);
  const emailDocs = docs.filter((d) => !isDedicated(d.doc_key));
  const docByKey = new Map(emailDocs.map((d) => [d.doc_key, d]));
  const files = emailDocs.filter((d) => d.storage_path);
  const pending = emailDocs.filter((d) => isPendingDocAlert(d));

  // 職員は常に管理行を表示。閲覧者はファイルがあるときだけ表示する。
  const hasAny = record !== null || files.length > 0;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const downloadSelected = async () => {
    if (selected.size === 0) return;
    setDownloading(true);
    setError(null);
    try {
      for (const doc of files.filter((f) => selected.has(f.id))) {
        const res = await getOnboardingDocDownloadUrl(doc.id);
        if (!res.ok) throw new Error(`${doc.label}: ${res.message}`);
        // バイト列を取得し、画像も含めてPDF化してから「氏名_書類名.pdf」で保存する
        const bytes = await fetch(res.url).then((r) => r.arrayBuffer());
        const { blob, converted } = await toPdfBlob(bytes, res.mimeType);
        downloadBlob(blob, converted ? res.pdfName : res.fileName);
        // 連続ダウンロードがブラウザにブロックされないよう少し間隔をあける
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "ダウンロードに失敗しました");
    } finally {
      setDownloading(false);
    }
  };

  const openPreview = async (docId: string) => {
    const res = await getOnboardingDocPreviewUrl(docId);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    window.open(res.url, "_blank", "noopener,noreferrer");
  };

  const startUpload = (def: OnboardingDocDef) => {
    uploadDefRef.current = def;
    fileInputRef.current?.click();
  };

  // ボタンからの選択・ドラッグ&ドロップの共通のアップロード処理
  const upload = async (def: OnboardingDocDef, file: File | undefined) => {
    if (!file) return;
    setBusyKey(def.key);
    setError(null);
    try {
      await uploadOnboardingDoc(workerId, def, file);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "アップロードに失敗しました");
    } finally {
      setBusyKey(null);
    }
  };

  // アプリで作れる書類（扶養控除等申告書・労働者名簿）。
  // 登録済みの内容からPDFを作り、ダウンロードせずにそのまま添付データとして保存する
  const GENERATABLE: Record<string, string> = {
    fuyokojo: "扶養控除等申告書",
    meibo: "労働者名簿",
  };
  // 個人番号が未入力のまま作る書類か（扶養控除等申告書・労働者名簿）。
  // 空欄のまま発行して、あとから本人に記入してもらう運用もあるため、作成は止めない
  const needsMyNumber = (key: string) => !!GENERATABLE[key] && myNumber !== null && !myNumber.trim();
  // 口座振込の会社は通帳の見開き（振込先）が要る。未登録のあいだ、その行に知らせを出す
  const needsBankbook = (key: string, hasFile: boolean) =>
    key === "tsuchou" && isBankTransferPay(payMethod) && !hasFile;

  // 「作成」を押したら、まず作った書類をプレビューで見せる。
  // 内容を確かめてから「添付する」を押したときに保存する。
  // 労働者名簿は、プレビューの中で中身を直して作り直せる
  const createAndPreview = async (def: OnboardingDocDef) => {
    const label = GENERATABLE[def.key];
    if (!label) return;
    setError(null);
    await gen.create(def, label, def.key === "fuyokojo" ? { year: fuyoYear } : {});
  };

  // プレビューの内容でよければ添付する。
  // 労働者名簿は、直した内容を労働者名簿の画面にも保存して中身をそろえる
  const attachPreview = async () => {
    const preview = gen.preview;
    if (!preview) return;
    setAttaching(true);
    setError(null);
    try {
      // 欄を直したあと作り直していなければ、直した内容で作り直してから添付する
      const file = await gen.freshFile();
      if (!file) return;
      await uploadOnboardingDoc(workerId, preview.def, file);
      if (gen.rosterDraft) {
        const saved = await saveOnboardingRosterDraft(workerId, gen.rosterDraft);
        // 添付そのものは終わっているため、名簿の保存だけ失敗したときは知らせるだけにする
        if (!saved.ok) setError(`添付しましたが労働者名簿の保存に失敗しました: ${saved.message}`);
      }
      await load();
      gen.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${preview.label}の添付に失敗しました`);
    } finally {
      setAttaching(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    const def = uploadDefRef.current;
    if (def) await upload(def, file);
  };

  const linkDoc = async (def: OnboardingDocDef) => {
    setBusyKey(def.key);
    setError(null);
    try {
      const res = await linkWorkerDocToOnboarding(workerId, def.key, def.label, def.num);
      if (!res.ok) throw new Error(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "紐付けに失敗しました");
    } finally {
      setBusyKey(null);
    }
  };

  const deleteDoc = async (def: OnboardingDocDef, fileName: string) => {
    if (!window.confirm(`「${def.label}」の添付データ（${fileName}）を削除します。よろしいですか？`)) {
      return;
    }
    setBusyKey(def.key);
    setError(null);
    try {
      const res = await clearOnboardingDocFile(workerId, def.key);
      if (!res.ok) throw new Error(res.message);
      setSelected((prev) => {
        const row = docByKey.get(def.key);
        if (!row) return prev;
        const next = new Set(prev);
        next.delete(row.id);
        return next;
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "削除に失敗しました");
    } finally {
      setBusyKey(null);
    }
  };

  // 所属機関の申込書の項目を1つ保存する。
  // intake は1つのまとまり（jsonb）なので、他の項目を消さないように混ぜて保存する
  const saveIntake = async (
    key: "handover_method" | "koyo_covered" | "pay_method",
    value: string,
  ) => {
    if (!org) return;
    setIntakeSaving(key);
    setError(null);
    try {
      await updateOrganization(createClient(), org.id, {
        intake: { ...(org.intake ?? {}), ...savedIntake, [key]: value },
      });
      setSavedIntake((prev) => ({ ...prev, [key]: value }));
    } catch (err) {
      setError(dbErrorMessage(err, "0043_organization_intake.sql", "所属機関の情報の保存に失敗しました"));
    } finally {
      setIntakeSaving(null);
    }
  };

  // 外国人雇用状況届出書（様式第3号）を作ってダウンロードする。
  // 雇入れの届出として使うので、標題の「離職」には取り消し線が入る
  // 契約機関に関する届出（参考様式1の5・新たな契約の締結）のExcelを作る（本人の署名が要る）
  const createContractOrgForm = async () => {
    setContractBusy(true);
    setError(null);
    try {
      await downloadContractOrgForm({ workerId });
    } catch (err) {
      setError(err instanceof Error ? err.message : "作成に失敗しました");
    } finally {
      setContractBusy(false);
    }
  };

  const createKoyoJokyo = async () => {
    setKoyoBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/koyo-jokyo-form", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workerId }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "様式の生成に失敗しました");
      }
      const header = res.headers.get("x-file-name");
      const name = header ? decodeURIComponent(header) : `${koyoFileName("")}.docx`;
      downloadBlob(await res.blob(), name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "様式の生成に失敗しました");
    } finally {
      setKoyoBusy(false);
    }
  };

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-sm font-bold text-muted">入社書類（メール添付データ）</h2>
          {/* 所属機関名と、会社に渡す外国人資料のやりとり方法（紙で渡す／mailで送る）。
              未登録ならここで選んで所属機関に保存できる */}
          {org && (
            <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold">{org.name}</span>
              {handoverMethod ? (
                <span
                  className={`rounded-full px-2 py-0.5 font-bold ${
                    isPaperHandover(handoverMethod)
                      ? "bg-status-notice-bg text-status-notice-fg"
                      : "bg-brand/10 text-brand"
                  }`}
                >
                  {handoverMethod}
                </span>
              ) : (
                <IntakePicker
                  label="資料のやりとり方法"
                  options={[...HANDOVER_METHODS]}
                  canEdit={canEdit}
                  saving={intakeSaving === "handover_method"}
                  onPick={(v) => void saveIntake("handover_method", v)}
                />
              )}
              {/* 雇用保険の適用事業所か・給与支払い方法は、入社書類の知らせ（外国人雇用状況届出書・
                  報酬支払証明書・通帳の見開き）の元になるので、未登録ならここで決められる */}
              {!koyoCovered && (
                <IntakePicker
                  label="雇用保険の適用事業所か"
                  options={["はい", "いいえ"]}
                  canEdit={canEdit}
                  saving={intakeSaving === "koyo_covered"}
                  onPick={(v) => void saveIntake("koyo_covered", v)}
                />
              )}
              {!payMethod && (
                <IntakePicker
                  label="給与支払い方法"
                  options={["通貨払い", "口座振込"]}
                  canEdit={canEdit}
                  saving={intakeSaving === "pay_method"}
                  onPick={(v) => void saveIntake("pay_method", v)}
                />
              )}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {/* 許可後は個人票を必ず印刷して会社のファイルに挟む運用のため、ここからも開ける */}
          <Link
            href={`/workers/print?worker=${workerId}`}
            className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-brand"
          >
            <Printer size={13} />
            個人票を印刷
          </Link>
          {/* 紙で渡す会社は、資料の束に付ける目次をA4縦で印刷できる */}
          {org && isPaperHandover(handoverMethod) && (
            <Link
              href={`/workers/${workerId}/onboarding-index`}
              className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-brand"
            >
              <Printer size={13} />
              目次を印刷（A4縦）
            </Link>
          )}
          <Link
            href={`/onboarding?worker=${workerId}`}
            className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-brand"
          >
            <MailPlus size={13} />
            入社書類メール
          </Link>
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-3 rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
          {error}
        </p>
      )}

      {!canEdit && !hasAny ? (
        <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">
          まだ登録がありません。「入社書類メール」から書類のアップロードとメール作成ができます。
        </p>
      ) : (
        <div className="space-y-3">
          {/* 通貨払い（現金手渡し）の会社は、報酬支払証明書を印刷して渡す必要がある */}
          {isCashPay(payMethod) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-seal/40 bg-seal/10 px-3 py-2.5">
              <p className="flex items-start gap-1.5 text-xs font-bold leading-relaxed text-seal">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                通貨払いのため印刷必要（報酬支払証明書・参考様式第５－７号）
              </p>
              <Link
                href={`/workers/${workerId}/pay-proof`}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-brand"
              >
                <Printer size={13} />
                作成
              </Link>
            </div>
          )}

          {/* 口座振込の会社は、振込先として通帳の見開きが要る（登録されるまで知らせる） */}
          {isBankTransferPay(payMethod) && !docByKey.get("tsuchou")?.storage_path && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-seal/40 bg-seal/10 px-3 py-2.5">
              <p className="flex items-start gap-1.5 text-xs font-bold leading-relaxed text-seal">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                給与：口座振込！ 通帳の見開き（振込先）を入社書類に添付してください
              </p>
            </div>
          )}

          {/* 雇用保険の適用事業所でない会社は、外国人雇用状況届出書（様式第3号）が要る */}
          {needsKoyoJokyoForm(koyoCovered) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-seal/40 bg-seal/10 px-3 py-2.5">
              <p className="flex items-start gap-1.5 text-xs font-bold leading-relaxed text-seal">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                外国人雇用状況届出書（様式第3号）… 作成必要（雇用保険の適用事業所ではありません）
              </p>
              <button
                type="button"
                onClick={() => void createKoyoJokyo()}
                disabled={koyoBusy}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-brand disabled:opacity-50"
              >
                {koyoBusy ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                {koyoBusy ? "作成中…" : "作成"}
              </button>
            </div>
          )}

          {/* 本人の署名が要る書類: 契約機関に関する届出（申請詳細と同じExcelを作る）。
              特定技能1号の更新許可は所属機関が変わらないので要らない */}
          {contractOrgNotNeeded ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-status-approved-fg/30 bg-status-approved-bg px-3 py-2.5">
              <p className="flex items-start gap-1.5 text-xs font-bold leading-relaxed text-status-approved-fg">
                <TriangleAlert size={13} className="mt-0.5 shrink-0" />
                契約機関に関する届出（参考様式1の5・新たな契約の締結）… 特定技能1号の更新許可なので必要ありません
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-muted">外国人本人の署名が必要な書類</p>
                <p className="text-xs font-bold leading-relaxed">
                  契約機関に関する届出（参考様式1の5・新たな契約の締結）
                </p>
              </div>
              <button
                type="button"
                onClick={() => void createContractOrgForm()}
                disabled={contractBusy}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-bold text-brand disabled:opacity-50"
              >
                {contractBusy ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
                {contractBusy ? "作成中…" : "作成"}
              </button>
            </div>
          )}

          {/* 後送のまま未受領の書類 */}
          {pending.length > 0 && (
            <div className="rounded-xl border border-status-notice-fg/40 bg-status-notice-bg/40 px-3 py-2.5">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-status-notice-fg">
                <TriangleAlert size={13} />
                後送待ち {pending.length}件
              </p>
              <ul className="space-y-0.5 text-xs">
                {pending.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{d.label}</span>
                    <span
                      className={`shrink-0 tabular-nums ${
                        isPendingDocOverdue(d.due_on, today) ? "font-bold text-seal" : "text-muted"
                      }`}
                    >
                      {d.due_on ? `期日 ${d.due_on}` : "期日未設定"}
                      {isPendingDocOverdue(d.due_on, today) && "（超過）"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* 在留資格変更の申請をしたあと、本人から送ってもらう書類でまだ無いものを日本語＋母国語で頼む文面 */}
          {canEdit && askMissingDocs && (
            <OnboardingRequestTextPanel
              missingKeys={missingRequestDocKeys((k) => !!docByKey.get(k)?.storage_path)}
              nationality={nationality}
              name={workerName}
            />
          )}

          {/* 書類ごとの管理（保存・差し替え・削除・紐付け） */}
          {canEdit ? (
            <div className="overflow-hidden rounded-xl border border-border">
              {managedDefs.map((def) => {
                const row = docByKey.get(def.key);
                const hasFile = !!row?.storage_path;
                const isLinkable = def.key in LINKABLE_DOC_KINDS;
                const busy = busyKey === def.key || gen.creatingKey === def.key;
                return (
                  <FileDropArea
                    key={def.key}
                    onFiles={(files) => void upload(def, files[0])}
                    disabled={!canEdit || busy}
                    className="flex items-center gap-2.5 border-b border-border bg-background px-3 py-2.5 text-sm last:border-b-0"
                  >
                    {hasFile && row ? (
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        onChange={() => toggle(row.id)}
                        aria-label={`${def.label}を選択`}
                        className="h-4 w-4 shrink-0"
                      />
                    ) : (
                      <span className="h-4 w-4 shrink-0" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{def.label}</span>
                      {DOC_REFERENCE_LINKS[def.key] && (
                        <a
                          href={DOC_REFERENCE_LINKS[def.key]}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-[11px] font-bold text-brand hover:underline"
                        >
                          <ExternalLink size={11} />
                          国税庁の様式ページ
                        </a>
                      )}
                      {hasFile ? (
                        <AttachedFileButton
                          fileName={row!.file_name}
                          onOpen={() => openPreview(row!.id)}
                          className="mt-0.5"
                        />
                      ) : (
                        <span className="block truncate text-[11px] text-muted">未登録</span>
                      )}
                      {needsBankbook(def.key, hasFile) && (
                        <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-seal/10 px-2 py-0.5 text-[11px] font-bold text-seal">
                          <TriangleAlert size={12} />
                          給与：口座振込！ 通帳の見開きを添付してください
                        </span>
                      )}
                      {needsMyNumber(def.key) && (
                        <span className="block text-[11px] font-bold text-status-notice-fg">
                          個人番号が未入力です。空欄のまま作成して、あとから本人に記入してもらうこともできます
                        </span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      {busy ? (
                        <Loader2 size={15} className="animate-spin text-muted" />
                      ) : (
                        <>
                          {/* 扶養控除等申告書は、何年分の様式で作るかを選んでから作る */}
                          {def.key === "fuyokojo" && (
                            <select
                              value={fuyoYear}
                              onChange={(e) => setFuyoYear(Number(e.target.value))}
                              aria-label="扶養控除等申告書を何年分で作るか"
                              title="何年分の様式で作るか"
                              className="min-h-[32px] rounded-lg border border-border bg-background px-1.5 text-[11px] font-bold"
                            >
                              {FUYO_FORM_YEARS.map((f) => (
                                <option key={f.year} value={f.year}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {GENERATABLE[def.key] && (
                            <IconButton
                              label={
                                (def.key === "fuyokojo" ? `${GENERATABLE[def.key]}（${fuyoFormYear(fuyoYear)?.label ?? ""}）` : GENERATABLE[def.key]) +
                                (needsMyNumber(def.key) ? "を作成（個人番号は空欄）" : "を作成して添付")
                              }
                              onClick={() => void createAndPreview(def)}
                            >
                              <FileText size={13} />
                              {hasFile ? "作り直す" : "作成"}
                            </IconButton>
                          )}
                          {isLinkable ? (
                            <IconButton label={hasFile ? "紐付け直す" : "登録済みから紐付け"} onClick={() => linkDoc(def)}>
                              <Link2 size={13} />
                              {hasFile ? "紐付け直す" : "紐付け"}
                            </IconButton>
                          ) : (
                            <IconButton label={hasFile ? "差し替え" : "アップロード"} onClick={() => startUpload(def)}>
                              <Upload size={13} />
                              {hasFile ? "差し替え" : "追加"}
                            </IconButton>
                          )}
                          {hasFile && (
                            <IconButton label="削除" tone="danger" onClick={() => deleteDoc(def, row!.file_name)}>
                              <Trash2 size={13} />
                            </IconButton>
                          )}
                        </>
                      )}
                    </div>
                  </FileDropArea>
                );
              })}
            </div>
          ) : files.length === 0 ? (
            <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">
              アップロード済みのファイルはまだありません。
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              {files.map((d) => (
                <label
                  key={d.id}
                  className="flex items-center gap-2.5 border-b border-border bg-background px-3 py-2.5 text-sm last:border-b-0"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(d.id)}
                    onChange={() => toggle(d.id)}
                    className="h-4 w-4 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{d.label}</span>
                    <AttachedFileButton
                      fileName={d.file_name}
                      onOpen={() => void openPreview(d.id)}
                      className="mt-0.5"
                    />
                  </span>
                </label>
              ))}
            </div>
          )}

          {/* 選択ダウンロード */}
          {files.length > 0 && (
            <>
              <button
                type="button"
                onClick={downloadSelected}
                disabled={selected.size === 0 || downloading}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-brand-foreground disabled:opacity-40"
              >
                {downloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                選択したデータをダウンロード（{selected.size}件）
              </button>
              <p className="text-[11px] text-muted">
                画像もPDFに変換し、ファイル名は「番号＋添付データ名＋外国人の氏名.pdf」で保存されます。
              </p>
            </>
          )}

          {/* 訂正・追送の履歴（入社書類メールの訂正・追送モードで記録したもの） */}
          {followups.length > 0 && (
            <div className="rounded-xl border border-border bg-background px-3 py-2.5">
              <p className="mb-1 text-xs font-bold text-muted">訂正・追送の履歴（{followups.length}件）</p>
              <ul className="space-y-1 text-[11px] leading-relaxed">
                {followups.map((f) => (
                  <li key={f.id}>
                    <span className="font-bold tabular-nums">{f.sent_on ?? "日付未設定"}</span>
                    {f.reason && <span className="ml-1.5">{f.reason}</span>}
                    <span className="block text-muted">
                      {(f.docs ?? [])
                        .map((d) => `${d.label}（${d.kind}）`)
                        .join(" ・ ")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Gmailリンク */}
          {record?.gmail_link && (
            <a
              href={record.gmail_link}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-xs font-bold text-brand"
            >
              <ExternalLink size={13} />
              最初に送ったメールをGmailで開く
              {record.mail_sent_on && (
                <span className="font-medium text-muted">（送信日 {record.mail_sent_on}）</span>
              )}
            </a>
          )}
        </div>
      )}

      {/* 差し替え・アップロード用の隠しファイル入力（画像・PDF） */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {/* 作成した書類のプレビュー。中身を見てから「添付する」で保存する */}
      {gen.preview && (
        <GeneratedDocPreviewModal
          preview={gen.preview}
          rosterDraft={gen.rosterDraft}
          onDraftChange={gen.setRosterDraft}
          onRebuild={() => void gen.rebuild()}
          rebuilding={gen.rebuilding}
          dirty={gen.dirty}
          onSaveDraft={() => void gen.saveDraft()}
          savingDraft={gen.savingDraft}
          draftSavedAt={gen.draftSavedAt}
          onAttach={() => void attachPreview()}
          attaching={attaching}
          onClose={gen.close}
          myNumberBlank={needsMyNumber(gen.preview.def.key)}
        />
      )}
    </Card>
  );
}

function IconButton({
  label,
  onClick,
  tone = "default",
  disabled = false,
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-bold disabled:opacity-50 ${
        tone === "danger" ? "text-seal" : "text-brand"
      }`}
    >
      {children}
    </button>
  );
}

// 所属機関の未登録の項目を、その場で選んで保存する小さな選択欄。
// 見られるだけの人には「未登録」とだけ出す
function IntakePicker({
  label,
  options,
  canEdit,
  saving,
  onPick,
}: {
  label: string;
  options: string[];
  canEdit: boolean;
  saving: boolean;
  onPick: (value: string) => void;
}) {
  if (!canEdit) return <span className="text-seal">{label} 未登録</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <select
        value=""
        disabled={saving}
        onChange={(e) => {
          if (e.target.value) onPick(e.target.value);
        }}
        aria-label={label}
        className="min-h-[28px] rounded-lg border border-seal/40 bg-seal/5 px-1.5 text-[11px] font-bold text-seal disabled:opacity-50"
      >
        <option value="">{label}を選ぶ（未登録）</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {saving && <Loader2 size={12} className="animate-spin text-muted" />}
    </span>
  );
}

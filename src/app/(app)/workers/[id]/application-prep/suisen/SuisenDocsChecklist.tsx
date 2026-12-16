"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Circle, Copy, Loader2, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { listOnboardingDocs, upsertOnboardingDocStatuses } from "@/lib/supabase/queries/onboarding";
import { listWorkerPassportFiles, type WorkerPassportFileRow } from "@/lib/supabase/queries/worker-travels";
import { uploadOnboardingDoc } from "@/lib/onboarding-files";
import { clearOnboardingDocFile, getOnboardingDocPreviewUrl } from "@/app/(app)/onboarding/actions";
import { getPassportFilePreviewUrl } from "@/app/(app)/workers/passport-file-actions";
import { AttachedFileButton } from "@/components/ui/AttachedFileButton";
import { SuisenFormPanel } from "@/components/workers/SuisenFormPanel";
import {
  SUISEN_CASES,
  SUISEN_DOC_LISTS,
  suisenAutoFiles,
  suisenCaseOf,
  suisenDocKey,
  suisenDocsAvailable,
  suisenItemState,
  suisenManualOf,
  suisenOwnFiles,
  suisenPageKey,
  suisenProgress,
  type SuisenCase,
  type SuisenDocDef,
  type SuisenItemState,
  type SuisenManual,
} from "@/lib/suisen-docs";
import type { OnboardingDocumentRow } from "@/types/db";

const CASE_KEY = (workerId: string) => `suisen-docs-case:${workerId}`;

const STATE_STYLE: Record<SuisenItemState, string> = {
  添付済み: "bg-status-approved-bg text-status-approved-fg",
  用意した: "bg-status-approved-bg text-status-approved-fg",
  不要: "bg-muted/15 text-muted",
  まだ: "bg-seal/10 text-seal",
};

// 推薦状の発行に必要な書類の一覧。書類ごとにファイルを添付するか、紙で用意したもの・要らないものに印を付ける
export function SuisenDocsChecklist({
  workerId,
  nationality,
  residenceStatus,
  canEdit,
  backHref,
  orgId,
  orgName,
  todoNo,
}: {
  workerId: string;
  nationality: string;
  residenceStatus: string;
  canEdit: boolean;
  backHref: string;
  orgId: string | null;
  orgName: string;
  todoNo: string;
}) {
  const [docs, setDocs] = useState<OnboardingDocumentRow[] | null>(null);
  const [passports, setPassports] = useState<WorkerPassportFileRow[]>([]);
  const [caseSel, setCaseSel] = useState<SuisenCase | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const uploadFor = useRef<SuisenDocDef | null>(null);

  const load = async () => {
    try {
      setDocs(await listOnboardingDocs(createClient(), workerId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "添付を読み込めませんでした");
      setDocs([]);
    }
    // 出入国の記録のパスポート（0096 未適用なら空のまま）
    listWorkerPassportFiles(createClient(), workerId).then(setPassports).catch(() => undefined);
  };
  useEffect(() => {
    // 添付を読み込む（外部の保存場所と同期する）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    try {
      const saved = window.localStorage.getItem(CASE_KEY(workerId));
      // 前に選んだ一覧（技能実習・留学）を読み込むだけ
      if (saved === "技能実習" || saved === "留学") setCaseSel(saved);
    } catch {
      // 読めなければ在留資格から決めたまま
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerId]);

  const docCase = caseSel ?? suisenCaseOf(residenceStatus);
  const chooseCase = (c: SuisenCase) => {
    setCaseSel(c);
    try {
      window.localStorage.setItem(CASE_KEY(workerId), c);
    } catch {
      // 覚えておけなくても一覧は切り替わる
    }
  };
  const list = SUISEN_DOC_LISTS[docCase];
  const rows = docs ?? [];
  const progress = suisenProgress(list, rows, passports.length);

  async function openDoc(d: OnboardingDocumentRow) {
    if (d.external_url) {
      window.open(d.external_url, "_blank", "noopener,noreferrer");
      return;
    }
    const res = await getOnboardingDocPreviewUrl(d.id);
    if (!res.ok) return setError(res.message);
    window.open(res.url, "_blank", "noopener,noreferrer");
  }
  async function openPassport(id: string) {
    const res = await getPassportFilePreviewUrl(id);
    if (!res.ok) return setError(res.message);
    window.open(res.url, "_blank", "noopener,noreferrer");
  }

  // 選んだファイルを、空いている番号（1枚目・2枚目…）に1つずつ添付する
  async function onFiles(files: File[]) {
    const def = uploadFor.current;
    if (!def || files.length === 0) return;
    setBusy(def.id);
    setError(null);
    try {
      const used = new Set(rows.filter((d) => d.storage_path || d.external_url).map((d) => d.doc_key));
      let page = 1;
      for (const file of files) {
        while (used.has(suisenPageKey(def.id, page))) page++;
        const key = suisenPageKey(def.id, page);
        used.add(key);
        await uploadOnboardingDoc(workerId, { key, label: `推薦状の書類：${def.label}${page > 1 ? `（${page}枚目）` : ""}`, num: 0 }, file);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "添付に失敗しました");
    } finally {
      setBusy(null);
    }
  }

  async function removeFile(def: SuisenDocDef, d: OnboardingDocumentRow) {
    if (!window.confirm(`「${d.file_name || def.label}」の添付を外しますか？`)) return;
    setBusy(def.id);
    setError(null);
    try {
      const res = await clearOnboardingDocFile(workerId, d.doc_key);
      if (!res.ok) throw new Error(res.message);
      // 外したあとは後送・未入手のアラートに出さない
      await createClient()
        .from("onboarding_documents")
        .update({ status: "対象外", pending_since: null })
        .eq("worker_id", workerId)
        .eq("doc_key", d.doc_key);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "添付を外せませんでした");
    } finally {
      setBusy(null);
    }
  }

  // 「用意した」「不要」（もう一度押すと外す）。1枚目の行の note に残す
  async function setManual(def: SuisenDocDef, value: SuisenManual) {
    setBusy(def.id);
    setError(null);
    try {
      const key = suisenDocKey(def.id);
      const existing = rows.find((d) => d.doc_key === key);
      const supabase = createClient();
      if (existing) {
        const { error: err } = await supabase
          .from("onboarding_documents")
          .update({ note: value })
          .eq("worker_id", workerId)
          .eq("doc_key", key);
        if (err) throw err;
      } else {
        await upsertOnboardingDocStatuses(supabase, [
          {
            worker_id: workerId,
            doc_key: key,
            label: `推薦状の書類：${def.label}`,
            sort_no: 900,
            status: "対象外",
            note: value,
            due_on: null,
            received_on: null,
            pending_since: null,
          },
        ]);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存できませんでした");
    } finally {
      setBusy(null);
    }
  }

  if (!suisenDocsAvailable(nationality)) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-seal/40 bg-seal/10 p-4 text-sm leading-relaxed">
        <p className="font-bold text-seal">この国籍の書類の一覧はまだありません</p>
        <p className="mt-2">
          この一覧はベトナム大使館の案内（特定技能外国人表の交付申請）から作っていて、ベトナム国籍の人だけ使います（国籍：{nationality || "未登録"}）。
          カンボジアの推薦状は、送り出し機関または大使館への郵送請求で取得します。
        </p>
        <Link href={backHref} className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground">
          申請準備の詳細へ戻る
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <input
        ref={fileRef}
        type="file"
        multiple
        accept="image/*,application/pdf"
        className="hidden"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void onFiles(files);
        }}
      />
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-bold">在留資格</p>
          <div className="flex gap-1">
            {SUISEN_CASES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => chooseCase(c)}
                className={`min-h-[40px] rounded-lg border px-3 text-sm font-bold ${docCase === c ? "border-brand bg-brand text-brand-foreground" : "border-border bg-background text-brand"}`}
              >
                {c}の場合
              </button>
            ))}
          </div>
          <span className="text-xs text-muted">いまの在留資格：{residenceStatus || "未登録"}</span>
        </div>
        <div
          className={`rounded-xl px-3 py-2 text-sm font-bold ${progress.missing.length === 0 ? "bg-status-approved-bg text-status-approved-fg" : "bg-seal/10 text-seal"}`}
        >
          {docs === null
            ? "読み込んでいます…"
            : progress.missing.length === 0
              ? `${progress.total}件すべてそろいました`
              : `${progress.done} / ${progress.total}件そろっています（まだ：${progress.missing.length}件）`}
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          書類ごとにファイルを添付してください（何枚でも添付できます）。返信用封筒のように物で用意するものは「用意した」を、
          要らない書類（職種を変えないときの試験の合格証など）は「不要」を押します。パスポートや合格証は、出入国の記録・基本情報に添付してあればそれも「添付済み」に数えます。
          複数の申請者の場合は、（2）（4）（5）（6）をまとめて提出します。
        </p>
      </section>

      {error && <p className="rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">{error}</p>}

      <ol className="flex flex-col gap-3">
        {list.map((def) => {
          const state = suisenItemState(def, rows, passports.length);
          const own = suisenOwnFiles(def, rows);
          const auto = suisenAutoFiles(def, rows);
          const manual = suisenManualOf(def, rows);
          const done = state !== "まだ";
          return (
            <li key={def.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-start gap-2">
                {done ? (
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-status-approved-fg" aria-hidden />
                ) : (
                  <Circle size={20} className="mt-0.5 shrink-0 text-seal" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold leading-snug">
                    {def.no} {def.label}
                    {def.attachNo && <span className="ml-1 rounded bg-brand/10 px-1 text-[11px] text-brand">{def.attachNo}</span>}
                    {def.optional && <span className="ml-1 rounded bg-muted/15 px-1 text-[11px] text-muted">{def.optional}</span>}
                  </p>
                  {def.detail && <p className="mt-1 text-xs leading-relaxed text-muted">{def.detail}</p>}
                  {/* 返信用封筒の宛名など、そのまま書き写す・貼る文（コピーできる） */}
                  {def.copyText && (
                    <div className="mt-2 rounded-lg border border-border bg-background px-3 py-2">
                      <div className="flex items-center gap-2">
                        <p className="text-[11px] font-bold text-muted">{def.copyText.label}</p>
                        <CopyTextButton text={def.copyText.text} label={`${def.copyText.label}をコピー`} />
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{def.copyText.text}</p>
                    </div>
                  )}
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${STATE_STYLE[state]}`}>{state}</span>
              </div>

              {/* （1）交付申請書: ひな形に情報を書き込んで作る・添付する（作った PDF はこの書類に添付される）・パスポートと一緒に印刷 */}
              {def.id === "app" && (
                <div className="pl-7">
                  <SuisenFormPanel
                    workerId={workerId}
                    nationality={nationality}
                    orgId={orgId}
                    orgName={orgName}
                    todoNo={todoNo}
                    canEdit={canEdit}
                    mode="full"
                    passportFiles={[
                      ...passports.map((f) => ({
                        id: f.id,
                        source: "passport" as const,
                        label: `パスポート（${f.kind || "出入国の記録"}）${f.file_name ? `・${f.file_name}` : ""}`,
                        date: f.created_at.slice(0, 10),
                      })),
                      ...rows
                        .filter((d) => d.storage_path && d.doc_key.startsWith("cert_passport"))
                        .map((d) => ({
                          id: d.id,
                          source: "doc" as const,
                          label: `パスポートの写し（入社書類）${d.file_name ? `・${d.file_name}` : ""}`,
                          date: (d.created_at ?? "").slice(0, 10),
                        })),
                    ]}
                  />
                </div>
              )}

              {(own.length > 0 || auto.length > 0 || (def.auto?.passport && passports.length > 0)) && (
                <div className="flex flex-col gap-1 pl-7">
                  {own.map((d, n) => (
                    <div key={d.id} className="flex items-center gap-1">
                      <AttachedFileButton
                        fileName={d.file_name || d.label}
                        prefix={own.length > 1 ? `${n + 1}枚目:` : undefined}
                        note={(d.uploaded_at ?? "").slice(0, 10)}
                        onOpen={() => void openDoc(d)}
                      />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => void removeFile(def, d)}
                          disabled={busy !== null}
                          aria-label="この添付を外す"
                          title="この添付を外す"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-muted hover:text-seal disabled:opacity-50"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  {(auto.length > 0 || (def.auto?.passport && passports.length > 0)) && (
                    <p className="text-[11px] font-bold text-muted">{def.auto?.label}に添付してあるもの</p>
                  )}
                  {auto.map((d) => (
                    <AttachedFileButton key={d.id} fileName={d.file_name || d.label} prefix={`${d.label}:`} onOpen={() => void openDoc(d)} />
                  ))}
                  {def.auto?.passport &&
                    passports.map((f) => (
                      <AttachedFileButton
                        key={f.id}
                        fileName={f.file_name || "パスポート"}
                        prefix={`パスポート（${f.kind || "出入国の記録"}）:`}
                        note={f.created_at.slice(0, 10)}
                        onOpen={() => void openPassport(f.id)}
                      />
                    ))}
                </div>
              )}

              {canEdit && (
                <div className="flex flex-wrap items-center gap-2 pl-7">
                  {!def.paper && (
                    <button
                      type="button"
                      onClick={() => {
                        uploadFor.current = def;
                        fileRef.current?.click();
                      }}
                      disabled={busy !== null}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-brand bg-brand/5 px-3 text-xs font-bold text-brand disabled:opacity-50"
                    >
                      {busy === def.id ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                      {own.length > 0 ? "もう1枚添付" : "添付"}
                    </button>
                  )}
                  {(["用意した", "不要"] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => void setManual(def, manual === v ? "" : v)}
                      disabled={busy !== null}
                      aria-pressed={manual === v}
                      className={`min-h-[40px] rounded-lg border px-3 text-xs font-bold disabled:opacity-50 ${manual === v ? "border-brand bg-brand text-brand-foreground" : "border-border bg-background text-brand"}`}
                    >
                      {v === "用意した" ? (def.paper ? "用意した" : "紙で用意した") : "不要"}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <Link href={backHref} className="self-start text-sm font-bold text-brand underline">
        申請準備の詳細へ戻る
      </Link>
    </div>
  );
}

// 文をコピーするボタン（押すと「コピーしました」に変わる）
function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          // クリップボードが使えないときは何もしない（文は画面で選んでコピーできる）
        }
      }}
      className="ml-auto inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-brand bg-surface px-2.5 text-[11px] font-bold text-brand"
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "コピーしました" : label}
    </button>
  );
}

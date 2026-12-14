"use client";

import { useEffect, useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { BankAccountGuideCard } from "@/components/BankAccountGuide";
import { Button } from "@/components/ui/Button";
import { createClient } from "@/lib/supabase/client";
import { stampPayerDetailsForApplications } from "@/lib/supabase/queries/stamp-payer";
import { updateApplicationRow } from "@/lib/supabase/queries/applications";
import { dbErrorMessage } from "@/lib/errors";
import { todayStr } from "@/lib/application-alerts";
import {
  EMPTY_STAMP_FEE_COLLECTION,
  STAMP_FEE_COLLECTION_METHODS,
  STAMP_FEE_SWITCH_TARGETS,
  type StampFeeSwitchTarget,
  needsStampFeeCollection,
  stampFeeCollectionState,
  stampFeeCollectionSummary,
  stampFeeGuideText,
  type StampFeeCollection,
  type StampFeeCollectionMethod,
} from "@/lib/stamp-fee-collection";
import type { Application } from "@/types/application";

const MIGRATION = "0247_application_stamp_fee_collection.sql";
const INPUT = "min-h-[40px] rounded-lg border border-border bg-surface px-2 text-sm";

// 許可情報の「本人から収入印紙代を受け取る」。収入印紙代が本人負担の申請だけに出す。
//  1. 振込の案内（国籍別の口座案内の画像と案内の文をコピーして Messenger に貼る。送った日を残す）
//  2. 受け取りの記録（受け取った日・金額・受け取り方・メモ）
export function StampFeeCollectionBox({
  app,
  workerName,
  nationality,
  updateApplication,
}: {
  app: Application;
  workerName: string;
  nationality: string;
  updateApplication: (id: string, patch: Partial<Application>) => Promise<void> | void;
}) {
  const [payer, setPayer] = useState<string | null>(null);
  // 負担を決めた申請準備（切り替えたとき、その申請準備の負担も変える。請求書・見積書が合うように）
  const [checklistId, setChecklistId] = useState<string | null>(null);
  const saved = app.stampFeeCollection ?? EMPTY_STAMP_FEE_COLLECTION;
  const [form, setForm] = useState({
    receivedOn: saved.received_on ?? todayStr(),
    amount: saved.amount != null ? String(saved.amount) : app.stampFeeAmount != null ? String(app.stampFeeAmount) : "",
    method: (saved.method || "振込") as StampFeeCollectionMethod,
    memo: saved.memo,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!app.workerId) return;
    let cancelled = false;
    stampPayerDetailsForApplications(createClient(), [
      { id: app.id, workerId: app.workerId, organizationId: app.organizationId ?? null, organizationName: app.organizationName ?? null },
    ])
      .then((m) => {
        if (cancelled) return;
        setPayer(m[app.id]?.payer ?? "");
        setChecklistId(m[app.id]?.checklistId ?? null);
      })
      .catch(() => !cancelled && setPayer(""));
    return () => {
      cancelled = true;
    };
  }, [app.id, app.workerId, app.organizationId, app.organizationName]);

  // 受け取りの記録・切り替えの記録があれば、負担の判定に関わらず出す（あとで負担を変えても記録は見えるように）
  if (!needsStampFeeCollection(payer as never) && !saved.received_on && !saved.guided_on && !saved.switched_to) return null;

  // 本人負担から会社立替・会社負担に切り替える（to = null で本人負担に戻す）。
  // 申請準備の負担も変えるので、請求書作成・見積書・入管メール通知の印紙代の欄も合う
  async function switchPayer(to: StampFeeSwitchTarget | null) {
    const msg = to
      ? `収入印紙代の負担を「${to}」に切り替えます。本人からの受け取りは不要になり、申請準備の負担も「${to}」に変わります。よろしいですか？`
      : "収入印紙代の負担を「本人負担」に戻します。申請準備の負担も「本人負担」に戻ります。よろしいですか？";
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      if (checklistId) {
        const { error: e } = await supabase
          .from("application_prep_checklists")
          .update({ stamp_fee_payer: to ?? "本人負担" })
          .eq("id", checklistId);
        if (e) throw e;
      }
      const next: StampFeeCollection = { ...saved, switched_to: to ?? "", switched_on: to ? todayStr() : null };
      await updateApplicationRow(supabase, app.id, { stampFeeCollection: next });
      await updateApplication(app.id, { stampFeeCollection: next });
      setPayer(to ?? "本人負担");
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "負担の切り替えに失敗しました"));
    } finally {
      setBusy(false);
    }
  }

  if (saved.switched_to) {
    return (
      <div className="rounded-xl border border-border bg-background p-3">
        <p className="mb-1 text-sm font-bold">
          本人から収入印紙代を受け取る
          <span className="ml-2 text-xs font-bold text-brand">{stampFeeCollectionSummary(saved)}</span>
        </p>
        <p className="text-xs text-muted">
          はじめは本人負担でしたが、{saved.switched_on ? `${saved.switched_on} に` : ""}「{saved.switched_to}」に切り替えました。本人から受け取る必要はありません。
          {checklistId ? `申請準備の収入印紙代の負担も「${saved.switched_to}」になっています。` : ""}
        </p>
        {(saved.received_on || saved.guided_on) && (
          <p className="mt-2 rounded-lg bg-status-notice-bg px-2 py-1.5 text-xs text-status-notice-fg">
            {saved.received_on
              ? `切り替える前に本人から受け取った記録があります（${saved.received_on}${saved.amount != null ? `・${saved.amount.toLocaleString("ja-JP")}円` : ""}）。本人に返すかどうか確かめてください。`
              : `切り替える前に本人へ振込の案内を送っています（${saved.guided_on}）。振り込まなくてよいことを本人に伝えてください。`}
          </p>
        )}
        <div className="mt-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void switchPayer(null)}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-muted disabled:opacity-50"
          >
            <Undo2 size={12} />
            本人負担に戻す
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-xs text-seal">
            {error}
          </p>
        )}
      </div>
    );
  }

  async function save(next: StampFeeCollection) {
    setBusy(true);
    setError(null);
    try {
      // 申請ストアの更新はエラーを外に出さないので、先に DB へ直接書いて失敗（0247 未適用など）を拾う
      await updateApplicationRow(createClient(), app.id, { stampFeeCollection: next });
      await updateApplication(app.id, { stampFeeCollection: next });
    } catch (err) {
      setError(dbErrorMessage(err, MIGRATION, "保存に失敗しました"));
    } finally {
      setBusy(false);
    }
  }

  const amountText = form.amount.replace(/[,，円\s]/g, "");
  const amountValid = amountText === "" || /^\d+$/.test(amountText);
  const state = stampFeeCollectionState(saved);
  const guideAmount = amountText && amountValid ? Number(amountText) : app.stampFeeAmount ?? null;

  return (
    <div
      className={`rounded-xl border p-3 ${state === "受け取り済み" ? "border-status-approved-fg/40 bg-status-approved-bg/40" : "border-seal/50 bg-seal/5"}`}
    >
      <p className="mb-1 text-sm font-bold">
        本人から収入印紙代を受け取る
        <span className={`ml-2 text-xs font-bold ${state === "受け取り済み" ? "text-status-approved-fg" : "text-seal"}`}>
          {stampFeeCollectionSummary(saved)}
        </span>
      </p>
      <p className="mb-3 text-xs text-muted">
        収入印紙代が本人負担の申請です。許可が下りたら、振込先の口座を本人に案内して、受け取ったらここに記録してください。
      </p>

      {/* 1. 振込の案内 */}
      <div className="space-y-2">
        <p className="text-xs font-black">1. 本人に振込の案内を送る</p>
        <BankAccountGuideCard
          nationality={nationality}
          title="振込先の口座案内（収入印紙代を受け取る口座）"
          text={stampFeeGuideText({ name: workerName, amount: guideAmount, content: app.applicationContent })}
          textLabel="案内の文をコピー"
        />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {saved.guided_on ? (
            <>
              <span className="font-bold text-brand">✓ {saved.guided_on} に案内を送りました</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ ...saved, guided_on: null })}
                className="font-bold text-muted underline disabled:opacity-50"
              >
                取り消す
              </button>
            </>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={() => void save({ ...saved, guided_on: todayStr() })}>
              案内を送った（今日）
            </Button>
          )}
        </div>
      </div>

      {/* 2. 受け取りの記録 */}
      <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
        <p className="text-xs font-black">2. 受け取ったら記録する</p>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="flex flex-col gap-0.5">
            <span className="text-muted">受け取った日</span>
            <input
              type="date"
              value={form.receivedOn}
              onChange={(e) => setForm((f) => ({ ...f, receivedOn: e.target.value }))}
              className={INPUT}
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-muted">金額（円）</span>
            <input
              inputMode="numeric"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="例: 6000"
              className={`${INPUT} w-[120px]`}
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-muted">受け取り方</span>
            <select
              value={form.method}
              onChange={(e) => setForm((f) => ({ ...f, method: e.target.value as StampFeeCollectionMethod }))}
              className={INPUT}
            >
              {STAMP_FEE_COLLECTION_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[180px] flex-1 flex-col gap-0.5">
            <span className="text-muted">メモ</span>
            <input
              value={form.memo}
              onChange={(e) => setForm((f) => ({ ...f, memo: e.target.value }))}
              placeholder="例: 振込名義が違う（兄の名前）"
              className={INPUT}
            />
          </label>
        </div>
        {!amountValid && <p className="text-xs text-seal">金額は数字だけで入れてください（例: 6000）</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={saved.received_on ? "secondary" : "primary"}
            icon={<Check size={16} />}
            disabled={busy || !amountValid || !form.receivedOn}
            onClick={() =>
              void save({
                ...saved,
                received_on: form.receivedOn,
                amount: amountText ? Number(amountText) : null,
                method: form.method,
                memo: form.memo.trim(),
              })
            }
          >
            {saved.received_on ? "記録を直す" : "受け取った"}
          </Button>
          {saved.received_on && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save({ ...saved, received_on: null, amount: null, method: "", memo: "" })}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-xs font-bold text-seal disabled:opacity-50"
            >
              <Undo2 size={12} />
              受け取りを取り消す
            </button>
          )}
        </div>
      </div>
      {/* 負担が変わったとき */}
      <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
        <p className="text-xs font-black">あとから会社が払うことになったとき</p>
        <p className="text-xs text-muted">
          本人負担から会社立替・会社負担に変わったら、ここで切り替えてください。本人からの受け取りが不要になり、申請準備の収入印紙代の負担も変わります。
        </p>
        <div className="flex flex-wrap gap-2">
          {STAMP_FEE_SWITCH_TARGETS.map((t) => (
            <Button key={t} variant="secondary" disabled={busy || payer === null} onClick={() => void switchPayer(t)}>
              {t}に切り替える
            </Button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-seal">
          {error}
        </p>
      )}
    </div>
  );
}

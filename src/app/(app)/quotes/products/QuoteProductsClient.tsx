"use client";

import { useMemo, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { deleteQuoteProduct, insertQuoteProduct, updateQuoteProduct } from "@/lib/supabase/queries/quotes";
import { dbErrorMessage } from "@/lib/errors";
import { parseAmount } from "@/lib/organization-intake";
import { ONLINE_INDUSTRY_FIELDS } from "@/lib/application-copy";
import { QUOTE_FIELD_MIGRATION, QUOTE_UNITS, sortQuoteProducts, type QuoteProduct } from "@/lib/quote";

const input = "min-h-[40px] rounded-lg border border-border bg-background px-2 text-sm";

type Draft = Omit<QuoteProduct, "id">;
const emptyDraft = (field = ""): Draft => ({ name: "", price: null, unit: "1人あたり", taxFree: false, note: "", field, sortOrder: 0 });

// 商品項目の一覧と登録・編集。
// 同じ項目名でも備考（いつかかるか・どのお客様向けか など）が違うものは、別の商品項目として登録する（備考のパターン）。
// 見積書の項目の編集で「商品項目から追加」を選ぶと、ここで登録した内容がそのまま入る
export function QuoteProductsClient({
  initial,
  loadError,
  canEdit,
}: {
  initial: QuoteProduct[];
  loadError: string | null;
  canEdit: boolean;
}) {
  const [rows, setRows] = useState<QuoteProduct[]>(initial);
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [fieldFilter, setFieldFilter] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = useMemo(
    () => sortQuoteProducts(rows, fieldFilter).filter((p) => !fieldFilter || !p.field || p.field === fieldFilter),
    [rows, fieldFilter],
  );

  const patchRow = (id: string, p: Partial<QuoteProduct>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...p } : r)));
    setDirtyIds((prev) => new Set(prev).add(id));
    setMessage(null);
  };

  const saveRow = async (r: QuoteProduct) => {
    setBusy(true);
    try {
      const { id, ...rest } = r;
      await updateQuoteProduct(createClient(), id, rest);
      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMessage({ ok: true, text: `「${r.name}」を保存しました` });
    } catch (e) {
      setMessage({ ok: false, text: dbErrorMessage(e, QUOTE_FIELD_MIGRATION, "保存できませんでした") });
    } finally {
      setBusy(false);
    }
  };

  const removeRow = async (r: QuoteProduct) => {
    if (!window.confirm(`商品項目「${r.name}」を削除しますか？（作った見積書の項目は消えません）`)) return;
    setBusy(true);
    try {
      await deleteQuoteProduct(createClient(), r.id);
      setRows((prev) => prev.filter((x) => x.id !== r.id));
    } catch (e) {
      setMessage({ ok: false, text: dbErrorMessage(e, QUOTE_FIELD_MIGRATION, "削除できませんでした") });
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!draft.name.trim()) {
      setMessage({ ok: false, text: "項目名を入れてください" });
      return;
    }
    setBusy(true);
    try {
      const created = await insertQuoteProduct(createClient(), {
        ...draft,
        name: draft.name.trim(),
        sortOrder: rows.reduce((m, r) => Math.max(m, r.sortOrder), 0) + 1,
      });
      setRows((prev) => [...prev, created]);
      setDraft(emptyDraft(draft.field));
      setMessage({ ok: true, text: `「${created.name}」を登録しました` });
    } catch (e) {
      setMessage({ ok: false, text: dbErrorMessage(e, QUOTE_FIELD_MIGRATION, "登録できませんでした") });
    } finally {
      setBusy(false);
    }
  };

  // 1行分の入力欄（登録済みの行と、新しく登録する行で同じものを使う）
  const fields = (v: Draft, set: (p: Partial<Draft>) => void, key: string) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        value={v.name}
        onChange={(e) => set({ name: e.target.value })}
        disabled={!canEdit}
        placeholder="項目名（例: 特定技能総合保険）"
        aria-label="項目名"
        className={`${input} min-w-[220px] flex-1`}
      />
      <input
        value={v.price == null ? "" : String(v.price)}
        onChange={(e) => set({ price: e.target.value.trim() === "" ? null : (parseAmount(e.target.value) ?? 0) })}
        disabled={!canEdit}
        inputMode="numeric"
        placeholder="金額（税抜）"
        aria-label="金額（税抜）"
        className={`${input} w-28 text-right tabular-nums`}
      />
      <span className="text-xs text-muted">円</span>
      <input
        value={v.unit}
        onChange={(e) => set({ unit: e.target.value })}
        disabled={!canEdit}
        list="quote-product-units"
        placeholder="単位"
        aria-label="単位"
        className={`${input} w-28`}
      />
      <label className="flex items-center gap-1 text-[11px] text-muted">
        <input type="checkbox" checked={v.taxFree} disabled={!canEdit} onChange={(e) => set({ taxFree: e.target.checked })} />
        非課税
      </label>
      <input
        value={v.note}
        onChange={(e) => set({ note: e.target.value })}
        disabled={!canEdit}
        placeholder="備考（例: 会社負担のとき／在留期間の更新のとき）"
        aria-label="備考"
        className={`${input} min-w-[220px] flex-1 text-xs`}
      />
      <select
        value={v.field}
        onChange={(e) => set({ field: e.target.value })}
        disabled={!canEdit}
        aria-label="分野"
        className={`${input} text-xs`}
        key={key}
      >
        <option value="">すべての分野</option>
        {ONLINE_INDUSTRY_FIELDS.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-5 lg:px-8">
      <p className="text-xs text-muted">
        見積書の項目を、金額・単位・非課税・備考まで登録しておけます。見積書の項目の編集で「商品項目から追加」を選ぶと、その内容がそのまま入ります。
        同じ項目名でも備考が違うもの（例: 特定技能総合保険の「会社負担のとき」「本人負担のとき」）は、別の行として登録してください。
        分野を選んだ商品項目は、その分野の見積書で先に出ます。
      </p>
      {loadError && (
        <p role="alert" className="rounded-xl bg-seal/10 px-4 py-3 text-sm font-bold text-seal">
          {loadError}
        </p>
      )}
      {message && (
        <p role={message.ok ? "status" : "alert"} className={`text-xs font-bold ${message.ok ? "text-emerald-700" : "text-seal"}`}>
          {message.text}
        </p>
      )}

      {canEdit && (
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
          <h2 className="text-sm font-bold">商品項目を登録する</h2>
          {fields(draft, (p) => setDraft((d) => ({ ...d, ...p })), "new")}
          <button
            type="button"
            onClick={() => void add()}
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-1 self-start rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-60"
          >
            <Plus size={16} />
            登録する
          </button>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-bold">登録済みの商品項目（{shown.length}件）</h2>
          <select
            value={fieldFilter}
            onChange={(e) => setFieldFilter(e.target.value)}
            aria-label="分野で絞り込む"
            className="ml-auto min-h-[40px] rounded-xl border border-border bg-background px-2 text-sm"
          >
            <option value="">すべての分野</option>
            {ONLINE_INDUSTRY_FIELDS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        {shown.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted">
            商品項目はまだありません。上で登録するか、見積書の項目の右のしおりのボタンで登録できます。
          </p>
        ) : (
          shown.map((r) => (
            <div key={r.id} className="flex flex-col gap-1.5 rounded-xl border border-border bg-background p-2">
              {fields(r, (p) => patchRow(r.id, p), r.id)}
              {canEdit && (
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void saveRow(r)}
                    disabled={busy || !dirtyIds.has(r.id)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-brand px-3 text-xs font-bold text-brand disabled:opacity-40"
                  >
                    <Save size={13} />
                    {dirtyIds.has(r.id) ? "保存" : "保存済み"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeRow(r)}
                    disabled={busy}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-xs font-bold text-seal hover:bg-seal/10"
                  >
                    <Trash2 size={13} />
                    削除
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </section>
      <datalist id="quote-product-units">
        {QUOTE_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </div>
  );
}

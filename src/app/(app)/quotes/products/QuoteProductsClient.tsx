"use client";

import { useMemo, useState } from "react";
import { Download, Plus, Save, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { deleteQuoteProduct, insertQuoteProduct, updateQuoteProduct } from "@/lib/supabase/queries/quotes";
import { dbErrorMessage } from "@/lib/errors";
import { parseAmount } from "@/lib/organization-intake";
import { ONLINE_INDUSTRY_FIELDS } from "@/lib/application-copy";
import {
  QUOTE_FIELD_MIGRATION,
  QUOTE_PRODUCT_CUSTOMER_MIGRATION,
  QUOTE_UNITS,
  isRegisteredQuoteItem,
  quoteProductLabel,
  sameQuoteCustomer,
  sortQuoteProducts,
  type QuoteProduct,
} from "@/lib/quote";

const input = "min-h-[40px] rounded-lg border border-border bg-background px-2 text-sm";

type Draft = Omit<QuoteProduct, "id">;
const emptyDraft = (field = ""): Draft => ({ name: "", price: null, unit: "1人あたり", taxFree: false, note: "", noteOptions: [], field, customer: "", sortOrder: 0 });

// 商品項目の一覧と登録・編集。
// 同じ項目名でも備考（いつかかるか・どのお客様向けか など）が違うものは、別の商品項目として登録する（備考のパターン）。
// 見積書の項目の編集で「商品項目から追加」を選ぶと、ここで登録した内容がそのまま入る
export function QuoteProductsClient({
  initial,
  candidates,
  customerNames,
  loadError,
  canEdit,
}: {
  customerNames: string[]; // 会社の候補（所属機関名・見積書の宛先）
  initial: QuoteProduct[];
  candidates: Omit<QuoteProduct, "id" | "sortOrder">[]; // 保存済みの見積書にあって、まだ登録していない項目
  loadError: string | null;
  canEdit: boolean;
}) {
  const [rows, setRows] = useState<QuoteProduct[]>(initial);
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [fieldFilter, setFieldFilter] = useState("");
  const [customerFilter, setCustomerFilter] = useState("");
  // 保存済みの会社（会社を変えたときだけ送る。0244 未適用でも、ほかの項目は保存できるように）
  // 会社・備考のパターン（0244）は、変えたときだけ送る（0244 未適用でも、ほかの項目は保存できるように）
  const extraOf = (r: Pick<QuoteProduct, "customer" | "noteOptions">) => JSON.stringify([r.customer, r.noteOptions]);
  const [savedExtra, setSavedExtra] = useState<Record<string, string>>(() =>
    Object.fromEntries(initial.map((r) => [r.id, extraOf(r)])),
  );
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // 保存済みの見積書からの取り込み（はじめは全部選んでおく）
  const [picked, setPicked] = useState<Set<number>>(() => new Set(candidates.map((_, i) => i)));
  const pending = candidates
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !isRegisteredQuoteItem({ kind: "item", on: true, ...c }, rows));
  const importPicked = async () => {
    const list = pending.filter(({ i }) => picked.has(i));
    if (list.length === 0) return;
    setBusy(true);
    setMessage(null);
    let order = rows.reduce((m, r) => Math.max(m, r.sortOrder), 0);
    const added: QuoteProduct[] = [];
    try {
      for (const { c } of list) {
        order += 1;
        const created = await insertQuoteProduct(createClient(), { ...c, sortOrder: order });
        added.push(created);
      }
      setMessage({ ok: true, text: `${added.length}件を商品項目に登録しました` });
    } catch (e) {
      setMessage({ ok: false, text: dbErrorMessage(e, QUOTE_FIELD_MIGRATION, "取り込みの途中で登録できませんでした") });
    } finally {
      setRows((prev) => [...prev, ...added]);
      setBusy(false);
    }
  };

  const shown = useMemo(
    () =>
      // 同じ項目名のもの（会社ごとの金額のパターン）が並ぶように、項目名 → 会社 の順に並べる
      sortQuoteProducts(rows, fieldFilter)
        .filter((p) => !fieldFilter || !p.field || p.field === fieldFilter)
        .filter((p) => !customerFilter || (customerFilter === "-" ? !p.customer : sameQuoteCustomer(p.customer, customerFilter)))
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, "ja") ||
            (a.customer ? 1 : 0) - (b.customer ? 1 : 0) ||
            a.customer.localeCompare(b.customer, "ja") ||
            a.sortOrder - b.sortOrder,
        ),
    [rows, fieldFilter, customerFilter],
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
      const customerChanged = (savedExtra[id] ?? extraOf({ customer: "", noteOptions: [] })) !== extraOf(r);
      try {
        await updateQuoteProduct(createClient(), id, rest, customerChanged);
      } catch (e) {
        throw customerChanged ? Object.assign(e as object, { __customer: true }) : e;
      }
      setSavedExtra((prev) => ({ ...prev, [id]: extraOf(r) }));
      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      setMessage({ ok: true, text: `「${r.name}」を保存しました` });
    } catch (e) {
      setMessage({
        ok: false,
        text: dbErrorMessage(
          e,
          (e as { __customer?: boolean }).__customer ? QUOTE_PRODUCT_CUSTOMER_MIGRATION : QUOTE_FIELD_MIGRATION,
          "保存できませんでした",
        ),
      });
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
      setSavedExtra((prev) => ({ ...prev, [created.id]: extraOf(created) }));
      setDraft(emptyDraft(draft.field));
      setMessage({ ok: true, text: `「${created.name}」を${created.customer ? `${created.customer}向けに` : ""}登録しました` });
    } catch (e) {
      setMessage({
        ok: false,
        text: dbErrorMessage(e, draft.customer || draft.noteOptions.length > 0 ? QUOTE_PRODUCT_CUSTOMER_MIGRATION : QUOTE_FIELD_MIGRATION, "登録できませんでした"),
      });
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
        value={v.customer}
        onChange={(e) => set({ customer: e.target.value })}
        disabled={!canEdit}
        list="quote-product-customers"
        placeholder="会社（空欄＝すべての会社）"
        aria-label="どの会社向けか"
        title="会社によって金額を変えるときは、同じ項目名でその会社向けの行を登録します（空欄はすべての会社向け）"
        className={`${input} w-52 text-xs ${v.customer ? "border-brand bg-brand/5 font-bold" : ""}`}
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
      {/* 備考のパターン（見積書の行ごとにトグルで選ぶ）。1つ目がいつもの備考 */}
      <div className="flex w-full flex-col gap-1 pl-1">
        <span className="text-[11px] font-bold text-muted">備考のパターン（見積書で選べます。1つ目がいつもの備考）</span>
        {[v.note, ...v.noteOptions].map((n, ni) => (
          <div key={ni} className="flex items-center gap-1.5">
            <span className="w-5 text-right text-[11px] text-muted">{ni + 1}</span>
            <input
              value={n}
              onChange={(e) => {
                const all = [v.note, ...v.noteOptions];
                all[ni] = e.target.value;
                set({ note: all[0], noteOptions: all.slice(1) });
              }}
              disabled={!canEdit}
              placeholder={ni === 0 ? "備考（例: 会社負担のとき／在留期間の更新のとき）" : "別の備考のパターン"}
              aria-label={`備考のパターン${ni + 1}`}
              className={`${input} min-w-[220px] flex-1 text-xs`}
            />
            {canEdit && ni > 0 && (
              <button
                type="button"
                onClick={() => set({ noteOptions: v.noteOptions.filter((_, k) => k !== ni - 1) })}
                aria-label={`備考のパターン${ni + 1}を消す`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-seal hover:bg-seal/10"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
        {canEdit && (
          <button
            type="button"
            onClick={() => set({ noteOptions: [...v.noteOptions, ""] })}
            className="inline-flex items-center gap-1 self-start pl-6 text-[11px] font-bold text-brand"
          >
            <Plus size={12} />
            備考のパターンを足す
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-5 lg:px-8">
      <p className="text-xs text-muted">
        見積書には、ここに登録した商品項目だけが出ます。項目を、金額・単位・非課税・備考まで登録しておけます。見積書の項目の編集で「商品項目から追加」を選ぶと、その内容がそのまま入ります。
        備考が何通りかあるもの（例: 収入印紙代の「会社負担のとき」「本人負担のとき」）は、「備考のパターンを足す」で1つの商品項目にまとめて登録できます。見積書では行ごとにボタンで切り替えられます。
        分野を選んだ商品項目は、その分野の見積書で先に出ます。
        会社によって金額を変えるときは、同じ項目名で「会社」を入れた行を登録してください（その会社あての見積書でだけ選べ、印字されます）。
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

      {canEdit && pending.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl border border-brand/40 bg-brand/5 p-4">
          <h2 className="text-sm font-bold">保存済みの見積書から取り込む（{pending.length}件）</h2>
          <p className="text-xs text-muted">
            これまでに保存した見積書（と新しい見積書の既定の項目）にあって、まだ商品項目に登録していない項目です。
            商品項目に登録した項目だけが見積書に出るので、使うものにチェックを付けて登録してください。分野は、その項目が入っていた見積書の分野です。
          </p>
          <div className="flex gap-3 text-xs">
            <button type="button" onClick={() => setPicked(new Set(pending.map(({ i }) => i)))} className="font-bold text-brand">
              全部選ぶ
            </button>
            <button type="button" onClick={() => setPicked(new Set())} className="font-bold text-brand">
              全部外す
            </button>
          </div>
          <ul className="flex max-h-[360px] flex-col gap-1 overflow-y-auto">
            {pending.map(({ c, i }) => (
              <li key={i}>
                <label className="flex items-start gap-2 rounded-lg bg-background px-2 py-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={picked.has(i)}
                    onChange={(e) =>
                      setPicked((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(i);
                        else next.delete(i);
                        return next;
                      })
                    }
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>{quoteProductLabel({ ...c, id: "", sortOrder: 0 })}</span>
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => void importPicked()}
            disabled={busy || pending.every(({ i }) => !picked.has(i))}
            className="inline-flex min-h-[40px] items-center gap-1 self-start rounded-xl bg-brand px-4 text-sm font-bold text-brand-foreground disabled:opacity-60"
          >
            <Download size={16} />
            選んだ項目を商品項目に登録する
          </button>
        </section>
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
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            aria-label="会社で絞り込む"
            className="ml-auto min-h-[40px] max-w-[240px] rounded-xl border border-border bg-background px-2 text-sm"
          >
            <option value="">すべての会社の行</option>
            <option value="-">すべての会社向け（会社の指定なし）だけ</option>
            {[...new Set(rows.map((r) => r.customer).filter(Boolean))].map((n) => (
              <option key={n} value={n}>
                {n}向け
              </option>
            ))}
          </select>
          <select
            value={fieldFilter}
            onChange={(e) => setFieldFilter(e.target.value)}
            aria-label="分野で絞り込む"
            className="min-h-[40px] rounded-xl border border-border bg-background px-2 text-sm"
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
      <datalist id="quote-product-customers">
        {customerNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="quote-product-units">
        {QUOTE_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
    </div>
  );
}

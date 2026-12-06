"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, BookmarkPlus, Copy, GripVertical, PackagePlus, Plus, Trash2, Type } from "lucide-react";
import { parseAmount } from "@/lib/organization-intake";
import {
  moveListItem,
  newQuoteItemRow,
  newQuoteTextRow,
  QUOTE_FIELD_MIGRATION,
  QUOTE_PRODUCT_CUSTOMER_MIGRATION,
  productsForQuote,
  QUOTE_UNITS,
  quoteItemFromProduct,
  isRegisteredQuoteItem,
  noteChoicesForItem,
  quoteProductNotes,
  quoteBaseKey,
  quoteProductLabel,
  sortQuoteProducts,
  type QuoteItem,
  type QuoteProduct,
} from "@/lib/quote";
import { createClient } from "@/lib/supabase/client";
import { insertQuoteProduct, updateQuoteProduct } from "@/lib/supabase/queries/quotes";
import { dbErrorMessage } from "@/lib/errors";

const input = "min-h-[40px] rounded-lg border border-border bg-background px-2 text-sm";

// 見積書の項目の編集（新しく作るときと、作ったあとの両方で使う）。
// すべての項目を1行ずつ見せ、左のチェックで「見積書に入れる／入れない」を選ぶ。
// 項目名・金額（税抜）・単位・補足はその場で直せる。文字だけの行（見出し・説明）も足せる
export function QuoteItemsEditor({
  items,
  onChange,
  products,
  onProductsChange,
  field = "",
  customer = "",
  canEdit = true,
}: {
  items: QuoteItem[];
  onChange: (items: QuoteItem[]) => void;
  // 商品項目（別画面で登録した項目）。null = 読めない（0243 未適用など）→ 選べず、未登録の印も出さない
  products: QuoteProduct[] | null;
  onProductsChange: (products: QuoteProduct[]) => void;
  field?: string; // 見積書の分野（その分野の商品項目を先に出す）
  customer?: string; // 見積書の宛先の会社名（その会社向けの商品項目を選べる・ほかの会社向けは選べない）
  canEdit?: boolean;
}) {
  const [productMsg, setProductMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // この見積書で使える商品項目（すべての会社向け＋この会社向け）
  const usable = products ? productsForQuote(products, customer) : null;
  // 商品項目に登録していない項目の行（見積書には出ない）
  const isUnregistered = (it: QuoteItem) => !!usable && it.kind === "item" && !isRegisteredQuoteItem(it, usable);
  // 項目名の入力で、一部の文字から商品項目を探せるようにする（候補を選ぶとその商品項目の内容が入る）
  const sortedUsable = usable ? sortQuoteProducts(usable, field, customer) : [];
  // 候補を出している行と、キーボードで選んでいる候補の位置
  const [suggest, setSuggest] = useState<{ row: number; active: number } | null>(null);
  const suggestionsFor = (q: string) => {
    const words = q.trim().toLowerCase().split(/[\s　]+/).filter(Boolean);
    const hits = sortedUsable.filter((p) => {
      const hay = `${p.name} ${p.note} ${p.noteOptions.join(" ")} ${p.customer} ${p.field}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    return hits.slice(0, 8);
  };
  const pickProduct = (i: number, p: QuoteProduct) => {
    onChange(items.map((x, idx) => (idx === i ? { ...quoteItemFromProduct(p), on: x.on } : x)));
    setSuggest(null);
  };
  const unregisteredCount = items.filter((it) => it.on && isUnregistered(it)).length;
  const addProduct = (id: string) => {
    const p = usable?.find((x) => x.id === id);
    if (p) onChange([...items, quoteItemFromProduct(p)]);
  };
  // この行を商品項目に登録する（同じ項目名・金額・単位・非課税・備考のものがあれば登録しない）
  const saveAsProduct = async (it: QuoteItem) => {
    setProductMsg(null);
    if (!it.name.trim()) {
      setProductMsg({ ok: false, text: "項目名を入れてから登録してください" });
      return;
    }
    if (usable && isRegisteredQuoteItem(it, usable)) {
      setProductMsg({ ok: true, text: `「${it.name}」は同じ内容で登録済みです` });
      return;
    }
    // 項目名・金額・単位・非課税が同じ商品項目があって備考だけ違うときは、その商品項目に備考のパターンを足す
    const sameBase = usable?.find((p) => quoteBaseKey(p) === quoteBaseKey(it));
    if (sameBase && it.note.trim()) {
      const next = { ...sameBase, noteOptions: [...sameBase.noteOptions, it.note.trim()] };
      try {
        const { id, ...rest } = next;
        await updateQuoteProduct(createClient(), id, rest, true);
        onProductsChange((products ?? []).map((p) => (p.id === id ? next : p)));
        setProductMsg({ ok: true, text: `「${it.name}」の備考のパターンに「${it.note.trim()}」を足しました` });
      } catch (e) {
        setProductMsg({ ok: false, text: dbErrorMessage(e, QUOTE_PRODUCT_CUSTOMER_MIGRATION, "備考のパターンを足せませんでした") });
      }
      return;
    }
    // 同じ項目名の商品項目がもうあれば（金額などを変えた＝この会社だけの内容）、この会社向けとして登録する。
    // 無ければ、すべての会社向けとして登録する
    const forCustomer = !!customer.trim() && !!products?.some((p) => p.name === it.name.trim());
    try {
      const created = await insertQuoteProduct(createClient(), {
        name: it.name.trim(),
        price: it.price,
        unit: it.unit.trim(),
        taxFree: it.taxFree,
        note: it.note.trim(),
        noteOptions: [],
        field,
        customer: forCustomer ? customer.trim() : "",
        sortOrder: (products?.length ?? 0) + 1,
      });
      onProductsChange([...(products ?? []), created]);
      setProductMsg({
        ok: true,
        text: `「${it.name}」を${forCustomer ? `${customer.trim()}向けの` : ""}商品項目に登録しました${field ? `（${field}）` : ""}`,
      });
    } catch (e) {
      setProductMsg({
        ok: false,
        text: dbErrorMessage(e, forCustomer ? QUOTE_PRODUCT_CUSTOMER_MIGRATION : QUOTE_FIELD_MIGRATION, "商品項目に登録できませんでした"),
      });
    }
  };

  const patchItem = (i: number, p: Partial<QuoteItem>) => onChange(items.map((it, idx) => (idx === i ? { ...it, ...p } : it)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const onCount = items.filter((i) => i.on).length;
  // ドラッグで並べ替える（左の ⋮⋮ をつかんで、置きたい行の上で離す）。
  // 入力欄の文字を選べるよう、行全体ではなく つまみだけをドラッグできるようにする
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const endDrag = () => {
    setDragFrom(null);
    setDragOver(null);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span>
          左のチェックが付いた行だけ見積書に入ります（{onCount}/{items.length}行）。金額を空欄にすると「—」と印字します（実費・ご相談など）。
          左端の ⋮⋮ をつかんでドラッグすると、行を並べ替えられます。右の複製ボタンで同じ行をすぐ下に、しおりのボタンでその行を商品項目に登録できます。
        </span>
        {unregisteredCount > 0 && (
          <span className="w-full font-bold text-seal">
            商品項目に登録していない項目が {unregisteredCount} 行あります（赤い行）。商品項目に登録した項目だけが見積書に出ます。
          </span>
        )}
        <button type="button" onClick={() => onChange(items.map((i) => ({ ...i, on: true })))} className="font-bold text-brand">
          全部入れる
        </button>
        <button type="button" onClick={() => onChange(items.map((i) => ({ ...i, on: false })))} className="font-bold text-brand">
          全部外す
        </button>
      </div>
      {items.map((it, i) => (
        <div
          key={i}
          onDragOver={(e) => {
            if (dragFrom === null) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (dragOver !== i) setDragOver(i);
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragFrom !== null && dragFrom !== i) onChange(moveListItem(items, dragFrom, i));
            endDrag();
          }}
          className={`flex flex-col gap-1.5 rounded-xl border p-2 ${
            it.on ? (isUnregistered(it) ? "border-seal/60 bg-seal/5" : "border-brand/40 bg-background") : "border-border bg-surface opacity-60"
          } ${
            dragFrom === i ? "opacity-40" : ""
          } ${dragOver === i && dragFrom !== null && dragFrom !== i ? (dragFrom < i ? "border-b-4 border-b-brand" : "border-t-4 border-t-brand") : ""}`}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              draggable
              onDragStart={(e) => {
                setDragFrom(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i));
                // つまみではなく行全体の形をドラッグ中の影にする
                const card = e.currentTarget.closest("div.rounded-xl");
                if (card instanceof HTMLElement) e.dataTransfer.setDragImage(card, 16, 16);
              }}
              onDragEnd={endDrag}
              title="ドラッグして並べ替え"
              aria-label={`行${i + 1}をドラッグして並べ替え`}
              className="inline-flex h-9 w-6 cursor-grab items-center justify-center rounded text-muted hover:bg-surface active:cursor-grabbing"
            >
              <GripVertical size={16} />
            </span>
            <label className="flex min-h-[40px] items-center gap-1 pr-1 text-xs font-bold">
              <input
                type="checkbox"
                checked={it.on}
                onChange={(e) => patchItem(i, { on: e.target.checked })}
                aria-label={`${it.name || `行${i + 1}`}を見積書に入れる`}
                className="h-5 w-5"
              />
              {it.kind === "text" && <Type size={14} className="text-muted" aria-label="文字の行" />}
            </label>
            <div className="relative min-w-[200px] flex-1">
              <input
                value={it.name}
                onChange={(e) => {
                  patchItem(i, { name: e.target.value });
                  if (it.kind === "item") setSuggest({ row: i, active: 0 });
                }}
                onFocus={() => it.kind === "item" && it.name.trim() && setSuggest({ row: i, active: 0 })}
                onBlur={() => setSuggest((s) => (s?.row === i ? null : s))}
                onKeyDown={(e) => {
                  if (suggest?.row !== i) return;
                  const list = suggestionsFor(it.name);
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setSuggest({ row: i, active: Math.min(suggest.active + 1, list.length - 1) });
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setSuggest({ row: i, active: Math.max(suggest.active - 1, 0) });
                  } else if (e.key === "Enter" && list[suggest.active]) {
                    e.preventDefault();
                    pickProduct(i, list[suggest.active]);
                  } else if (e.key === "Escape") setSuggest(null);
                }}
                autoComplete="off"
                placeholder={
                  it.kind === "text"
                    ? "表に入れる文字（例: ■ 特定技能への変更のとき／■ 許可後、毎月かかる費用）"
                    : "項目（一部の文字を入れると商品項目の候補が出ます）"
                }
                aria-label={it.kind === "text" ? `行${i + 1}の文字` : `行${i + 1}の項目名`}
                className={`${input} w-full`}
              />
              {/* 項目名の一部の文字から、商品項目の候補を出す（選ぶと金額・単位・課税・備考が入る） */}
              {suggest?.row === i && it.kind === "item" && it.name.trim() && suggestionsFor(it.name).length > 0 && (
                <ul
                  role="listbox"
                  aria-label="商品項目の候補"
                  className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-line bg-white p-1 shadow-lg"
                >
                  <li className="px-2 py-1 text-[10px] font-bold text-muted">商品項目の候補（選ぶと金額・単位・備考が入ります）</li>
                  {suggestionsFor(it.name).map((p, k) => (
                    <li
                      key={p.id}
                      role="option"
                      aria-selected={suggest.active === k}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        pickProduct(i, p);
                      }}
                      className={`cursor-pointer rounded-lg px-2 py-1.5 text-xs ${suggest.active === k ? "bg-brand/10" : "hover:bg-surface"}`}
                    >
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-bold">{p.name}</span>
                        <span className="tabular-nums">{p.price == null ? "—" : `${p.price.toLocaleString()}円`}</span>
                        <span className="text-muted">{p.unit}{p.taxFree ? "・非課税" : ""}</span>
                        {p.customer && <span className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-800">{p.customer}向け</span>}
                      </div>
                      {quoteProductNotes(p).length > 0 && (
                        <div className="mt-0.5 text-[10px] text-muted">備考: {quoteProductNotes(p).join("／")}</div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <button type="button" onClick={() => move(i, -1)} aria-label={`行${i + 1}を上へ`} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface">
              <ArrowUp size={14} />
            </button>
            <button type="button" onClick={() => move(i, 1)} aria-label={`行${i + 1}を下へ`} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-surface">
              <ArrowDown size={14} />
            </button>
            {it.kind === "item" && canEdit && (
              <button
                type="button"
                onClick={() => void saveAsProduct(it)}
                aria-label={`行${i + 1}を商品項目に登録`}
                title="この行を商品項目に登録（ほかの見積書でも同じ内容で入れられます）"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-brand hover:bg-brand/10"
              >
                <BookmarkPlus size={14} />
              </button>
            )}
            {/* 複製: この行の写しをすぐ下に入れる（金額・単位・備考もそのまま） */}
            <button
              type="button"
              onClick={() => onChange([...items.slice(0, i + 1), { ...it }, ...items.slice(i + 1)])}
              aria-label={`行${i + 1}を複製`}
              title="この行を複製（すぐ下に同じ行を入れます）"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-brand hover:bg-brand/10"
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              onClick={() => onChange(items.filter((_, idx) => idx !== i))}
              aria-label={`行${i + 1}を削除`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-seal hover:bg-seal/10"
            >
              <Trash2 size={14} />
            </button>
          </div>
          {isUnregistered(it) && (
            <p className="pl-7 text-[11px] font-bold text-seal">
              商品項目に登録していないため、見積書には出ません。
              {canEdit ? "右のしおりのボタンで登録するか、「商品項目から追加」で選び直してください。" : ""}
            </p>
          )}
          {it.kind === "item" && (
            <div className="flex flex-wrap items-center gap-1.5 pl-7">
              <input
                value={it.price == null ? "" : String(it.price)}
                onChange={(e) =>
                  patchItem(i, { price: e.target.value.trim() === "" ? null : (parseAmount(e.target.value) ?? 0) })
                }
                inputMode="numeric"
                placeholder="金額（税抜）"
                aria-label={`行${i + 1}の金額`}
                className={`${input} w-28 text-right tabular-nums`}
              />
              <span className="text-xs text-muted">円</span>
              <input
                value={it.unit}
                onChange={(e) => patchItem(i, { unit: e.target.value })}
                list="quote-units"
                placeholder="単位"
                aria-label={`行${i + 1}の単位`}
                className={`${input} w-28`}
              />
              <label className="flex items-center gap-1 text-[11px] text-muted">
                <input type="checkbox" checked={it.taxFree} onChange={(e) => patchItem(i, { taxFree: e.target.checked })} />
                非課税
              </label>
              {/* 商品項目に備考のパターンがあれば、トグルのボタンで選ぶ */}
              {usable && noteChoicesForItem(it, usable).length > 0 && (
                <div role="radiogroup" aria-label={`行${i + 1}の備考のパターン`} className="flex w-full flex-wrap items-center gap-1">
                  <span className="text-[11px] font-bold text-muted">備考:</span>
                  {["", ...noteChoicesForItem(it, usable)].map((n) => {
                    const on = it.note.trim() === n;
                    return (
                      <button
                        key={n || "__none"}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => patchItem(i, { note: n })}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                          on ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:border-brand/60"
                        }`}
                      >
                        {n || "備考なし"}
                      </button>
                    );
                  })}
                </div>
              )}
              <input
                value={it.note}
                onChange={(e) => patchItem(i, { note: e.target.value })}
                placeholder="備考（この行の説明。例: 変更申請のとき）"
                aria-label={`行${i + 1}の備考`}
                className={`${input} min-w-[200px] flex-1 text-xs`}
              />
            </div>
          )}
        </div>
      ))}
      <datalist id="quote-units">
        {QUOTE_UNITS.map((u) => (
          <option key={u} value={u} />
        ))}
      </datalist>
      {productMsg && (
        <p role={productMsg.ok ? "status" : "alert"} className={`text-xs font-bold ${productMsg.ok ? "text-emerald-700" : "text-seal"}`}>
          {productMsg.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {usable && usable.length > 0 && (
          <label className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-brand bg-background pl-2 text-xs font-bold text-brand">
            <PackagePlus size={14} />
            <select
              value=""
              onChange={(e) => addProduct(e.target.value)}
              aria-label="商品項目から行を追加"
              className="min-h-[34px] max-w-[420px] bg-transparent pr-2 text-xs font-bold text-brand outline-none"
            >
              <option value="">商品項目から追加…</option>
              {sortedUsable.map((p) => (
                <option key={p.id} value={p.id}>
                  {quoteProductLabel(p)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          onClick={() => onChange([...items, newQuoteItemRow()])}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-brand bg-background px-3 text-xs font-bold text-brand hover:bg-brand/5"
        >
          <Plus size={14} />
          項目の行を追加
        </button>
        <button
          type="button"
          onClick={() => onChange([...items, newQuoteTextRow()])}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-brand bg-background px-3 text-xs font-bold text-brand hover:bg-brand/5"
        >
          <Type size={14} />
          文字の行を追加
        </button>
        <Link href="/quotes/products" className="text-xs font-bold text-brand underline">
          商品項目の登録・編集
        </Link>
      </div>
    </div>
  );
}

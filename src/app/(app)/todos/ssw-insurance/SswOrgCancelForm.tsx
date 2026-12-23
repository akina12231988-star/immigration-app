"use client";

import { useState } from "react";
import { Loader2, Paperclip, Upload, X } from "lucide-react";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage } from "@/lib/errors";
import { matchesWorkerName } from "@/lib/worker-search";
import type { SswInsuranceWorker } from "@/lib/ssw-insurance";
import { sswOrgCancelTodoTitle, sswOrgCancelWarnings, type SswOrgCancel } from "@/lib/ssw-org-cancel";
import {
  SSW_ORG_CANCEL_MIGRATION,
  createSswOrgCancel,
  updateSswOrgCancel,
} from "@/lib/supabase/queries/ssw-org-cancels";
import { updateTodo } from "@/lib/supabase/queries/todos";
import { registerSswCert } from "./actions";
import { uploadSswCertFile } from "./upload-cert";

// 所属機関を指定して、解約手続きを追加する・直す枠。
// 転職した人の「前の所属機関で入った保険」を、被保険者証を見て入れる
export interface SswOrgCancelDraft {
  record?: SswOrgCancel; // 直すとき
  workerId: string;
  orgName: string;
  certNo: string;
  startOn: string;
  expiryOn: string;
  leavingOn: string;
  reuse?: { todoId: string; status?: string }; // すでにある解約手続きのTODOを使う
  moveFrom?: SswInsuranceWorker; // 外国人の保険の記録から移す
}

export const EMPTY_ORG_CANCEL_DRAFT: SswOrgCancelDraft = {
  workerId: "",
  orgName: "",
  certNo: "",
  startOn: "",
  expiryOn: "",
  leavingOn: "",
};

const INPUT =
  "min-h-[36px] w-full rounded-lg border border-border bg-background px-2 text-xs focus:border-brand focus:outline-none disabled:opacity-60";

export function SswOrgCancelForm({
  draft,
  workers,
  orgNames,
  today,
  onSaved,
  onClose,
}: {
  draft: SswOrgCancelDraft;
  workers: SswInsuranceWorker[];
  orgNames: string[];
  today: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [v, setV] = useState(draft);
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<SswOrgCancelDraft>) => setV((p) => ({ ...p, ...patch }));
  const fixedWorker = !!draft.workerId;
  const worker = workers.find((w) => w.id === v.workerId);
  const matches = query.trim() ? workers.filter((w) => matchesWorkerName(w, query)).slice(0, 30) : [];
  const values = {
    org_name: v.orgName.trim(),
    cert_no: v.certNo.normalize("NFKC").trim().toUpperCase(),
    start_on: v.startOn || null,
    expiry_on: v.expiryOn || null,
    leaving_on: v.leavingOn || null,
  };
  const ready = !!worker && !!values.org_name && !!values.cert_no && !!values.expiry_on;
  const warnings = ready ? sswOrgCancelWarnings(values, today) : [];

  const save = async () => {
    if (!ready || !worker) return;
    setBusy(true);
    setError(null);
    let created = false;
    try {
      const supabase = createClient();
      if (draft.record) {
        await updateSswOrgCancel(supabase, draft.record.id, values);
        if (draft.record.todo_id && draft.record.org_name !== values.org_name) {
          await updateTodo(supabase, draft.record.todo_id, { title: sswOrgCancelTodoTitle(values.org_name) });
        }
      } else {
        await createSswOrgCancel(
          supabase,
          { worker_id: worker.id, ...values },
          { reuse: draft.reuse, moveFrom: draft.moveFrom },
        );
      }
      created = true;
      // 画像は番号だけを付けて記録する。期限を付けると、今の所属機関での加入の期限と見分けられなくなるため
      for (const file of files) {
        const uploaded = await uploadSswCertFile(worker.id, file);
        const res = await registerSswCert({ workerId: worker.id, certNo: values.cert_no, expiryDate: "", ...uploaded });
        if (!res.ok) throw new Error(res.message);
      }
      onSaved();
    } catch (err) {
      const message = dbErrorMessage(err, SSW_ORG_CANCEL_MIGRATION, "保存に失敗しました");
      if (created) {
        window.alert(`解約手続きは保存しましたが、画像を添付できませんでした。外国人詳細から添付してください。\n\n${message}`);
        onSaved();
      } else setError(message);
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, key: "certNo" | "startOn" | "expiryOn" | "leavingOn", type = "date", placeholder = "") => (
    <label className="block">
      <span className="mb-0.5 block text-[11px] font-bold text-muted">{label}</span>
      <input
        type={type}
        value={v[key]}
        placeholder={placeholder}
        onChange={(e) => set({ [key]: e.target.value })}
        className={INPUT}
      />
    </label>
  );

  return (
    <div className="space-y-2 rounded-xl border border-brand/40 bg-brand/5 p-3">
      <p className="text-xs font-black">
        {draft.record ? "所属機関ごとの解約の内容を直す" : "所属機関を指定して解約手続きを追加"}
      </p>
      <p className="text-[11px] leading-relaxed text-muted">
        解約する保険の被保険者証を見て入れます。所属機関は、今の所属機関ではなく被保険者証の「受入企業」です。
        {draft.moveFrom
          ? "保存すると、今の保険の記録（番号・期限など）がこの所属機関の解約に移り、今の所属機関での加入手続きができるようになります。"
          : "今の所属機関での加入手続きには影響しません。"}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <span className="mb-0.5 block text-[11px] font-bold text-muted">外国人</span>
          {fixedWorker ? (
            <p className="flex min-h-[36px] items-center text-xs font-bold">{worker?.name}</p>
          ) : (
            <>
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  set({ workerId: "" });
                }}
                placeholder="氏名で検索（ふりがなでも）"
                aria-label="解約する外国人の氏名"
                className={INPUT}
              />
              {query.trim() && (
                <select
                  value={v.workerId}
                  onChange={(e) => set({ workerId: e.target.value })}
                  aria-label="解約する外国人を選ぶ"
                  className={`${INPUT} mt-1`}
                >
                  <option value="">{matches.length > 0 ? "選んでください" : "見つかりません"}</option>
                  {matches.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                      {w.birth ? `（${w.birth.replaceAll("-", "/")}生）` : ""}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>
        <label className="block">
          <span className="mb-0.5 block text-[11px] font-bold text-muted">保険に入ったときの所属機関（受入企業）</span>
          <input
            value={v.orgName}
            onChange={(e) => set({ orgName: e.target.value })}
            list="ssw-org-cancel-orgs"
            placeholder="例: 〇〇農園"
            className={INPUT}
          />
          <datalist id="ssw-org-cancel-orgs">
            {orgNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        {field("被保険者番号", "certNo", "text", "B000000000")}
        {field("保険始期（From）", "startOn")}
        {field("保険終期（To）", "expiryOn")}
        {field("その所属機関の退職日", "leavingOn")}
      </div>
      <FileDropArea
        onFiles={(list) => setFiles((prev) => [...prev, ...Array.from(list)])}
        disabled={busy}
        title="被保険者証（画像・PDF）をここにドロップ"
        dropHighlight
        className="rounded-lg border border-dashed border-border bg-background p-1"
      >
        {files.map((f, i) => (
          <span key={i} className="flex items-center gap-1 px-1 py-0.5 text-[11px]">
            <Paperclip size={11} className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1 truncate">{f.name}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
              aria-label={`${f.name}を外す`}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <label className="flex min-h-[32px] cursor-pointer items-center justify-center gap-1 text-[11px] font-bold text-brand">
          <Upload size={12} />
          被保険者証の画像をドロップ／選ぶ
          <input
            type="file"
            accept="image/*,application/pdf"
            multiple
            hidden
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              setFiles((prev) => [...prev, ...list]);
              e.target.value = "";
            }}
          />
        </label>
      </FileDropArea>
      {warnings.map((w) => (
        <p key={w} className="text-[11px] font-bold text-seal">
          ⚠ {w}
        </p>
      ))}
      {error && (
        <p role="alert" className="rounded-lg bg-seal/10 px-2 py-1.5 text-xs text-seal">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!ready || busy}
          onClick={() => void save()}
          className="flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand px-3 text-xs font-bold text-brand-foreground disabled:opacity-50"
        >
          {busy && <Loader2 size={14} className="animate-spin" />}
          {draft.record ? "保存" : "解約手続きのTODOを作成"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="min-h-[36px] rounded-lg border border-border bg-surface px-3 text-xs font-bold text-brand"
        >
          閉じる
        </button>
        {!ready && (
          <span className="text-[11px] text-muted">外国人・所属機関・被保険者番号・保険終期を入れると保存できます</span>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Check, ExternalLink, Mail, MailPlus, MonitorUp, Phone, Plus, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FileGroup } from "@/components/applications/FileGroup";
import { ExtraShipments } from "@/components/applications/ExtraShipments";
import { createClient } from "@/lib/supabase/client";
import {
  deleteExtraRequest,
  insertExtraRequest,
  listExtraRequests,
  listSupplementMails,
  registerSupplementRequestsFromMails,
  updateExtraRequest,
} from "@/lib/supabase/queries/extra-requests";
import { letterPackTrackingUrl } from "@/lib/application-prep";
import { dbErrorMessage, errorMessage } from "@/lib/errors";
import { todayStr } from "@/lib/application-alerts";
import { extraRequestDoneLabel, isExtraRequestOpen } from "@/lib/extra-request-alerts";
import {
  EXTRA_REQUEST_METHODS,
  EXTRA_REQUEST_STATUSES,
  type ApplicationExtraRequest,
  type ApplicationFile,
  type ExtraRequestMethod,
  type ExtraRequestStatus,
} from "@/types/application";

const MIGRATION = "0083_application_extra_requests.sql";
const ONLINE_MIGRATION = "0229_extra_request_online.sql";

// 審査中に入管から来る「追加資料の提出依頼」の記録。
// 書類（追加資料提出通知書）でも電話でも、来た日・審査担当者・求められた資料を残し、
// 本人からの返事を書いて、レターパックで郵送したら完了になる。
export function ExtraRequestSection({
  applicationId,
  workerId = null,
  canEdit,
  noticeFiles,
  uploading,
  onUpload,
  onDeleteFile,
  onRowsChange,
  online = false,
}: {
  applicationId: string;
  workerId?: string | null; // 追完依頼のメール（外国人に紐づいた分）を探すのに使う
  online?: boolean; // オンライン申請（追加資料の依頼はメールで来て、オンラインで提出する）
  canEdit: boolean;
  noticeFiles: ApplicationFile[]; // 「追加資料通知」として登録した通知書の画像・PDF
  uploading: boolean;
  onUpload: (list: FileList | null) => void;
  onDeleteFile: (file: ApplicationFile) => void;
  onRowsChange?: (rows: ApplicationExtraRequest[]) => void; // 折りたたみの見出しの要約（未郵送の件数）用
}) {
  const [rows, setRows] = useState<ApplicationExtraRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // 追加フォーム
  const [requestedOn, setRequestedOn] = useState(todayStr());
  const [method, setMethod] = useState<ExtraRequestMethod>(online ? "メール" : "書類");
  const [mailLink, setMailLink] = useState("");
  const [officer, setOfficer] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [items, setItems] = useState("");

  const load = () =>
    listExtraRequests(createClient(), applicationId)
      .then(setRows)
      .catch((err: unknown) => setError(dbErrorMessage(err, MIGRATION, "")));

  // 前に届いた追完依頼のメールのうち、まだ登録していないもの（この申請・この外国人に紐づいた分）を登録してから読む
  const [fromMail, setFromMail] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (canEdit) {
        try {
          const supabase = createClient();
          const mails = await listSupplementMails(supabase, { applicationId, workerId });
          const added = await registerSupplementRequestsFromMails(supabase, mails);
          if (!cancelled && added.length > 0) setFromMail(true);
        } catch {
          /* 登録できなくても、今ある依頼は読む */
        }
      }
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applicationId, workerId]);

  // 依頼の一覧が変わるたびに親へ知らせる（見出しの要約・「今やること」の判定に使う）
  useEffect(() => {
    onRowsChange?.(rows);
  }, [rows, onRowsChange]);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const row = await insertExtraRequest(createClient(), {
        application_id: applicationId,
        requested_on: requestedOn || todayStr(),
        method,
        officer: officer.trim(),
        due_on: dueOn || null,
        items: items.trim(),
        status: "本人へ依頼中",
        worker_reply: "",
        sent_on: null,
        tracking_no: "",
        note: "",
        // メールのリンクは 0229 で足した列。メールのときだけ送る（未適用でも書類・電話は記録できる）
        ...(method === "メール" ? { mail_link: mailLink.trim() } : {}),
      });
      setRows((prev) => [row, ...prev]);
      setOfficer("");
      setDueOn("");
      setItems("");
      setMailLink("");
      setOpen(false);
    } catch (err) {
      setError(dbErrorMessage(err, method === "メール" ? ONLINE_MIGRATION : MIGRATION, errorMessage(err, "保存に失敗しました")));
    } finally {
      setBusy(false);
    }
  };

  const patch = async (id: string, p: Partial<ApplicationExtraRequest>) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...p } : r)));
    try {
      await updateExtraRequest(createClient(), id, p);
    } catch (err) {
      setError(dbErrorMessage(err, ONLINE_MIGRATION, errorMessage(err, "保存に失敗しました")));
    }
  };

  // オンライン申請: 在留申請オンラインシステムで追加資料を出したら完了（郵送はしない。出した日を残す）
  const markOnline = async (r: ApplicationExtraRequest) => {
    await patch(r.id, { status: "オンラインで提出済み", sent_on: r.sent_on ?? todayStr() });
  };

  // レターパックで送ったら完了（送った日と追跡番号を残す）
  const markSent = async (r: ApplicationExtraRequest) => {
    await patch(r.id, { status: "郵送済み", sent_on: r.sent_on ?? todayStr() });
  };

  const remove = async (id: string) => {
    if (!window.confirm("この追加資料の記録を削除します。よろしいですか？")) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
    try {
      await deleteExtraRequest(createClient(), id);
    } catch (err) {
      setError(errorMessage(err, "削除に失敗しました"));
    }
  };

  const INPUT =
    "min-h-[40px] w-full rounded-xl border border-border bg-surface px-3 text-sm focus:border-brand focus:outline-none";
  const CELL =
    "w-full rounded-lg border border-border bg-background px-2 py-1 text-xs focus:border-brand focus:outline-none";

  return (
    <div>
      <p className="mb-3 text-[11px] leading-relaxed text-muted">
        入管から追加資料を求められたときに記録します。書類（追加資料提出通知書）でも電話でも、
        来た日・審査担当者・求められた資料を残してください。
        本人からの返事を書き、レターパックで送って追跡番号を入れると完了になります。
        オンライン申請でメールで来たときは、来かたを「メール」にしてメールが来た日とメールのリンクを残し、
        在留申請オンラインシステムで追加資料を出したら「オンラインで提出した（完了）」を押します（郵送は要りません）。
        資料を何回かに分けて送ったときは「郵送を追加」で、いつ・何を・どの追跡番号で送ったかを1回ずつ残せます。
        入管から「追完依頼」のメールが届いたときは、自動で「メール」の依頼として登録します（期限・依頼の内容はメールから読めた分だけ入ります）。
      </p>
      {fromMail && (
        <p className="mb-2 rounded-lg bg-status-notice-bg px-3 py-2 text-xs font-bold text-status-notice-fg">
          追完依頼のメールが届いていたので、追加資料の依頼として登録しました。期限・求められた資料をメールで確かめて直してください。
        </p>
      )}

      {error && (
        <p role="alert" className="mb-2 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          {error}
        </p>
      )}

      {canEdit && (
        <Button
          variant="secondary"
          icon={<Plus size={16} />}
          onClick={() => setOpen((v) => !v)}
          className="mb-3"
        >
          追加資料の依頼を記録
        </Button>
      )}

      {canEdit && open && (
        <div className="mb-3 rounded-xl border border-border p-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted">{method === "メール" ? "メールが来た日" : "依頼が来た日"}</span>
              <input
                type="date"
                value={requestedOn}
                onChange={(e) => setRequestedOn(e.target.value)}
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted">来かた</span>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as ExtraRequestMethod)}
                className={INPUT}
              >
                {EXTRA_REQUEST_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            {method === "メール" && (
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[11px] font-bold text-muted">メールのリンク（Gmail で開いたメールのアドレスを貼る）</span>
                <input
                  value={mailLink}
                  onChange={(e) => setMailLink(e.target.value)}
                  placeholder="https://mail.google.com/mail/u/0/#inbox/…"
                  className={INPUT}
                />
              </label>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted">審査担当者（入管）</span>
              <input
                value={officer}
                onChange={(e) => setOfficer(e.target.value)}
                placeholder="例: ◯◯ 様"
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-muted">提出期限</span>
              <input
                type="date"
                value={dueOn}
                onChange={(e) => setDueOn(e.target.value)}
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-[11px] font-bold text-muted">求められた資料</span>
              <textarea
                rows={2}
                value={items}
                onChange={(e) => setItems(e.target.value)}
                placeholder="例: 履歴書、直近3か月の給与明細"
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:border-brand focus:outline-none"
              />
            </label>
          </div>
          <Button fullWidth className="mt-3" disabled={busy} onClick={() => void add()}>
            {busy ? "保存中…" : "この内容で記録する"}
          </Button>
        </div>
      )}

      {/* 書類で来た場合の「追加資料提出通知書」そのもの */}
      <div className="mb-3">
        <FileGroup
          label="追加資料提出通知書（書類で来た場合）"
          files={noticeFiles}
          uploading={uploading}
          multiple
          onSelect={onUpload}
          onDelete={canEdit ? onDeleteFile : undefined}
        />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl bg-background p-4 text-center text-xs text-muted">
          追加資料の依頼はまだありません。
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((r) => {
            const done = !isExtraRequestOpen(r);
            const byMail = r.method === "メール";
            return (
              <div
                key={r.id}
                className={`rounded-xl border p-3 ${done ? "border-status-approved-fg/40 bg-status-approved-bg/30" : "border-border bg-background"}`}
              >
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="flex items-center gap-1 font-bold">
                    {r.method === "電話" ? <Phone size={13} /> : byMail ? <Mail size={13} /> : <MailPlus size={13} />}
                    {r.method}で依頼
                  </span>
                  <span className="tabular-nums text-muted">{r.requested_on}</span>
                  {r.due_on && (
                    <span className="rounded-full bg-status-notice-bg px-2 py-0.5 font-bold text-status-notice-fg">
                      期限 {r.due_on}
                    </span>
                  )}
                  {done && (
                    <span className="flex items-center gap-1 rounded-full bg-status-approved-bg px-2 py-0.5 font-bold text-status-approved-fg">
                      <Check size={12} />
                      {extraRequestDoneLabel(r)}
                    </span>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void remove(r.id)}
                      aria-label="この記録を削除"
                      className="ml-auto text-seal"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {byMail && (
                    <label className="flex flex-col gap-1 sm:col-span-2">
                      <span className="text-[11px] text-muted">メールのリンク</span>
                      <span className="flex items-center gap-1.5">
                        {canEdit ? (
                          <input
                            defaultValue={r.mail_link ?? ""}
                            onBlur={(e) => {
                              if (e.target.value.trim() !== (r.mail_link ?? ""))
                                void patch(r.id, { mail_link: e.target.value.trim() });
                            }}
                            placeholder="https://mail.google.com/…"
                            className={CELL}
                          />
                        ) : (
                          <span className="min-w-0 flex-1 truncate text-xs">{r.mail_link || "—"}</span>
                        )}
                        {r.mail_link && (
                          <a
                            href={r.mail_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold text-brand"
                          >
                            <ExternalLink size={12} />
                            メールを開く
                          </a>
                        )}
                      </span>
                    </label>
                  )}
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">審査担当者</span>
                    {canEdit ? (
                      <input
                        defaultValue={r.officer}
                        onBlur={(e) => {
                          if (e.target.value !== r.officer)
                            void patch(r.id, { officer: e.target.value.trim() });
                        }}
                        className={CELL}
                      />
                    ) : (
                      <span className="text-xs">{r.officer || "—"}</span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">今の対応状況</span>
                    {canEdit ? (
                      <select
                        value={r.status}
                        onChange={(e) =>
                          void patch(r.id, { status: e.target.value as ExtraRequestStatus })
                        }
                        className={`${CELL} font-bold`}
                      >
                        {EXTRA_REQUEST_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-bold">{r.status}</span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-[11px] text-muted">求められた資料</span>
                    {canEdit ? (
                      <textarea
                        rows={2}
                        defaultValue={r.items}
                        onBlur={(e) => {
                          if (e.target.value !== r.items)
                            void patch(r.id, { items: e.target.value });
                        }}
                        className={CELL}
                      />
                    ) : (
                      <span className="whitespace-pre-wrap text-xs">{r.items || "—"}</span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    <span className="text-[11px] text-muted">本人からの返事・受け取った内容</span>
                    {canEdit ? (
                      <textarea
                        rows={2}
                        defaultValue={r.worker_reply}
                        onBlur={(e) => {
                          if (e.target.value !== r.worker_reply)
                            void patch(r.id, { worker_reply: e.target.value });
                        }}
                        placeholder="例: Messengerで写真が届いた（8/20）。原本は郵送で受け取り"
                        className={CELL}
                      />
                    ) : (
                      <span className="whitespace-pre-wrap text-xs">{r.worker_reply || "—"}</span>
                    )}
                  </label>
                </div>

                {/* オンライン申請: オンラインシステムで出したら完了（郵送しない） */}
                {byMail && (
                  <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] text-muted">オンラインで提出した日</span>
                      {canEdit ? (
                        <input
                          type="date"
                          value={r.sent_on ?? ""}
                          onChange={(e) => void patch(r.id, { sent_on: e.target.value || null })}
                          className={`${CELL} w-36`}
                        />
                      ) : (
                        <span className="text-xs tabular-nums">{r.sent_on ?? "—"}</span>
                      )}
                    </label>
                    {canEdit && !done && (
                      <button
                        type="button"
                        onClick={() => void markOnline(r)}
                        className="flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground"
                      >
                        <MonitorUp size={12} />
                        オンラインで提出した（完了）
                      </button>
                    )}
                  </div>
                )}
                {/* 入管への郵送（レターパック）。送ったら完了。メールで来た依頼は、郵送の記録がある時だけ出す */}
                {(!byMail || r.tracking_no || (r.shipments?.length ?? 0) > 0) && (
                <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border pt-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">郵送した日</span>
                    {canEdit ? (
                      <input
                        type="date"
                        value={r.sent_on ?? ""}
                        onChange={(e) => void patch(r.id, { sent_on: e.target.value || null })}
                        className={`${CELL} w-36`}
                      />
                    ) : (
                      <span className="text-xs tabular-nums">{r.sent_on ?? "—"}</span>
                    )}
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-muted">レターパックの追跡番号</span>
                    {canEdit ? (
                      <input
                        defaultValue={r.tracking_no}
                        onBlur={(e) => {
                          if (e.target.value !== r.tracking_no)
                            void patch(r.id, { tracking_no: e.target.value.trim() });
                        }}
                        placeholder="例: 1234 5678 9012"
                        className={`${CELL} w-48 tabular-nums`}
                      />
                    ) : (
                      <span className="text-xs tabular-nums">{r.tracking_no || "—"}</span>
                    )}
                  </label>
                  {r.tracking_no && (
                    <a
                      href={letterPackTrackingUrl(r.tracking_no)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-brand"
                    >
                      <ExternalLink size={12} />
                      配達状況
                    </a>
                  )}
                  {canEdit && !done && (
                    <button
                      type="button"
                      onClick={() => void markSent(r)}
                      className="flex items-center gap-1 rounded-lg bg-brand px-3 py-1.5 text-[11px] font-bold text-brand-foreground"
                    >
                      <Truck size={12} />
                      レターパックで送った（完了）
                    </button>
                  )}
                </div>
                )}
                {/* 資料を分けて送ったとき（2回目以降）の郵送の記録 */}
                {(!byMail || (r.shipments?.length ?? 0) > 0) && (
                <ExtraShipments
                  requestId={r.id}
                  value={r.shipments}
                  canEdit={canEdit}
                  onSaved={(next) =>
                    setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, shipments: next } : x)))
                  }
                />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

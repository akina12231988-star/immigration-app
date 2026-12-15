"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { CopyButton } from "@/components/ui/CopyButton";
import { createClient } from "@/lib/supabase/client";
import { dbErrorMessage, errorMessage } from "@/lib/errors";
import { gmailLinkForAccount } from "@/lib/mail-format";
import {
  buildMailTable,
  displayStatus,
  MAIL_TABLE_STATUSES,
  mailTableRowKey,
  mailTableRowKeys,
  type MailTableOverride,
  type MailTableRow,
} from "@/lib/immigration-mail-table";
import {
  listMailsForTable,
  listMailTableOverrides,
  saveMailTableOverride,
} from "@/lib/supabase/queries/mail-notifications";
import { listPrepChecklistBriefs } from "@/lib/supabase/queries/application-prep";
import { isStampFeePayer, stampFeePayerLabel, type StampFeePayer } from "@/lib/stamp-fee";
import { PAYEASY_PAYER } from "@/lib/payeasy-name";
import {
  isPastExamination,
  mailApprovalPlan,
  type MailApprovalApp,
  type MailApprovalRow,
  type MailApprovalSkip,
  type MailApprovalWorker,
} from "@/lib/mail-approval";

type ApprovedApp = { id: string; name: string };
import { approvalPatch, advanceSituationOnApproval } from "@/lib/application-approval";
import { updateApplicationRow } from "@/lib/supabase/queries/applications";
import { todayStr } from "@/lib/application-alerts";

// 入管メール通知を「申請1件＝1行」の表で見る（スプレッドシート「申請一覧」と同じまとめ方）。
// 表はメールから毎回組み立てるので、新しいメールが届けば開き直す（または「最新にする」）だけで更新される。
// 状態とメモは手で直せる（mail_table_overrides。0222）

const OVERRIDE_MIGRATION = "0222_mail_table_overrides.sql";

function statusClass(s: string): string {
  if (s === "完了") return "bg-status-approved-bg text-status-approved-fg";
  if (s === "入金済・受領待ち") return "bg-brand/10 text-brand";
  if (s === "納付待ち") return "bg-seal/10 text-seal";
  return "bg-status-notice-bg text-status-notice-fg";
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const STAFF_STORAGE_KEY = "mail-table-staff";
const NO_STAFF = "（担当なし）";
// 担当者名の空白の違いは同じ人とみる（「市原 彩奈」と「市原彩奈」）
const staffKey = (s: string | null | undefined) => (s ?? "").replace(/[\s　]/g, "");

type StatusFilter = "進行中" | "すべて" | (typeof MAIL_TABLE_STATUSES)[number];

export function MailApplicationTable({ gmailAccount, canEdit }: { gmailAccount: string; canEdit: boolean }) {
  const [rows, setRows] = useState<MailTableRow[] | null>(null);
  const [overrides, setOverrides] = useState<Map<string, MailTableOverride>>(new Map());
  const [overrideReady, setOverrideReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("進行中");
  const [query, setQuery] = useState("");
  // 担当者で絞る（'' = 全員、NO_STAFF = 担当なし）。選んだ担当はこのブラウザに覚えておく
  const [staff, setStaffState] = useState("");
  useEffect(() => {
    const v = window.localStorage.getItem(STAFF_STORAGE_KEY) ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 開いたときに覚えておいた担当を戻す
    if (v) setStaffState(v);
  }, []);
  const setStaff = (v: string) => {
    setStaffState(v);
    if (v) window.localStorage.setItem(STAFF_STORAGE_KEY, v);
    else window.localStorage.removeItem(STAFF_STORAGE_KEY);
  };
  // 収入印紙代の負担（外国人ID → いちばん新しい申請準備で選んだ負担。'' = 未設定）。
  // 申請準備の詳細で選んだものをそのまま出す。申請準備が無い人は鍵が無い（「—」）
  const [stampPayers, setStampPayers] = useState<Record<string, StampFeePayer | "">>({});
  // 納付待ちになって許可済（在留カード受け取り待ち）に進めた申請の申請人（知らせる）
  const [approvedApps, setApprovedApps] = useState<ApprovedApp[]>([]);
  // 納付待ちになったが、どの申請か確かめられず許可済に進めなかったもの（手で進めてもらう）
  const [skippedApprovals, setSkippedApprovals] = useState<MailApprovalSkip[]>([]);

  // 入管メールで状態が「納付待ち」以降になった申請を、申請一覧の審査中から「許可済」（在留カード受け取り待ち）に進める。
  // 開いたとき（前に納付待ちになった分も）と、状態を手で納付待ちなどにしたときに見る。編集できる人だけ
  const syncApprovals = async (list: MailApprovalRow[]) => {
    if (!canEdit || !list.some((r) => isPastExamination(r.status))) return;
    try {
      const supabase = createClient();
      // 仮番号で決まった申請がもう許可済かも見るので、取下げ以外の申請を全部読む
      const { data, error: appErr } = await supabase
        .from("immigration_applications")
        .select("id, worker_id, status, approved, name, online_temp_no, online_card_no")
        .neq("status", "取下げ");
      if (appErr) throw appErr;
      const apps: MailApprovalApp[] = (
        (data ?? []) as {
          id: string;
          worker_id: string | null;
          status: string;
          approved: boolean | null;
          name: string | null;
          online_temp_no?: string | null;
          online_card_no?: string | null;
        }[]
      ).map((a) => ({
        id: a.id,
        workerId: a.worker_id,
        status: a.status,
        approved: !!a.approved,
        name: a.name ?? "",
        tempNo: a.online_temp_no ?? "",
        cardNo: a.online_card_no ?? "",
      }));
      let workers: MailApprovalWorker[] = [];
      if (list.some((r) => isPastExamination(r.status) && r.card)) {
        const { data: ws } = await supabase.from("workers").select("id, residence_card_no");
        workers = ((ws ?? []) as { id: string; residence_card_no: string | null }[]).map((w) => ({
          id: w.id,
          cardNo: w.residence_card_no ?? "",
        }));
      }
      const plan = mailApprovalPlan(list, apps, workers);
      const done: ApprovedApp[] = [];
      for (const t of plan.targets) {
        const saved = await updateApplicationRow(supabase, t.app.id, approvalPatch(todayStr()));
        if (saved.status !== "許可済") throw new Error(`${t.app.name || t.applicant} の申請を許可済にできませんでした`);
        // 特定技能の更新の許可なら、外国人の只今の状況を「更新」に進める（申請一覧の「許可が降りた」と同じ）
        await advanceSituationOnApproval(supabase, t.app.workerId);
        done.push({ id: t.app.id, name: saved.name || t.app.name || t.applicant || "（氏名なし）" });
      }
      if (done.length > 0)
        setApprovedApps((prev) => [...prev.filter((p) => !done.some((d) => d.id === p.id)), ...done]);
      if (plan.skipped.length > 0)
        setSkippedApprovals((prev) => [
          ...prev.filter((p) => !plan.skipped.some((x) => x.applicant === p.applicant)),
          ...plan.skipped,
        ]);
    } catch (err) {
      setError(errorMessage(err, "申請を許可済にできませんでした"));
    }
  };
  const approvalRowOf = (r: MailTableRow, status: string): MailApprovalRow => ({
    applicationId: r.applicationId,
    workerId: r.workerId,
    status,
    applicant: r.applicant,
    prov: r.prov,
    card: r.card,
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    let built: MailTableRow[] = [];
    let ovMap = new Map<string, MailTableOverride>();
    try {
      const mails = await listMailsForTable(createClient());
      built = buildMailTable(mails);
      setRows(built);
    } catch (err) {
      setError(errorMessage(err, "メールの読み込みに失敗しました"));
    }
    try {
      const briefs = await listPrepChecklistBriefs(createClient());
      const map: Record<string, StampFeePayer | ""> = {};
      for (const [workerId, list] of Object.entries(briefs)) {
        // 新しい順で、負担を選んである最初の準備リスト（請求書作成と同じ選び方）
        const v = list.map((l) => (l.stamp_fee_payer ?? "").trim()).find((x) => isStampFeePayer(x)) ?? "";
        map[workerId] = isStampFeePayer(v) ? v : "";
      }
      setStampPayers(map);
    } catch {
      // 読めなくても表は見られる（印紙代の欄が「—」になるだけ）
      setStampPayers({});
    }
    try {
      const list = await listMailTableOverrides(createClient());
      ovMap = new Map(list.map((o) => [o.key, o]));
      setOverrides(ovMap);
      setOverrideReady(true);
    } catch {
      // 0222 が未適用でも表は見られる（状態・メモの手直しだけできない）
      setOverrideReady(false);
    }
    setLoading(false);
    const ovOf = (r: MailTableRow) => mailTableRowKeys(r).map((k) => ovMap.get(k)).find(Boolean) ?? null;
    await syncApprovals(built.map((r) => approvalRowOf(r, displayStatus(r, ovOf(r)))));
  };
  useEffect(() => {
    void Promise.resolve().then(load);
    // 開いたときに1回だけ読む（load は canEdit を見るが、開いている間に変わらない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const overrideOf = (r: MailTableRow): MailTableOverride | null => {
    for (const k of mailTableRowKeys(r)) {
      const o = overrides.get(k);
      if (o) return o;
    }
    return null;
  };

  const save = async (r: MailTableRow, patch: { status?: string; memo?: string }) => {
    const cur = overrideOf(r);
    const key = cur?.key ?? mailTableRowKey(r);
    if (!key) return;
    try {
      const saved = await saveMailTableOverride(createClient(), {
        key,
        status: patch.status ?? cur?.status ?? "",
        memo: patch.memo ?? cur?.memo ?? "",
      });
      setOverrides((prev) => new Map(prev).set(saved.key, saved));
    } catch (err) {
      setError(dbErrorMessage(err, OVERRIDE_MIGRATION, "保存に失敗しました"));
      return;
    }
    // 状態を手で「納付待ち」などにしたら、その申請を許可済（在留カード受け取り待ち）に進める
    if (patch.status) await syncApprovals([approvalRowOf(r, patch.status)]);
  };

  const statusMatches = (r: MailTableRow) => {
    const st = displayStatus(r, overrideOf(r));
    if (filter === "進行中" && st === "完了") return false;
    if (filter !== "進行中" && filter !== "すべて" && st !== filter) return false;
    return true;
  };

  // 担当者の一覧（いま選んでいる状態で何件あるか）
  const staffOptions = useMemo(() => {
    const c = new Map<string, number>();
    for (const r of rows ?? []) {
      const k = staffKey(r.staff) || NO_STAFF;
      if (!c.has(k)) c.set(k, 0);
      if (statusMatches(r)) c.set(k, (c.get(k) ?? 0) + 1);
    }
    return [...c.entries()].sort((a, b) => (a[0] === NO_STAFF ? 1 : b[0] === NO_STAFF ? -1 : a[0].localeCompare(b[0], "ja")));
    // statusMatches は overrides・filter に依存する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, overrides, filter]);

  const visible = useMemo(() => {
    if (!rows) return [];
    const q = query.replace(/[\s　]/g, "").toLowerCase();
    return rows.filter((r) => {
      if (!statusMatches(r)) return false;
      if (staff && (staffKey(r.staff) || NO_STAFF) !== staff) return false;
      if (!q) return true;
      return [r.applicant, r.receipt, r.card, r.prov, r.staff, overrideOf(r)?.memo ?? ""]
        .join(" ")
        .replace(/[\s　]/g, "")
        .toLowerCase()
        .includes(q);
    });
    // overrideOf は overrides に依存する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, overrides, filter, query, staff]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of rows ?? []) {
      const st = displayStatus(r, overrideOf(r)) || "（不明）";
      c[st] = (c[st] ?? 0) + 1;
    }
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, overrides]);

  if (rows === null) {
    return (
      <Card className="p-6 text-center text-sm text-muted">
        {error ?? (
          <span className="inline-flex items-center gap-2">
            <Loader2 size={16} className="animate-spin" />
            メールを読み込んでいます…
          </span>
        )}
      </Card>
    );
  }

  const th = "whitespace-nowrap px-2 py-1.5 text-left text-[11px] font-bold text-muted";
  const td = "whitespace-nowrap px-2 py-1.5 align-top";
  const filters: StatusFilter[] = ["進行中", ...MAIL_TABLE_STATUSES, "すべて"];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-xs font-bold ${filter === f ? "bg-brand text-brand-foreground" : "bg-surface text-muted hover:bg-background"}`}
          >
            {f}
            {f !== "進行中" && f !== "すべて" && counts[f] ? <span className="ml-1 tabular-nums">{counts[f]}</span> : null}
          </button>
        ))}
        <select
          value={staff}
          onChange={(e) => setStaff(e.target.value)}
          aria-label="担当者で絞る"
          className={`min-h-[32px] rounded-lg border px-2 text-xs font-bold ${staff ? "border-brand bg-brand/10 text-brand" : "border-border bg-surface text-muted"}`}
        >
          <option value="">担当：全員</option>
          {staff && !staffOptions.some(([k]) => k === staff) && <option value={staff}>担当：{staff}（0）</option>}
          {staffOptions.map(([k, n]) => (
            <option key={k} value={k}>
              担当：{k}（{n}）
            </option>
          ))}
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="氏名・受付番号・在留カード番号で探す"
          className="min-h-[32px] min-w-[200px] flex-1 rounded-lg border border-border bg-surface px-2.5 text-xs"
        />
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-bold text-brand disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          最新にする
        </button>
      </div>
      {error && <p className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">{error}</p>}
      {!overrideReady && (
        <p className="rounded-lg bg-status-notice-bg px-3 py-2 text-xs text-status-notice-fg">
          状態・メモを手で直すには、マイグレーション {OVERRIDE_MIGRATION} の適用が必要です（表は見られます）。
        </p>
      )}
      <p className="text-[11px] text-muted">
        入管のオンライン申請メール（仮番号・受付番号・審査完了・受領方法変更）と手数料の決済メールを、申請ごとに1行にまとめています。{visible.length}件
        。状態が「納付待ち」以降になった申請は、申請一覧で審査中なら「許可済」（在留カード受け取り待ち）に自動で進めます。
      </p>
      {approvedApps.length > 0 && (
        <p className="rounded-lg bg-status-approved-bg px-3 py-2 text-xs font-bold text-status-approved-fg">
          納付待ちになったので、次の申請を「許可済」（在留カード受け取り待ち）に進めました。違う申請だったら、開いて確かめてください：
          {approvedApps.map((a, i) => (
            <Fragment key={a.id}>
              {i > 0 && "・"}
              <Link href={`/applications/${a.id}`} className="underline">
                {a.name}
              </Link>
            </Fragment>
          ))}
        </p>
      )}
      {skippedApprovals.length > 0 && (
        <div className="rounded-lg bg-status-notice-bg px-3 py-2 text-xs text-status-notice-fg">
          <p className="font-bold">
            納付待ちになりましたが、どの申請か確かめられなかったので許可済に進めていません。申請一覧で該当の申請を開き「入管から許可がおりた通知あり」を押してください。
          </p>
          <ul className="mt-1 list-disc pl-5">
            {skippedApprovals.map((x) => (
              <li key={x.applicant}>
                {x.applicant || "（氏名なし）"}：{x.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[2200px] border-collapse text-xs">
          <thead className="border-b border-border bg-background">
            <tr>
              {["申請人", "状態", "受付番号", "担当", "在留カード番号", "申請種別", "受付日", "仮番号", "審査完了日", "許可内容", "手数料", "印紙代", "支払期限", "決済の氏名（ペイジー）", "入金日", "メモ", "在留期限", "受領方法", "最新メール", "更新日時"].map((h) => (
                <th key={h} className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const ov = overrideOf(r);
              const st = displayStatus(r, ov);
              const rowKey = r.latestMailId;
              return (
                <tr key={rowKey} className={`border-b border-border/60 ${r.unread > 0 ? "bg-brand/5" : ""}`}>
                  <td className={`${td} font-bold`}>
                    {r.unread > 0 && <span className="mr-1 inline-block h-2 w-2 rounded-full bg-seal align-middle" title="未読のメールあり" />}
                    {r.applicationId ? (
                      <Link href={`/applications/${r.applicationId}`} className="text-brand hover:underline">
                        {r.applicant || "（氏名なし）"}
                      </Link>
                    ) : (
                      r.applicant || <span className="text-muted">（氏名なし）</span>
                    )}
                  </td>
                  <td className={td}>
                    <select
                      value={st}
                      disabled={!canEdit || !overrideReady}
                      onChange={(e) => void save(r, { status: e.target.value })}
                      className={`rounded-full border-0 px-2 py-0.5 text-[11px] font-bold ${statusClass(st)}`}
                    >
                      {!st && <option value="">—</option>}
                      {MAIL_TABLE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {r.receipt}
                    {r.receipt && <CopyButton value={r.receipt} label="受付番号をコピー" size={11} />}
                  </td>
                  <td className={td}>{r.staff}</td>
                  <td className={`${td} tabular-nums`}>
                    {r.card}
                    {r.card && <CopyButton value={r.card} label="在留カード番号をコピー" size={11} />}
                  </td>
                  <td className={`${td} max-w-[180px] truncate`} title={r.appType}>
                    {r.appType}
                  </td>
                  <td className={`${td} tabular-nums`}>{r.acceptDate}</td>
                  <td className={`${td} tabular-nums text-muted`}>{r.prov}</td>
                  <td className={`${td} tabular-nums`}>{r.examDoneDate}</td>
                  <td className={`${td} max-w-[180px] truncate`} title={r.permit}>
                    {r.permit}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{r.fee ? Number(r.fee).toLocaleString("ja-JP") : ""}</td>
                  <td className={td}>
                    <StampPayerCell workerId={r.workerId} payer={r.workerId ? stampPayers[r.workerId] : undefined} />
                  </td>
                  <td className={`${td} tabular-nums`}>{r.payDue}</td>
                  <td className={td}>
                    <PayeasyNameCell />
                  </td>
                  <td className={`${td} tabular-nums`}>{r.paidDate}</td>
                  <td className={td}>
                    <MemoInput value={ov?.memo ?? ""} disabled={!canEdit || !overrideReady} onSave={(memo) => void save(r, { memo })} />
                  </td>
                  <td className={`${td} tabular-nums`}>{r.expiry}</td>
                  <td className={td}>{r.pickup}</td>
                  <td className={td}>
                    {r.latestLink ? (
                      <a
                        href={gmailLinkForAccount(r.latestLink, gmailAccount)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-brand hover:underline"
                      >
                        <ExternalLink size={12} />
                        Gmailで開く
                      </a>
                    ) : null}
                  </td>
                  <td className={`${td} tabular-nums text-muted`}>{formatDateTime(r.updatedAt)}</td>
                </tr>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={20} className="px-3 py-6 text-center text-xs text-muted">
                  該当する申請はありません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function MemoInput({ value, disabled, onSave }: { value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      value={draft ?? value}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) onSave(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      placeholder="メモ"
      className="w-[220px] rounded-lg border border-border bg-background px-2 py-1 text-xs"
    />
  );
}

// 収入印紙代の負担（申請準備の詳細で選んだもの）。押すと申請準備を開く
function StampPayerCell({ workerId, payer }: { workerId: string | null; payer: StampFeePayer | "" | undefined }) {
  if (!workerId || payer === undefined) return <span className="text-muted">—</span>;
  const cls =
    payer === "会社負担"
      ? "bg-brand/10 text-brand"
      : payer === "本人負担" || payer === "会社立替"
        ? "bg-status-approved-bg text-status-approved-fg"
        : "bg-seal/10 text-seal";
  return (
    <Link
      href={`/workers/${workerId}/application-prep`}
      title="申請準備を開く（収入印紙代の負担はここで選びます）"
      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold hover:underline ${cls}`}
    >
      {stampFeePayerLabel(payer)}
    </Link>
  );
}

// 決済（銀行決済・ATM（ペイジー））の画面で入れる氏名。審査完了のあと、姓・名・姓（カナ）・名（カナ）を全角で1つずつコピーする。
// 決済するのはいつも同じ人なので、どの申請でも決済する人の氏名（PAYEASY_PAYER）を出す
export function PayeasyNameCell() {
  const n = PAYEASY_PAYER;
  const rows: [string, string][] = [
    ["姓", n.sei],
    ["名", n.mei],
    ["姓（カナ）", n.seiKana],
    ["名（カナ）", n.meiKana],
  ];
  return (
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-1.5 gap-y-0.5 whitespace-nowrap">
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <span className="text-[10px] text-muted">{label}</span>
          <span className="flex items-center gap-1">
            <span>{value}</span>
            <CopyButton value={value} label={`${label}をコピー`} size={11} />
          </span>
        </Fragment>
      ))}
    </div>
  );
}

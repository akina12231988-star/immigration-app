"use client";

import { errorMessage } from "@/lib/errors";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  Camera,
  Check,
  ChevronRight,
  FileUp,
  ImagePlus,
  RotateCcw,
  Search,
  SearchX,
} from "lucide-react";
import { FileDropArea } from "@/components/ui/FileDropArea";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useApplications } from "@/lib/application-store";
import { createClient } from "@/lib/supabase/client";
import { uploadApplicationFile } from "@/lib/application-files";
import { findApplicationsByNumber } from "@/lib/application-number";
import {
  advanceSituationOnApproval,
  approvalPatch,
  canMarkApproved,
} from "@/lib/application-approval";
import { todayStr } from "@/lib/application-alerts";
import type { Application } from "@/types/application";
import { STAMP_FEE_CHOICES, stampFeeAmountLabel, stampFeeChoiceOf, type StampFeeMethodChoice } from "@/lib/stamp-fee-choice";
import { stampFeePayerLabel, type StampFeePayer } from "@/lib/stamp-fee";
import { stampPayersForApplications } from "@/lib/supabase/queries/stamp-payer";
import { dbErrorMessage } from "@/lib/errors";
import { buildMailTable, mailFeeForWorker, type MailTableRow } from "@/lib/immigration-mail-table";
import { listMailsForTable } from "@/lib/supabase/queries/mail-notifications";

// 通知書が届いたときの流れ:
// ① 通知書を撮影 → ② 受付番号で検索して名前をヒットさせる →
// ③ その申請に通知書画像を登録（状態が「通知書到着」に進む）→ ④ 詳細で許可済みにする
export function NoticeSearch() {
  const { applications, updateApplication } = useApplications();
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [noticeFile, setNoticeFile] = useState<File | null>(null);
  const [noticePreview, setNoticePreview] = useState<string | null>(null);
  const [manualNumber, setManualNumber] = useState("");
  const [searched, setSearched] = useState(false);
  // 数字だけでも探せるようにしたため、当てはまる申請が複数になることがある。
  // 1件なら今までどおりそのまま出し、複数なら選んでもらう
  const [matches, setMatches] = useState<Application[]>([]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = matches.find((a) => a.id === pickedId) ?? (matches.length === 1 ? matches[0] : null);
  // 検索した時点の申請ではなく、保存後の最新の申請を出す（収入印紙代を選んだらすぐ反映させる）
  const result = picked ? (applications.find((a) => a.id === picked.id) ?? picked) : null;
  const [attachState, setAttachState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [approved, setApproved] = useState(false);
  // 収入印紙代（許可された在留期間の金額を選んで保存する）と、その負担（申請準備で選んだもの）
  // 申請方法の切り替え（申請ごと）。選んでいなければ、保存済みの金額がオンラインの金額ならオンライン
  const [stampMethodPick, setStampMethodPick] = useState<{ id: string; method: StampFeeMethodChoice } | null>(null);
  const [stampSaving, setStampSaving] = useState(false);
  const [stampError, setStampError] = useState<{ id: string; message: string } | null>(null);
  const [stampPayers, setStampPayers] = useState<Record<string, StampFeePayer | "">>({});
  const resultId = result?.id ?? "";
  // 入管メール（手数料の決済メール）に書かれた決済手数料込みの金額（オンライン申請の印紙代はこれを使う）
  const [mailRows, setMailRows] = useState<MailTableRow[] | null>(null);
  const mailFee = result?.workerId && mailRows ? mailFeeForWorker(mailRows, result.workerId, result.id) : null;
  const stampMethod: StampFeeMethodChoice =
    stampMethodPick && stampMethodPick.id === resultId
      ? stampMethodPick.method
      : result?.method === "オンライン" || (mailFee != null && result?.stampFeeAmount === mailFee)
        ? "オンライン"
        : (stampFeeChoiceOf(result?.stampFeeAmount)?.method ?? "窓口");
  const setStampMethod = (method: StampFeeMethodChoice) => setStampMethodPick({ id: resultId, method });
  const stampPayer: StampFeePayer | "" | null = resultId in stampPayers ? stampPayers[resultId] : null;
  // 入管メールは申請がヒットしたときに一度だけ読む
  useEffect(() => {
    if (!resultId || mailRows) return;
    let cancelled = false;
    listMailsForTable(createClient())
      .then((mails) => {
        if (!cancelled) setMailRows(buildMailTable(mails));
      })
      .catch(() => {
        if (!cancelled) setMailRows([]);
      });
    return () => {
      cancelled = true;
    };
  }, [resultId, mailRows]);
  useEffect(() => {
    if (!result || result.id in stampPayers) return;
    let cancelled = false;
    const id = result.id;
    stampPayersForApplications(createClient(), [result])
      .then((m) => {
        if (!cancelled) setStampPayers((prev) => ({ ...prev, [id]: m[id] ?? "" }));
      })
      .catch(() => {
        if (!cancelled) setStampPayers((prev) => ({ ...prev, [id]: "" }));
      });
    return () => {
      cancelled = true;
    };
    // 申請を選び直したときだけ読む
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultId]);

  async function saveStampFee(amount: number | null) {
    if (!result) return;
    setStampSaving(true);
    setStampError(null);
    try {
      await updateApplication(result.id, { stampFeeAmount: amount });
    } catch (err) {
      setStampError({ id: result.id, message: dbErrorMessage(err, "0213_application_stamp_fee_amount.sql", "印紙代の保存に失敗しました") });
    } finally {
      setStampSaving(false);
    }
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setNoticeFile(file);
    setNoticePreview(URL.createObjectURL(file));
    // スマホのカメラで撮った写真は、検索している間に一時ファイルが読めなくなり、
    // 登録のときに「Failed to fetch」になることがある。選んだ時点でアプリの中に読み込んでおく
    void file
      .arrayBuffer()
      .then((buf) => setNoticeFile(new File([buf], file.name, { type: file.type, lastModified: file.lastModified })))
      .catch(() => undefined);
  }

  function runSearch() {
    const number = manualNumber.trim();
    if (!number) return;
    // 「福熊C10685号」でも「10685」でも見つかる
    const found = findApplicationsByNumber(applications, number);
    setMatches(found);
    setPickedId(found.length === 1 ? found[0].id : null);
    setSearched(true);
    setAttachState("idle");
    setApproved(false);
    setError(null);
  }

  // 通知書が届いた＝許可が降りた、なので、この画面から許可済みにできるようにする
  async function markApproved() {
    if (!result) return;
    setApproving(true);
    setError(null);
    try {
      await updateApplication(result.id, approvalPatch(todayStr()));
      // 特定技能の更新の許可なら、外国人の只今の状況を「更新」に進める（＜支援委託中＞は残す）
      await advanceSituationOnApproval(createClient(), result.workerId);
      setApproved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました");
    } finally {
      setApproving(false);
    }
  }

  // ヒットした申請に通知書画像を登録し、状態を「通知書到着」へ進める
  async function attachNotice() {
    if (!result || !noticeFile) return;
    setAttachState("busy");
    setError(null);
    try {
      await uploadApplicationFile(result.id, "通知書", noticeFile);
      if (
        result.status === "申請前" ||
        result.status === "申請済" ||
        result.status === "LINE報告済"
      ) {
        await updateApplication(result.id, { status: "通知書到着" });
      }
      setAttachState("done");
    } catch (err) {
      setError(errorMessage(err, "登録に失敗しました"));
      setAttachState("idle");
    }
  }

  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 text-sm font-bold text-muted">① 通知書の画像（任意）</h2>
        {!noticePreview ? (
          <Card className="p-0">
            <FileDropArea
              onFiles={(files) => handleFile(files[0])}
              className="space-y-3 rounded-2xl p-4"
            >
            <p className="text-sm text-muted">
              届いた通知書ハガキを撮影・選択しておくと、検索でヒットした人にそのまま登録できます
              <span className="mt-1 block text-[11px]">
                パソコンからは、この枠に画像をドラッグ＆ドロップしても取り込めます。
              </span>
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="primary"
                icon={<Camera size={19} />}
                onClick={() => cameraInputRef.current?.click()}
              >
                撮影する
              </Button>
              <Button
                variant="secondary"
                icon={<ImagePlus size={19} />}
                onClick={() => galleryInputRef.current?.click()}
              >
                画像を選択
              </Button>
            </div>
            </FileDropArea>
          </Card>
        ) : (
          <Card className="overflow-hidden p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={noticePreview}
              alt="通知書プレビュー"
              className="mb-3 max-h-64 w-full rounded-lg object-contain bg-background"
            />
            <Button
              variant="secondary"
              icon={<RotateCcw size={17} />}
              fullWidth
              onClick={() => {
                setNoticeFile(null);
                setNoticePreview(null);
              }}
            >
              撮り直す・選び直す
            </Button>
          </Card>
        )}
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold text-muted">② 受付番号で検索</h2>
        <Card className="p-4">
          <div className="flex gap-2">
            <input
              value={manualNumber}
              onChange={(e) => setManualNumber(e.target.value)}
              placeholder="通知書の受付番号（数字だけでも可）"
              className="flex-1 rounded-xl border border-border bg-surface px-3.5 py-3 text-base focus:border-brand focus:outline-none"
            />
            <Button
              variant="primary"
              icon={<Search size={18} />}
              disabled={!manualNumber.trim()}
              onClick={runSearch}
            >
              検索
            </Button>
          </div>
        </Card>
      </section>

      {/* 数字だけで探すと同じ数字の申請が並ぶことがあるため、選んでもらう */}
      {searched && matches.length > 1 && (
        <section>
          <h2 className="mb-2 text-sm font-bold text-muted">
            当てはまる申請が{matches.length}件あります。どれか選んでください
          </h2>
          <div className="flex flex-col gap-2">
            {matches.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setPickedId(a.id)}
                className={`rounded-2xl border p-3 text-left ${
                  a.id === pickedId ? "border-brand bg-brand/5" : "border-border bg-surface"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="font-bold">{a.name}</span>
                  <StatusBadge status={a.status} />
                </span>
                <span className="block text-xs tabular-nums text-muted">
                  申請番号 {a.applicationNumber || "未登録"} ・ 申請日 {a.applicationDate || "—"}
                </span>
                <span className="block text-xs text-muted">{a.applicationContent}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {searched && matches.length === 0 && (
        <Card className="flex flex-col items-center gap-2 p-8 text-center">
          <SearchX size={28} className="text-muted" />
          <p className="text-sm text-muted">
            該当する申請が見つかりませんでした。番号をご確認ください
          </p>
        </Card>
      )}

      {result && (
        <section>
          <h2 className="mb-2 text-sm font-bold text-muted">③ 検索結果</h2>
          <Card className="p-4">
            <div className="mb-1 flex items-center gap-2">
              <p className="text-lg font-bold">{result.name}</p>
              <StatusBadge status={result.status} />
            </div>
            <p className="text-sm text-muted">{result.applicationContent}</p>
            <p className="mb-3 text-xs tabular-nums text-muted">
              申請番号 {result.applicationNumber} ・ 申請日 {result.applicationDate}
            </p>

            {error && (
              <p role="alert" className="mb-2 rounded-lg bg-seal/10 px-3 py-2 text-sm text-seal">
                {error}
              </p>
            )}

            {noticeFile ? (
              attachState === "done" ? (
                <p className="mb-2 flex items-center gap-2 rounded-lg bg-status-reported-bg px-3 py-2.5 text-sm font-bold text-status-reported-fg">
                  <Check size={16} />
                  通知書を登録しました（状態: 通知書到着）
                </p>
              ) : (
                <Button
                  fullWidth
                  icon={<FileUp size={18} />}
                  disabled={attachState === "busy"}
                  onClick={attachNotice}
                  className="mb-2"
                >
                  {attachState === "busy"
                    ? "登録しています…"
                    : "この人に通知書画像を登録する"}
                </Button>
              )
            ) : (
              <p className="mb-2 rounded-lg bg-background px-3 py-2 text-xs text-muted">
                ①で通知書の画像を選ぶと、ここから直接登録できます
              </p>
            )}

            {/* 審査中の申請は、詳細を開かなくてもここで許可済みにできる */}
            {approved ? (
              <p className="mb-2 flex items-center gap-2 rounded-lg bg-status-reported-bg px-3 py-2.5 text-sm font-bold text-status-reported-fg">
                <Check size={16} />
                許可済みにしました（在留カード受け取り待ちに移ります。在留許可日は在留カードを受け取ったら申請詳細の「許可情報」で入れてください）
              </p>
            ) : (
              canMarkApproved(result) && (
                <Button
                  fullWidth
                  variant="secondary"
                  icon={<BadgeCheck size={18} />}
                  disabled={approving}
                  onClick={markApproved}
                  className="mb-2"
                >
                  {approving ? "保存しています…" : "許可が降りた（許可済みにする）"}
                </Button>
              )
            )}

            {/* 収入印紙代: 許可された在留期間の金額を選ぶ（請求書作成・許可のお知らせ画像に使う） */}
            <div className="mb-2 rounded-xl border border-border p-3">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-bold">収入印紙代</p>
                <p className="text-xs text-muted">
                  負担:{" "}
                  <span className="font-bold text-foreground">
                    {stampPayer === null ? "読み込み中…" : stampFeePayerLabel(stampPayer)}
                  </span>
                </p>
              </div>
              <p className="mb-2 text-xs text-muted">
                保存済み:{" "}
                <span className="font-bold text-foreground">
                  {stampFeeAmountLabel(
                    result.stampFeeAmount,
                    stampMethod === "オンライン" || result.method === "オンライン" ? "オンライン" : result.method,
                  )}
                </span>
              </p>
              <div className="mb-2 flex gap-1.5" role="group" aria-label="申請方法">
                {(["窓口", "オンライン"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setStampMethod(m)}
                    className={`min-h-[36px] flex-1 rounded-lg border px-2 text-xs font-bold ${
                      stampMethod === m ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface"
                    }`}
                  >
                    {m === "窓口" ? "窓口（収入印紙）の金額" : "オンライン申請の金額"}
                  </button>
                ))}
              </div>
              {/* オンライン申請は、入管メールに書かれた決済手数料込みの金額を入れる */}
              {stampMethod === "オンライン" && (
                <div className="mb-2 rounded-lg bg-background p-2">
                  {mailFee != null ? (
                    <button
                      type="button"
                      disabled={stampSaving}
                      onClick={() => void saveStampFee(result.stampFeeAmount === mailFee ? null : mailFee)}
                      className={`flex min-h-[52px] w-full flex-col items-center justify-center rounded-lg border px-2 py-1 text-center ${
                        result.stampFeeAmount === mailFee ? "border-brand bg-brand/10 text-brand" : "border-brand/50 bg-surface"
                      }`}
                    >
                      <span className="text-sm font-bold tabular-nums">{mailFee.toLocaleString("ja-JP")}円</span>
                      <span className="text-[10px] text-muted">入管メールの金額（決済手数料込み）。オンライン申請はこれを選んでください</span>
                    </button>
                  ) : (
                    <p className="text-[11px] leading-relaxed text-muted">
                      {mailRows === null
                        ? "入管メールを読み込んでいます…"
                        : "この申請の手数料の決済メール（入管メール）が見つかりません。届いていれば、決済手数料込みの金額がここに出ます。下の金額は決済手数料を含みません。"}
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {STAMP_FEE_CHOICES.map((c) => {
                  const amount = stampMethod === "窓口" ? c.counter : c.online;
                  const other = stampMethod === "窓口" ? c.online : c.counter;
                  const selected = result.stampFeeAmount === amount;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      disabled={stampSaving}
                      onClick={() => void saveStampFee(selected ? null : amount)}
                      className={`flex min-h-[52px] flex-col items-center justify-center rounded-lg border px-1 py-1 text-center ${
                        selected ? "border-brand bg-brand/10 text-brand" : "border-border bg-surface"
                      }`}
                    >
                      <span className="text-sm font-bold tabular-nums">{amount.toLocaleString("ja-JP")}円</span>
                      <span className="text-[10px] text-muted">
                        {c.key}
                        {other !== amount && `・${stampMethod === "窓口" ? "オンライン" : "窓口"} ${other.toLocaleString("ja-JP")}円`}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-muted">
                押すとその金額で保存します（もう一度押すと取り消し）。負担は申請準備の詳細で選んだものです。
              </p>
              {stampError?.id === result.id && <p className="mt-1 text-xs text-seal">{stampError.message}</p>}
            </div>

            <Link
              href={`/applications/${result.id}`}
              className="flex items-center justify-center gap-1 rounded-xl border border-border py-3 text-sm font-bold"
            >
              詳細を開く
              <ChevronRight size={16} />
            </Link>
          </Card>
        </section>
      )}
    </div>
  );
}

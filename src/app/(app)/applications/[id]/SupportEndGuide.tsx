"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, FileOutput, Handshake } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { grantVisaFromSituation, needsSupportEndReport, supportEndHref } from "@/lib/support-end";
import type { Application } from "@/types/application";

// 在留カードを受け取ったあとの案内:
// 特定技能2号・特定活動（特定技能2号移行準備）への資格変更では、1号のあいだの支援委託契約が終わるので、
// 支援委託契約の終了の随時報告書（参考様式第3-3-2号）を作るよう案内する。
// すでに記録があれば「作成済み」と出して、その記録を開けるようにする
export function SupportEndGuide({ app }: { app: Application }) {
  // 許可情報の「今回の許可の在留資格」が未選択でも、申請登録で選んだ申請内容（外国人の只今の状況に入る）から判断する
  const [visaFromWorker, setVisaFromWorker] = useState("");
  const needFallback =
    !!app.workerId && !(app.visaAtGrant ?? "").trim() && app.applicationContent === "在留資格の変更許可";
  useEffect(() => {
    if (!needFallback || !app.workerId) return;
    let cancelled = false;
    void createClient()
      .from("workers")
      .select("current_situation")
      .eq("id", app.workerId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setVisaFromWorker(
          grantVisaFromSituation((data as { current_situation?: string | null } | null)?.current_situation),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [needFallback, app.workerId]);

  const visa = (app.visaAtGrant ?? "").trim() || visaFromWorker;
  const target = needsSupportEndReport({ ...app, visaAtGrant: visa }) && !!app.workerId;
  // null: 確認中／ true: 記録あり／ false: まだ無い（0135 未適用などで読めないときも false）
  const [recorded, setRecorded] = useState<boolean | null>(null);

  useEffect(() => {
    if (!target || !app.workerId) return;
    let cancelled = false;
    void createClient()
      .from("support_end_records")
      .select("id")
      .eq("worker_id", app.workerId)
      .limit(1)
      .then(({ data, error }) => {
        if (!cancelled) setRecorded(!error && (data?.length ?? 0) > 0);
      });
    return () => {
      cancelled = true;
    };
  }, [target, app.workerId]);

  if (!target || !app.workerId) return null;

  const href = supportEndHref({
    workerId: app.workerId,
    permitDate: app.grantedPermitDate,
    // ①欄は2号へ移る前（1号のとき）の在留カード番号。オンライン申請なら申請時のカード番号が分かる
    cardNo: app.onlineCardNo,
  });

  return (
    <div className="space-y-2 rounded-xl border border-status-notice-fg/40 bg-status-notice-bg p-3 text-xs">
      <p className="flex items-start gap-1.5 font-bold text-status-notice-fg">
        <Handshake size={14} className="mt-0.5 shrink-0" />
        {visa}への変更で、特定技能1号の支援委託契約が終わります。支援委託契約の終了の随時報告書（参考様式第3-3-2号）を作ってください。
      </p>
      <p className="leading-relaxed text-muted">
        押すと随時報告書の画面が、この人を選んだ状態で開きます。終了年月日は許可日（{app.grantedPermitDate ?? "未入力"}）の前の日が入ります。在留カード番号・分野・業務区分は1号のときの内容か確かめてください。
      </p>
      {recorded ? (
        <Link
          href={href}
          className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-brand bg-surface px-3 text-sm font-bold text-brand"
        >
          <CheckCircle2 size={16} />
          作成済み（支援委託終了の記録を開く）
        </Link>
      ) : (
        <Link
          href={href}
          className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-brand px-3 text-sm font-bold text-brand-foreground"
        >
          <FileOutput size={16} />
          支援委託終了の随時報告書を作る
        </Link>
      )}
    </div>
  );
}

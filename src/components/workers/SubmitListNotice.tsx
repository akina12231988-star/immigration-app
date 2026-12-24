"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { listApplicationsByWorker } from "@/lib/supabase/queries/applications";
import type { TodoRow } from "@/lib/supabase/queries/todos";
import { submitListState } from "@/lib/submit-ready";
import type { Application } from "@/types/application";

type WorkerRow = Parameters<typeof submitListState>[0];

// 申請準備のステータスの下に出す「申請一覧に出ているか」の知らせと、申請登録へのボタン。
// ステータスが「入管へ申請！！」で、まだ申請登録をしていないときだけ出す
export function SubmitListNotice({
  workerId,
  todo,
  todos,
}: {
  workerId: string;
  todo: TodoRow | null;
  todos: TodoRow[];
}) {
  const [data, setData] = useState<{ worker: WorkerRow; applications: Application[] } | null>(null);
  const status = todo?.status ?? "";
  // ステータスを変えたときも読み直す（番号・対応状況が変わっていることがあるため）
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    void Promise.all([
      supabase
        .from("workers")
        .select(
          "id, status, residence_permit_date, residence_renewal_status, residence_renewal_todo",
        )
        .eq("id", workerId)
        .maybeSingle(),
      listApplicationsByWorker(supabase, workerId),
    ])
      .then(([w, applications]) => {
        if (!cancelled && w.data) setData({ worker: w.data as unknown as WorkerRow, applications });
      })
      .catch(() => undefined); // 読めなくても申請準備は使えるようにする
    return () => {
      cancelled = true;
    };
  }, [workerId, status]);

  if (!data) return null;
  const state = submitListState(data.worker, todo, todos, data.applications);
  if (state.kind === "none") return null;
  const listed = state.kind === "listed";
  const Icon = listed ? CheckCircle2 : TriangleAlert;
  return (
    <div
      className={`flex flex-col gap-2 rounded-xl p-2.5 text-xs ${
        listed ? "bg-status-approved-bg text-status-approved-fg" : "bg-status-notice-bg text-status-notice-fg"
      }`}
    >
      <p className="flex items-start gap-1.5 font-bold">
        <Icon size={15} className="mt-px shrink-0" />
        {listed ? "申請登録がまだです（申請一覧に出ています）" : "申請一覧に出ていません"}
      </p>
      {state.kind === "hidden" && <p>{state.reason}申請登録は下のボタンからできます。</p>}
      <Link
        href={`/applications/new?workerId=${workerId}`}
        className="flex min-h-[40px] items-center justify-center rounded-xl bg-brand px-3 font-bold text-white"
      >
        申請登録へ進む
      </Link>
    </div>
  );
}

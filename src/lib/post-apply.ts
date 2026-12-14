import { addMonthsYmd } from "@/lib/posting-validity";
// 申請後に入管へ郵送する書類（申請準備の「申請後に発行され次第、入管へ郵送する」）と、
// そのほかのタスク（テキスト）をまとめる。
// 申請準備の「申請後に入管へ郵送するリスト」、申請一覧の「申請後の郵送・タスク」、申請詳細のアラートで使う。

import { PREP_DOC_DEFS, PREP_DOC_STATUS_OPTIONS, prepStatusOption } from "@/lib/application-prep";

export interface PostApplyTask {
  id: string;
  text: string;
  done: boolean;
}

// 保存されている値（jsonb）を正規化。0167未適用・壊れた値は空配列
export function normalizePostApplyTasks(raw: unknown): PostApplyTask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((t): t is Record<string, unknown> => !!t && typeof t === "object")
    .map((t, i) => ({
      id: typeof t.id === "string" && t.id ? t.id : `t${i}`,
      text: typeof t.text === "string" ? t.text : "",
      done: t.done === true,
    }))
    .filter((t) => t.text.trim() !== "");
}

// 入管へ郵送した記録（1回の投函ぶん。まとめて送ったときは書類が複数）
export interface PostApplyMailing {
  id: string;
  doc_ids: string[]; // 郵送した書類
  posted_on: string; // 投函日（YYYY-MM-DD）
  tracking: string; // 追跡番号
}

// 保存されている値（jsonb）を正規化。0168未適用・壊れた値は空配列
export function normalizePostApplyMailings(raw: unknown): PostApplyMailing[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    .map((m, i) => ({
      id: typeof m.id === "string" && m.id ? m.id : `m${i}`,
      doc_ids: Array.isArray(m.doc_ids) ? m.doc_ids.filter((d): d is string => typeof d === "string") : [],
      posted_on: typeof m.posted_on === "string" ? m.posted_on : "",
      tracking: typeof m.tracking === "string" ? m.tracking : "",
    }))
    .filter((m) => m.doc_ids.length > 0);
}

export function newPostApplyMailing(docIds: string[], postedOn: string, tracking: string): PostApplyMailing {
  return {
    id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    doc_ids: [...docIds],
    posted_on: postedOn,
    tracking: tracking.trim(),
  };
}

// 郵送の記録の投函日・追跡番号をあとから直す（入れ損ねた追跡番号を足すなど）
export function updatePostApplyMailing(
  mailings: PostApplyMailing[],
  id: string,
  patch: Partial<Pick<PostApplyMailing, "posted_on" | "tracking">>,
): PostApplyMailing[] {
  return mailings.map((m) =>
    m.id === id
      ? {
          ...m,
          posted_on: patch.posted_on !== undefined ? patch.posted_on : m.posted_on,
          tracking: patch.tracking !== undefined ? patch.tracking.trim() : m.tracking,
        }
      : m,
  );
}

// その書類を郵送した記録（無ければ null）
export function mailingOf(docId: string, mailings: PostApplyMailing[]): PostApplyMailing | null {
  return mailings.find((m) => m.doc_ids.includes(docId)) ?? null;
}

// まだ郵送していない書類
export function unmailedDocIds(docIds: string[], mailings: PostApplyMailing[]): string[] {
  return docIds.filter((d) => !mailingOf(d, mailings));
}

// 郵送の記録から書類を外す（取り消し）。書類が残らない記録は消す
export function removeDocFromMailings(docId: string, mailings: PostApplyMailing[]): PostApplyMailing[] {
  return mailings
    .map((m) => ({ ...m, doc_ids: m.doc_ids.filter((d) => d !== docId) }))
    .filter((m) => m.doc_ids.length > 0);
}

export function newPostApplyTask(text: string): PostApplyTask {
  return { id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: text.trim(), done: false };
}

// 書類IDの表示名
export function prepDocLabel(docId: string): string {
  return PREP_DOC_DEFS.find((d) => d.id === docId)?.label ?? docId;
}

// 項目（書類・タスク）ごとのメモ。例：「現在発行手続き中との連絡あり」（0172）
export interface PostApplyNote {
  id: string;
  text: string;
  on: string; // 書いた日（YYYY-MM-DD）
  by: string; // 記入者
}

// キーは項目（書類は "doc:<書類ID>"、タスクは "task:<タスクID>"）
export type PostApplyNotes = Record<string, PostApplyNote[]>;

// メモに出す記入者。メールアドレスは画面に出さない
// （表示名が未設定のときに、以前はメールアドレスを記入者として保存していた）
export function postApplyNoteAuthor(by: string | null | undefined): string {
  const s = (by ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? "" : s;
}

export const postApplyDocKey = (docId: string) => `doc:${docId}`;
export const postApplyTaskKey = (taskId: string) => `task:${taskId}`;

// 保存されている値（jsonb）を正規化。0172未適用・壊れた値は空
export function normalizePostApplyNotes(raw: unknown): PostApplyNotes {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: PostApplyNotes = {};
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const notes = list
      .filter((n): n is Record<string, unknown> => !!n && typeof n === "object")
      .map((n, i) => ({
        id: typeof n.id === "string" && n.id ? n.id : `n${i}`,
        text: typeof n.text === "string" ? n.text : "",
        on: typeof n.on === "string" ? n.on : "",
        by: typeof n.by === "string" ? n.by : "",
      }))
      .filter((n) => n.text.trim() !== "");
    if (notes.length > 0) out[key] = notes;
  }
  return out;
}

// メモを1件足す（新しいものを下に）
export function addPostApplyNote(
  notes: PostApplyNotes,
  key: string,
  text: string,
  on: string,
  by: string,
): PostApplyNotes {
  const note: PostApplyNote = {
    id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    text: text.trim(),
    on,
    by,
  };
  return { ...notes, [key]: [...(notes[key] ?? []), note] };
}

// メモを1件消す。空になった項目はキーごと消す
export function removePostApplyNote(notes: PostApplyNotes, key: string, noteId: string): PostApplyNotes {
  const rest = (notes[key] ?? []).filter((n) => n.id !== noteId);
  const next = { ...notes };
  if (rest.length > 0) next[key] = rest;
  else delete next[key];
  return next;
}

// 申請後に発行はするが、入管へは郵送しない書類（0174）。
// 年金記録のように、発行して手元には置くが入管へは出さないもの。発行できたら done。
export interface PostApplyIssueOnlyDoc {
  docId: string;
  done: boolean; // 準備状況が完了扱い（発行できた）
  status?: string; // 準備状況（「発行できた」ボタンで入れた値なら「発行待ちに戻す」を出す）
}

// 申請一覧の「申請後の郵送・タスク」で「発行できた」を押したときに入れる準備状況。
// 準備状況の選択肢に完了のもの（「発行済み」「完了」など）がある書類はその選択肢、
// 選択肢の無い書類（合格証など）はこの値を入れる（申請準備の詳細でも発行済みとして数える）
export const POST_APPLY_ISSUED_STATUS = "申請後に発行済み";
export function postApplyIssuedStatus(docId: string): string {
  const done = (PREP_DOC_STATUS_OPTIONS[docId] ?? []).filter((o) => o.done && !o.noFile);
  return (
    done.find((o) => o.value.includes("発行済"))?.value ??
    done.find((o) => o.value.includes("完了"))?.value ??
    done[0]?.value ??
    POST_APPLY_ISSUED_STATUS
  );
}

// その書類が完了扱いか（準備状況が完了の選択肢）。選択肢の無い書類は判定できないので false
export function isPostApplyDocDone(docId: string, status: string): boolean {
  return prepStatusOption(docId, status)?.done === true;
}

// 「発行はするが郵送しない書類」を発行済みとみなすか。
// 必要な書類の準備で「揃った」になっている書類（添付あり・完了の選択肢・対象外）は発行済み。
// 揃った判定が分からないとき（satisfiedDocIds が無い）は準備状況の選択肢だけで見る
export function isIssueOnlyDocDone(
  docId: string,
  status: string,
  satisfiedDocIds?: ReadonlySet<string> | null,
): boolean {
  if (satisfiedDocIds?.has(docId)) return true;
  if (status.trim() === POST_APPLY_ISSUED_STATUS) return true;
  return isPostApplyDocDone(docId, status);
}

// まだ発行できていないもの
export function unissuedDocIds(docs: PostApplyIssueOnlyDoc[]): string[] {
  return docs.filter((d) => !d.done).map((d) => d.docId);
}

// 申請一覧に出す1人（準備リスト1件）ぶん
export interface PostApplyEntry {
  checklistId: string;
  workerId: string;
  workerName: string;
  todoNo: string;
  docIds: string[]; // 申請後に入管へ郵送する書類（郵送済みも含む）
  issueOnlyDocs: PostApplyIssueOnlyDoc[]; // 申請後に発行するが郵送しない書類（発行済みも含む）
  mailings: PostApplyMailing[]; // 入管へ郵送した記録
  tasks: PostApplyTask[]; // そのほかのタスク（済みも含む）
  notes: PostApplyNotes; // 項目ごとのメモ（0172）
}

// 残っている件数（まだ郵送していない書類＋まだ発行できていない書類＋済みでないタスク）
export function openPostApplyCount(
  e: Pick<PostApplyEntry, "docIds" | "tasks"> & {
    mailings?: PostApplyMailing[];
    issueOnlyDocs?: PostApplyIssueOnlyDoc[];
  },
): number {
  return (
    unmailedDocIds(e.docIds, e.mailings ?? []).length +
    unissuedDocIds(e.issueOnlyDocs ?? []).length +
    e.tasks.filter((t) => !t.done).length
  );
}

// 入管へ郵送した記録の1行（申請一覧・申請詳細で「いつ・何を・追跡番号」を見返すため）
export interface PostApplyMailingRecord {
  checklistId: string;
  workerId: string;
  workerName: string;
  todoNo: string;
  mailing: PostApplyMailing;
}

// 全員ぶんの郵送の記録を、投函日の新しい順→氏名順に並べる
export function postApplyMailingRecords(
  entries: Pick<PostApplyEntry, "checklistId" | "workerId" | "workerName" | "todoNo" | "mailings">[],
): PostApplyMailingRecord[] {
  return entries
    .flatMap((e) =>
      e.mailings.map((mailing) => ({
        checklistId: e.checklistId,
        workerId: e.workerId,
        workerName: e.workerName,
        todoNo: e.todoNo,
        mailing,
      })),
    )
    .sort(
      (a, b) =>
        b.mailing.posted_on.localeCompare(a.mailing.posted_on) ||
        a.workerName.localeCompare(b.workerName, "ja"),
    );
}

// 郵送する書類かタスクがある準備リストと、入管へ郵送した記録がある準備リストを、
// 残りの多い順→氏名順に並べる（全部郵送した人も記録を見返せるよう残す。画面側で出し分ける）
export function buildPostApplyEntries(
  checklists: {
    id: string;
    worker_id: string;
    todo_no?: string | null;
    post_apply_tasks?: unknown;
    post_apply_mailings?: unknown;
    post_apply_notes?: unknown;
  }[],
  mailDocs: { checklist_id: string; doc_id: string }[],
  nameById: Map<string, string>,
  issueOnlyDocs: { checklist_id: string; doc_id: string; done: boolean; status?: string }[] = [],
): PostApplyEntry[] {
  const docsByList = new Map<string, string[]>();
  for (const d of mailDocs) {
    docsByList.set(d.checklist_id, [...(docsByList.get(d.checklist_id) ?? []), d.doc_id]);
  }
  const issueByList = new Map<string, PostApplyIssueOnlyDoc[]>();
  for (const d of issueOnlyDocs) {
    issueByList.set(d.checklist_id, [
      ...(issueByList.get(d.checklist_id) ?? []),
      { docId: d.doc_id, done: d.done, ...(d.status != null ? { status: d.status } : {}) },
    ]);
  }
  const entries: PostApplyEntry[] = checklists
    .map((c) => ({
      checklistId: c.id,
      workerId: c.worker_id,
      workerName: nameById.get(c.worker_id) ?? "",
      todoNo: c.todo_no ?? "",
      docIds: docsByList.get(c.id) ?? [],
      issueOnlyDocs: issueByList.get(c.id) ?? [],
      mailings: normalizePostApplyMailings(c.post_apply_mailings),
      tasks: normalizePostApplyTasks(c.post_apply_tasks),
      notes: normalizePostApplyNotes(c.post_apply_notes),
    }))
    .filter((e) => openPostApplyCount(e) > 0 || e.mailings.length > 0);
  return entries.sort(
    (a, b) => openPostApplyCount(b) - openPostApplyCount(a) || a.workerName.localeCompare(b.workerName, "ja"),
  );
}

// ---- 申請日・申請番号の表示と、申請から1か月以上たっているときの注意 ----

// "2026-09-25" → "2026/9/25"
export function ymdSlash(d: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d ?? "");
  return m ? `${m[1]}/${Number(m[2])}/${Number(m[3])}` : (d ?? "");
}

// 名前の横に出す「申請日 2026/9/25 ・ 申請番号 EC2109130」（無い項目は未入力と出す）
export function applicationMetaText(app: { applicationDate?: string | null; applicationNumber?: string | null } | null | undefined): string {
  if (!app) return "";
  const date = app.applicationDate ? ymdSlash(app.applicationDate) : "未入力";
  const no = app.applicationNumber?.trim() || "未入力";
  return `申請日 ${date} ・ 申請番号 ${no}`;
}

export const APPLICATION_AGE_ALERT = "申請して１ヶ月以上経ってる！急いで状況確認して";

// 申請日から1か月以上たっていて、まだ結果が出ていない（許可・取下げ・在留カード受領のどれでもない）なら注意を出す
export function applicationAgeAlert(
  app: {
    applicationDate?: string | null;
    approved?: boolean;
    withdrawnOn?: string | null;
    cardReceivedOn?: string | null;
  } | null | undefined,
  today: string,
): string | null {
  if (!app?.applicationDate) return null;
  if (app.approved || app.withdrawnOn || app.cardReceivedOn) return null;
  return addMonthsYmd(app.applicationDate, 1) <= today ? APPLICATION_AGE_ALERT : null;
}

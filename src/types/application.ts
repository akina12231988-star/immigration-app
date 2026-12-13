// docs/00_system_design.md の列構成に対応する型定義（保存先は Supabase immigration_applications）

import type { ExtraShipment } from "@/lib/extra-shipments";
import type { StampFeeCollection } from "@/lib/stamp-fee-collection";

export type ApplicationStatus =
  | "申請前"
  | "申請済"
  | "LINE報告済"
  | "通知書到着"
  | "許可済"
  | "在留カード受領"
  | "取下げ";

// ステップ進行の順序（取下げは進行外の終端状態のため含めない）
export const APPLICATION_STATUS_ORDER: ApplicationStatus[] = [
  "申請前",
  "申請済",
  "LINE報告済",
  "通知書到着",
  "許可済",
  "在留カード受領",
];

// 一覧の絞り込みに使う全ステータス
export const APPLICATION_STATUS_FILTERS: ApplicationStatus[] = [
  ...APPLICATION_STATUS_ORDER,
  "取下げ",
];

// 申請内容は自由入力ではなく、この3種類から選択する
export const APPLICATION_CONTENT_OPTIONS = [
  "在留資格の変更許可",
  "在留期間の更新許可",
  "在留認定許可申請",
] as const;

export type ApplicationContent = (typeof APPLICATION_CONTENT_OPTIONS)[number];

// 申請方法（窓口=受付票あり / オンライン=受付メールのリンクを記録）
export const APPLICATION_METHODS = ["窓口", "オンライン"] as const;
export type ApplicationMethod = (typeof APPLICATION_METHODS)[number];

// 申請に添付する画像の種別
export const APPLICATION_FILE_KINDS = [
  "受付票",
  "受付完了メール", // オンライン申請 1通目（申請受付完了のお知らせ）のスクリーンショット
  "受付仮番号メール", // オンライン申請 2通目（申請受付仮番号のお知らせ）のスクリーンショット（0206）
  "受付番号メール", // オンライン申請 3通目（申請受付番号のお知らせ）のスクリーンショット
  "通知書",
  "在留カード",
  "照合結果", // 在留カード等読取アプリケーションで照合した結果の画像（0192）
  "指定書",
  "追加資料通知", // 入管から来た追加資料提出通知書（0083）
  "その他",
] as const;
export type ApplicationFileKind = (typeof APPLICATION_FILE_KINDS)[number];

export interface ApplicationFile {
  id: string; // application_files.id。外国人詳細で登録した画像は "wd-<worker_documents.id>"
  kind: ApplicationFileKind;
  fileName: string;
  url: string; // 署名付きURL（期限付き）
  fromWorker?: boolean; // 外国人詳細の在留カード・指定書で登録した画像（この許可の期間に登録した分）
}

// LINE報告時の敬称（所属機関名の後ろに付ける）
export const ORG_HONORIFICS = ["御中", "様"] as const;
export type OrgHonorific = (typeof ORG_HONORIFICS)[number];

// 許可時の在留資格の選択肢（特定技能1号を選ぶと生活オリエンテーションを自動登録）
// 「特定技能1号更新」は在留期間の更新（新規入国ではない）なので生活オリエンテーションの対象外。
export const GRANT_VISA_OPTIONS = [
  "特定活動（特定技能1号以降準備）",
  "特定技能1号",
  "特定技能1号更新",
  "特定活動（特定技能2号移行準備）",
  "特定技能2号",
] as const;
export const ORIENTATION_TARGET_VISA = "特定技能1号";

// 入管許可通知後のメモ（時系列履歴）
export interface ApplicationMemo {
  id: string;
  applicationId: string;
  author: string;
  body: string;
  createdAt: string;
}

export interface Application {
  id: string;
  workerId: string | null; // 紐づく外国人（workers.id）。未登録者の申請は null
  workerName?: string | null; // 表示用（workers から JOIN 取得）
  workerRenewalStatus?: string | null; // 紐づく外国人の在留更新の対応状況（JOIN 取得。準備中なら一覧で「申請前準備中」表示）
  organizationId: string | null; // 所属機関
  organizationName?: string | null; // 表示用（JOIN 取得）
  name: string; // 氏名
  applicationDate: string; // 申請日 (YYYY-MM-DD)
  applicationNumber: string; // 申請番号
  applicationContent: ApplicationContent | ""; // 申請内容
  method: ApplicationMethod; // 窓口 / オンライン
  emailLink: string; // オンライン申請の受付メール（1通目）のリンク
  // オンライン申請の受付メールの内容（0205。未適用の環境では undefined）
  onlineAppType?: string; // 申請種別（例: 在留資格変更許可申請（区分V））
  onlineRefNo?: string; // 整理番号（1通目）
  onlineReceivedOn?: string; // 申請受付日（2通目）
  onlineTempNo?: string; // 申請受付仮番号（2通目）
  onlineCardNo?: string; // 申請人在留カード等番号（2通目）
  onlineMail2Link?: string; // 2通目（申請受付仮番号）のメールのリンク
  onlineMail3Link?: string; // 3通目（申請受付番号）のメールのリンク（0206）
  residenceExpiryAtApply?: string; // 申請時点の在留期限
  isSelfApply: boolean; // 本人申請
  receiptImageUrl?: string; // （旧）受付票画像URL。現在は application_files を使用
  noticeImageUrl?: string; // （旧）通知書画像URL
  residenceCardImageUrl?: string; // （旧）在留カード画像URL
  approvalDate?: string; // 許可日（フロー用）
  stampFeeAmount?: number | null; // 許可のときにかかった収入印紙代（円。0213。未入力は null）
  stampFeeCollection?: StampFeeCollection; // 本人負担の収入印紙代を本人から受け取った記録（0247）
  receiptScheduledOn?: string; // 受取予定日
  receiptReason?: string; // 受取理由
  grantedCardNo?: string; // 許可時 在留カード番号
  grantedPermitDate?: string; // 在留許可日
  grantedExpiryDate?: string; // 在留期限日
  grantedPeriodNote?: string; // 在留期間の注意事項（0192。保存時に外国人にも反映）
  employmentStartOn?: string; // 雇用開始日
  visaAtGrant?: string; // 許可時の在留資格
  reportOrgHonorific: OrgHonorific; // 御中 / 様
  cardReceivedOn?: string; // 在留カード受領日
  // 在留カードの受け取りを郵送から窓口へ変更した日（0224。未適用・変更なしは undefined）
  cardReceiptChangedOn?: string;
  withdrawnOn?: string; // 取下げ日
  approvalReported: boolean; // 許可のLINE報告済
  lineReported: boolean; // 申請のLINE報告済
  notionSynced: boolean; // Notion同期済
  approved: boolean; // 許可済
  status: ApplicationStatus;
  assignee: string; // 申請取次士
  createdAt: string; // 登録日時
  updatedAt: string; // 更新日時
  notionPageId?: string;
}


// ---- 追加資料の提出依頼（0083_application_extra_requests.sql） ----
//
// 審査中に入管から「この資料も出してください」と言われたときの記録。
// 書類（追加資料提出通知書）で来る場合と、電話で来る場合、オンライン申請ではメールで来る場合がある（メール・0229）。

export const EXTRA_REQUEST_METHODS = ["書類", "電話", "メール"] as const;
export type ExtraRequestMethod = (typeof EXTRA_REQUEST_METHODS)[number];

// 対応の進み具合。レターパックで送ったら「郵送済み」、
// オンライン申請で追加資料をオンラインシステムから出したら「オンラインで提出済み」（0229）＝完了
export const EXTRA_REQUEST_STATUSES = [
  "本人へ依頼中",
  "本人から受領",
  "書類作成中",
  "郵送済み",
  "オンラインで提出済み",
] as const;
export const EXTRA_REQUEST_DONE_STATUSES: readonly string[] = ["郵送済み", "オンラインで提出済み"];
export type ExtraRequestStatus = (typeof EXTRA_REQUEST_STATUSES)[number];

export interface ApplicationExtraRequest {
  id: string;
  application_id: string;
  requested_on: string; // 依頼が来た日 YYYY-MM-DD
  method: ExtraRequestMethod; // 書類 / 電話 / メール（オンライン申請）
  mail_link?: string; // 依頼のメールのリンク（メールのとき。0229。未適用の環境では undefined）
  officer: string; // 入管の審査担当者
  due_on: string | null; // 提出期限
  items: string; // 求められた資料
  status: ExtraRequestStatus;
  worker_reply: string; // 本人からどう返事が来たか
  sent_on: string | null; // レターパックで送った日（1回目）
  tracking_no: string; // レターパックの追跡番号（1回目）
  // 2回目以降の郵送（郵送した日・送った資料・追跡番号。0201。未適用の環境では undefined）。
  // 読むときは lib/extra-shipments.ts の shipmentsOf を通す
  shipments?: ExtraShipment[] | null;
  note: string;
  created_at: string;
  updated_at: string;
}

export type ApplicationExtraRequestInput = Omit<
  ApplicationExtraRequest,
  "id" | "created_at" | "updated_at"
>;

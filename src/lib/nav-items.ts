import {
  Home,
  Receipt,
  HandCoins,
  Building2,
  Users,
  FilePlus2,
  List,
  ListTodo,
  ScanLine,
  GraduationCap,
  Briefcase,
  ClipboardList,
  FileSearch,
  PencilLine,
  CalendarClock,
  CalendarSync,
  BookMarked,
  Mailbox,
  MailPlus,
  MailQuestionMark,
  Archive,
  UserMinus,
  Coins,
  UserCheck,
  Bell,
  BellRing,
  Handshake,
  Sparkles,
  ShieldCheck,
  Stamp,
  FileText,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string; // サイドナビ用のフルラベル
  short: string; // 下部タブ用の短縮ラベル
  icon: LucideIcon;
  emphasize?: boolean;
  // メニューにアラート件数を出す項目
  // passports=パスポート更新必要 / orientations=要実施の生活オリエン
  // followups=あとでやる手続き（転居手続き・国保/国民年金の加入）が残っている人
  // examResults=試験日を過ぎたのに合否が未確認の試験の申込
  alert?: "passports" | "orientations" | "followups" | "examResults";
}

// トグル表示のグループ（サイドナビで開閉できる。下部タブでは中身を並べる）
export interface NavGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  children: NavItem[];
}

export type NavEntry = NavItem | NavGroup;

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return (entry as NavGroup).children !== undefined;
}

// メニューの表示順（トグルのグループ入り）。
// ※「入社書類メール」「郵送請求」は指定の並びに無かったため、関連の近くに仮置きしている
export const NAV_ENTRIES: NavEntry[] = [
  { href: "/", label: "ホーム", short: "ホーム", icon: Home },
  { href: "/notifications", label: "入管メール通知", short: "お知らせ", icon: Bell },
  { href: "/organizations", label: "所属機関の情報", short: "所属機関", icon: Building2 },
  { href: "/workers", label: "外国人", short: "外国人", icon: Users, alert: "followups" },
  // ★指定の並びに無かった項目（仮置き）: 外国人まわりの書類のためここに置いている
  { href: "/onboarding", label: "入社書類メール", short: "入社書類", icon: MailPlus },
  { href: "/custody", label: "保管ボックス（原本預かり）", short: "保管", icon: Archive },
  // 印鑑BOX: 外国人用に作った印鑑の保管と譲渡の記録
  { href: "/seals", label: "印鑑BOX", short: "印鑑", icon: Stamp },
  // 督促: 市役所からの通知・領収書などを本人に知らせ、返事をもらうまでを追いかける
  { href: "/reminders", label: "督促（連絡・返事待ち）", short: "督促", icon: BellRing },
  {
    key: "todo",
    label: "TODO",
    icon: ListTodo,
    children: [
      // 更新準備: 在留期限が4か月以内でTODO番号が未入力の人の一覧（TODO作成の入口）
      { href: "/workers/renewal-prep", label: "更新準備", short: "更新準備", icon: CalendarSync },
      { href: "/workers/renewals", label: "申請準備", short: "申請準備", icon: CalendarClock },
      { href: "/resignations", label: "随時報告書", short: "随時報告", icon: UserMinus },
      // 依頼中: 申請準備の発行依頼（課税・納税証明書・年金記録など）と、転居手続き・国保加入の依頼を
      // 誰に・いつ頼んだかでまとめて見る
      { href: "/issue-requests", label: "依頼中（発行依頼・手続き）", short: "依頼中", icon: MailQuestionMark },
      // まだ揃っていない書類: 申請準備の必要書類のうち完了していないものを、
      // 書類別・外国人別・所属機関別・依頼先別にまとめて見る
      {
        href: "/todos/prep-docs",
        label: "まだ揃っていない書類",
        short: "未完了書類",
        icon: FileSearch,
      },
      // 収入印紙代の負担が未設定: 申請準備で本人負担か会社負担かを選んでいない申請を所属機関別に見る
      {
        href: "/todos/stamp-fee",
        label: "収入印紙代の負担が未設定",
        short: "収入印紙",
        icon: Receipt,
      },
      // 印紙代の受け取り待ち: 許可が下りた本人負担の申請で、まだ本人から収入印紙代を受け取っていないもの
      {
        href: "/todos/stamp-fee-collection",
        label: "印紙代の受け取り待ち",
        short: "印紙代受取",
        icon: HandCoins,
      },
      {
        href: "/todos/exams",
        label: "試験の申込",
        short: "試験",
        icon: PencilLine,
        alert: "examResults",
      },
      {
        href: "/todos/ssw-insurance",
        label: "特定技能総合保険",
        short: "総合保険",
        icon: ShieldCheck,
      },
      // 住所・保険の手続き: 転出・転入・国保の加入・国民年金の加入のTODO（0217）
      {
        href: "/todos/procedures",
        label: "住所・保険の手続き",
        short: "住所・保険",
        icon: Home,
      },
    ],
  },
  { href: "/applications", label: "申請一覧", short: "申請一覧", icon: List },
  { href: "/applications/new", label: "申請登録", short: "申請登録", icon: FilePlus2, emphasize: true },
  // ★指定の並びに無かった項目（仮置き）: 申請準備で使う証明書の請求のためここに置いている
  { href: "/mailing", label: "証明書類の請求", short: "証明書請求", icon: Mailbox },
  { href: "/notices/search", label: "通知書", short: "通知書", icon: ScanLine },
  {
    href: "/workers/passports",
    label: "パスポート更新必要",
    short: "パスポート",
    icon: BookMarked,
    alert: "passports",
  },
  {
    href: "/orientations",
    label: "生活オリエンテーション",
    short: "生活",
    icon: GraduationCap,
    alert: "orientations",
  },
  { href: "/sales", label: "請求書作成", short: "請求", icon: Coins },
  // 見積書: 新規のお客様向けの料金の一覧（合計なし・税抜）と、その後のやりとりの記録（0235）
  { href: "/quotes", label: "見積書（新規のお客様）", short: "見積書", icon: FileText },
  {
    key: "assen",
    label: "あっせん",
    icon: Handshake,
    children: [
      { href: "/postings", label: "求人一覧", short: "求人", icon: Briefcase },
      { href: "/jobs", label: "求職一覧", short: "求職", icon: ClipboardList },
      { href: "/referrals", label: "紹介手数料台帳", short: "紹介料", icon: Handshake },
    ],
  },
  { href: "/support-org", label: "登録支援機関（情報・支援体制）", short: "支援機関", icon: UserCheck },
  { href: "/updates", label: "更新のお知らせ", short: "更新情報", icon: Sparkles },
];

// グループを展開した平らな一覧（下部タブ・現在地の判定用）
export const NAV_ITEMS: NavItem[] = NAV_ENTRIES.flatMap((e) =>
  isNavGroup(e) ? e.children : [e],
);

// スマホの下部タブの1行目に出す項目（この順番）。残りは「その他」を開くと元の並びで出る
export const MOBILE_PRIMARY_HREFS = ["/", "/workers", "/organizations", "/applications", "/notices/search"];

// スマホの下部タブの並び: 1行目（MOBILE_PRIMARY_HREFS の順）と、「その他」に入れる残り
export function mobileNavItems(items: NavItem[] = NAV_ITEMS): { primary: NavItem[]; rest: NavItem[] } {
  const primary = MOBILE_PRIMARY_HREFS.map((h) => items.find((i) => i.href === h)).filter(
    (i): i is NavItem => !!i,
  );
  const rest = items.filter((i) => !MOBILE_PRIMARY_HREFS.includes(i.href));
  return { primary, rest };
}

// 現在パスがナビ項目にマッチするか（ホームは完全一致、他は前方一致）
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  // /applications/new が /applications より優先されるよう、より長い一致を呼び出し側で判定
  return pathname === href || pathname.startsWith(`${href}/`);
}

// パスに最もマッチするナビ項目のhrefを返す（最長一致）
export function activeHref(pathname: string): string | null {
  let best: string | null = null;
  for (const item of NAV_ITEMS) {
    if (item.href === "/") {
      if (pathname === "/") return "/";
      continue;
    }
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      if (!best || item.href.length > best.length) best = item.href;
    }
  }
  return best;
}

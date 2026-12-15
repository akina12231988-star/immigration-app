// 時給と割増賃金の一覧（A4横）の計算。
// 所属機関の在籍名簿から開き、一人ずつ「1時間あたりの賃金」と、割増率をかけた時給の額を並べる。
// 割増率は法定の最低（時間外25%・深夜25%・休日35%・月60時間超50%）を既定にし、画面で変えられる

export interface PremiumRate {
  key: string;
  label: string; // 表の見出し（時間外 など）
  note: string; // 見出しの下の説明
  pct: number; // 割増率（%）
}

export const DEFAULT_PREMIUM_RATES: PremiumRate[] = [
  { key: "overtime", label: "時間外", note: "1日8時間・週40時間を超えた分", pct: 25 },
  { key: "night", label: "深夜", note: "22時〜翌5時", pct: 25 },
  { key: "holiday", label: "休日", note: "法定休日の労働", pct: 35 },
  { key: "overtime_night", label: "時間外＋深夜", note: "時間外が深夜に及んだ分", pct: 50 },
  { key: "holiday_night", label: "休日＋深夜", note: "法定休日の深夜", pct: 60 },
  { key: "over60", label: "月60時間超", note: "時間外が月60時間を超えた分", pct: 50 },
];

// 1円未満の端数は四捨五入（50銭未満切り捨て・50銭以上切り上げ）
export function roundYen(x: number): number {
  return Math.floor(x + 0.5 + 1e-9);
}

// 1時間あたりの賃金。時給はそのまま、月給は「月給×12÷年間所定労働時間」（年間所定労働時間が無ければ出せない）
export function hourlyBase(
  kind: string | null | undefined,
  amount: number | null | undefined,
  annualWorkHours: number,
): number | null {
  if (!kind || amount == null || amount <= 0) return null;
  if (kind === "時給") return amount;
  if (kind === "月給" && annualWorkHours > 0) return (amount * 12) / annualWorkHours;
  return null;
}

// 割増後の時給（1時間あたり×(1+割増率)、1円未満四捨五入）
export function premiumHourly(base: number, pct: number): number {
  return roundYen((base * (100 + pct)) / 100);
}

// いちばん多くの人に当てはまる賃金の適用開始日（一覧の見出し「◯月◯日からの賃金」の初期値）
export function mostCommonStartedOn(dates: (string | null | undefined)[]): string {
  const counts = new Map<string, number>();
  for (const d of dates) if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
  let best = "";
  let bestCount = 0;
  for (const [d, c] of counts) {
    if (c > bestCount || (c === bestCount && d > best)) {
      best = d;
      bestCount = c;
    }
  }
  return best;
}

export function wagePremiumFileName(organizationName: string): string {
  return `時給と割増賃金の一覧_${organizationName}`.replace(/[\\/:*?"<>|]/g, "_");
}

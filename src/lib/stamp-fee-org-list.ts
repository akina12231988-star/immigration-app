import { findStampFeeOrgRule, type StampFeeOrgRule } from "@/lib/stamp-fee";
import type { OrgSupportSummary } from "@/lib/support-system";

// 印紙代の自動設定の画面に並べる「現在支援している所属機関」
export interface StampFeeOrg {
  id: string;
  name: string;
  workerCount: number; // 支援中（支援対象・在籍中の1号）の人数
  contractStatus: string; // 支援委託の状況（'' は未設定）
  orgDefault: string; // 所属機関の情報で選んである負担（'' は未設定）
}

// 現在支援している所属機関か。支援中の人がいるか、支援委託の状況が委託中
// （「特定技能1号の許可後に支援委託開始」を含む。支援体制の人数の数え方と同じ）
export function isSupportedOrg(s: Pick<OrgSupportSummary, "workerCount" | "contracted">): boolean {
  return s.workerCount > 0 || s.contracted;
}

// 負担がまだ登録されていないか（行が無い、または更新・新規のどちらも「自動では決めない」）
export function isStampRuleEmpty(rule: Pick<StampFeeOrgRule, "renewal" | "newApp"> | null | undefined): boolean {
  return !rule || (!rule.renewal && !rule.newApp);
}

// 支援している所属機関ごとに登録済みの設定を引き当てる。どの機関にも当てはまらない設定は others に残す
export function matchStampFeeOrgs<T extends { name: string }>(
  orgs: T[],
  rules: StampFeeOrgRule[],
): { rows: { org: T; rule: StampFeeOrgRule | null }[]; others: StampFeeOrgRule[] } {
  const rows = [...orgs]
    .sort((a, b) => a.name.localeCompare(b.name, "ja"))
    .map((org) => ({ org, rule: findStampFeeOrgRule(rules, org.name) }));
  const used = new Set(rows.map((r) => r.rule?.id));
  return { rows, others: rules.filter((r) => !used.has(r.id)) };
}

// 所属機関の行で負担・適用開始日を変えたときの設定の一覧。
// まだ設定が無ければ today を適用開始日にして足す。
// 保存していない設定をどちらも「自動では決めない」に戻したら、行ごと取り消す
export function applyStampFeeOrgPatch(
  rules: StampFeeOrgRule[],
  orgName: string,
  patch: Partial<Pick<StampFeeOrgRule, "renewal" | "newApp" | "from">>,
  today: string,
  newId: string,
  savedIds: Set<string>,
): StampFeeOrgRule[] {
  const cur = findStampFeeOrgRule(rules, orgName);
  if (!cur) {
    const next = { id: newId, orgName, renewal: "" as const, newApp: "" as const, from: today, ...patch };
    return isStampRuleEmpty(next) ? rules : [...rules, next];
  }
  const next = { ...cur, ...patch };
  if (isStampRuleEmpty(next) && !savedIds.has(cur.id)) return rules.filter((r) => r.id !== cur.id);
  return rules.map((r) => (r.id === cur.id ? next : r));
}

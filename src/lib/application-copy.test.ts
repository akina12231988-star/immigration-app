import { describe, expect, it } from "vitest";
import { buildApplicationCopyGroups, copyGroupText, desiredResidenceStatus, japaneseStaffMonthly, mergeCareersByCompany, staffCountNote, totalStaff, wageForApplication, ymdCompact, ymdParts } from "./application-copy";
import { emptyOrganizationIntake, rosaiMeasureText } from "./organization-intake";
import { CUSTODIAN_INFO } from "./custody";
import { contractPeriodEnd, formatYmdJa } from "./support-plan-dates";
import type { WorkerWage } from "@/types/db";
import type { WorkHistory } from "@/types/ssw";

const worker = {
  name: "BUI NGOC TUAN",
  kana: "ブイ ゴック トゥアン",
  nationality: "ベトナム",
  birth: "1995-04-02",
  gender: "男",
  has_spouse: "無",
  field: "農業",
  home_address: "THAI BINH - VIET NAM",
  address: "熊本県阿蘇郡西原村大字布田1173番地２",
  passport_no: "C2970924",
  passport_expiry_date: "2027-03-30",
  residence_status: "特定技能1号",
  residence_period: "1年",
  residence_permit_date: null,
  residence_expiry_date: "2024-10-13",
  residence_card_no: "NP86724592RG",
  employment_start_on: "2024-05-15",
};
const org = { name: "藤本　未和", industry: "農業", business_category: "耕種農業", address: "熊本県阿蘇郡西原村大字小森383番地", contact: "096-279-3534", corporate_no: "" };
const wage = (patch: Partial<WorkerWage>): WorkerWage => ({
  id: "w1", worker_id: "x", organization_id: null, kind: "月給", amount: 182070, started_on: "2024-05-15", reason: "採用時", note: "", detail: null, created_at: "2024-05-01", updated_at: "2024-05-01", ...patch,
});

describe("雇用契約期間と日付の部品", () => {
  it("雇用開始日から2年間（終了は2年後の前日）", () => {
    expect(contractPeriodEnd("2024-05-15")).toBe("2025-05-14".replace("2025", "2026"));
    expect(contractPeriodEnd("2026-11-29")).toBe("2028-11-28");
    expect(contractPeriodEnd("2024-02-29")).toBe("2026-02-28");
    expect(formatYmdJa("2026-11-29")).toBe("2026年11月29日");
    expect(ymdParts("1995-04-02")).toEqual(["1995", "4", "2"]);
    expect(ymdParts("")).toBeUndefined();
  });
});

describe("所属機関等作成用 3（労災保険・協力確認書）", () => {
  it("労災の適用事業所なら措置は「労災保険加入」、協力確認書は登録行ごとに提出年月日と提出先を出す", () => {
    const intake = {
      ...emptyOrganizationIntake(),
      rosai_covered: "はい",
      council_office_submissions: [{ to: "八代市", on: "2026-04-01" }, { to: "", on: "" }],
      council_residence_submissions: [{ to: "熊本市", on: "2026-04-02" }, { to: "宇城市", on: "" }],
    };
    const groups = buildApplicationCopyGroups({ worker, org, intake, wages: [], histories: [], planDates: {} });
    const g = groups.find((x) => x.title.startsWith("所属機関等作成用 3"))!;
    expect(groups.map((x) => x.title.replace(/（.*$/, ""))).toEqual([
      "申請人等作成用 1", "申請人等作成用 2", "申請人等作成用 3", "所属機関等作成用 1", "所属機関等作成用 2", "所属機関等作成用 3", "所属機関等作成用 4", "職業紹介事業者", "取次機関",
    ]);
    expect(g.items[0]).toMatchObject({ label: "(29)労災保険加入等の措置の内容", value: "労災保険加入", editValue: "", edit: { target: "intake", column: "rosai_measure" } });
    expect(g.items[1]).toMatchObject({ label: "協力確認書（外国人に活動させる事業所） 提出年月日", value: "2026年4月1日", parts: ["2026", "4", "1"], editValue: "2026-04-01", edit: { target: "council", list: "office", index: 0, field: "on", kind: "date" } });
    expect(g.items[2]).toMatchObject({ label: "協力確認書（外国人に活動させる事業所） 提出先の市町村名", value: "八代市", edit: { target: "council", list: "office", index: 0, field: "to" } });
    // 住居地は2件（提出日だけ空の行も出す）
    expect(g.items.slice(3).map((i) => i.label)).toEqual([
      "協力確認書（外国人の住居地） 提出年月日（1件目）",
      "協力確認書（外国人の住居地） 提出先の市町村名（1件目）",
      "協力確認書（外国人の住居地） 提出年月日（2件目）",
      "協力確認書（外国人の住居地） 提出先の市町村名（2件目）",
    ]);
    expect(g.items[5]).toMatchObject({ value: "", edit: { target: "council", list: "residence", index: 1, field: "on" } });
    expect(g.items[6].value).toBe("宇城市");
    expect(rosaiMeasureText({ rosai_covered: "いいえ", rosai_measure: "" })).toBe("");
    expect(rosaiMeasureText({ rosai_covered: "いいえ", rosai_measure: "民間の労災保険に加入" })).toBe("民間の労災保険に加入");
  });

  it("登録が無くても1行目を入力できる形で出し、所属機関が無ければ編集できない", () => {
    const groups = buildApplicationCopyGroups({ worker, org: null, intake: null, wages: [], histories: [], planDates: {} });
    const g = groups.find((x) => x.title.startsWith("所属機関等作成用 3"))!;
    expect(g.items).toHaveLength(5);
    expect(g.items.every((i) => i.value === "" && i.edit === undefined)).toBe(true);
  });
});

describe("登録支援機関の上書き", () => {
  it("custodian を渡すとその内容で出る", () => {
    const groups = buildApplicationCopyGroups({
      worker, org: null, intake: null, wages: [], histories: [], planDates: {},
      custodian: { ...CUSTODIAN_INFO, supportStaffName: "秋吉 伽恋", registeredOn: "2021-03-24", languages: "ベトナム語・英語" },
    });
    const find = (label: string) => groups.flatMap((g) => g.items).find((i) => i.label === label);
    expect(find("5 (11)支援担当者名")?.value).toBe("秋吉 伽恋");
    expect(find("5 (10)支援責任者名")?.value).toBe("VUONG VAN THANH");
    // 通訳者は登録があるときだけ出す（無ければ項目自体が無い）
    expect(find("通訳者（言語ごと）")).toBeUndefined();
    const withInterpreters = buildApplicationCopyGroups({
      worker, org: null, intake: null, wages: [], histories: [], planDates: {},
      interpreters: [{ language: "ベトナム語", name: "グエン" }, { language: "タガログ語", name: "サントス" }],
    }).flatMap((g) => g.items).find((i) => i.label === "通訳者（言語ごと）");
    expect(withInterpreters?.value).toBe("ベトナム語: グエン、タガログ語: サントス");
    // 対応可能言語は登録支援機関の情報に登録があれば国籍より優先する
    expect(find("5 (12)対応可能言語")).toMatchObject({ value: "ベトナム語・英語", editValue: "ベトナム語・英語" });
    // 職業紹介事業者（国内）も登録支援機関の情報から出て、その場で編集できる
    expect(find("2 許可・届出受理番号")).toMatchObject({ value: "43-ユ-300259", edit: { target: "custodian", column: "placementLicenseNo" } });
    expect(find("2 受理年月日")).toMatchObject({ value: "2024年7月1日", parts: ["2024", "7", "1"] });
    expect(find("3 職業紹介事業者の区分")?.value).toBe("有料職業紹介事業者");
  });
});

describe("申請書に貼る項目", () => {
  const intake = { ...emptyOrganizationIntake(), posting_weekly_hours: "40", posting_monthly_hours: "173時間20分", posting_annual_hours: "2080", koyo_no: "4301-625629-8", rep_name: "藤本　未和", staff_japanese: "8", staff_ssw1: "2", support_fee: "10,000（税別）", pay_method: "口座振込", health_insurance: "社会保険", rosai_covered: "はい", koyo_covered: "はい" };
  const histories: WorkHistory[] = [
    { id: "h1", visa: "特定技能1号", start: "2023-10-01", end: null, org: "藤本　辰博（菜未ファーム）", role: "", note: "" },
    { id: "h2", visa: "技能実習", start: "2017-11-01", end: "2021-07-31", org: "荒木農園", role: "", note: "" },
  ];

  it("外国人・所属機関・賃金・職歴・日付から項目を組み立てる", () => {
    const groups = buildApplicationCopyGroups({
      worker, org, intake, wages: [wage({})], histories, planDates: { es: "2024-05-15" }, desiredStatus: "特定技能1号", today: "2025-05-01",
    });
    const find = (label: string) => groups.flatMap((g) => g.items).find((i) => i.label === label);
    // 生年月日は 年・月・日 と、区切り無しの8桁（19950402）の両方をコピーできる
    expect(find("2 生年月日")).toMatchObject({ value: "1995年4月2日", parts: ["1995", "4", "2", "19950402"] });
    expect(find("11 在留期間")?.value).toBe("1年");
    expect(find("13 希望する在留資格")?.value).toBe("特定技能1号");
    // 犯罪歴・評価区分はその場で選んで保存できる
    expect(find("15 犯罪を理由とする処分を受けたことの有無")?.edit).toMatchObject({ target: "worker", column: "criminal_record", options: ["無", "有"] });
    expect(find("18 技能水準 評価区分")?.edit).toMatchObject({ target: "worker", column: "skill_eval_kind" });
    expect(find("19 日本語能力 評価区分")?.edit).toMatchObject({ target: "worker", column: "japanese_eval_kind" });
    // 主たる職種はオンライン申請 2.5 の職種一覧から選ぶ
    const occ = find("2 (2)主たる職種")?.edit;
    expect(occ && "options" in occ ? occ.options?.[0] : "").toBe("経営");
    // 技能実習2号の職種はオンライン申請 20.1 と同じプルダウンから選ぶ
    const shokushu = find("20 技能実習2号良好修了 (1)職種名")?.edit;
    expect(shokushu && "options" in shokushu ? shokushu.options?.length : 0).toBeGreaterThan(80);
    // 登録支援機関の欄は既定値で出て、その場で編集できる（app_settings に保存）
    expect(find("5 (11)支援担当者名")).toMatchObject({ value: "VUONG VAN THANH", edit: { target: "custodian", column: "supportStaffName" } });
    expect(find("5 (7)登録年月日")).toMatchObject({ value: "2021年3月24日", editValue: "2021-03-24", edit: { target: "custodian", column: "registeredOn", kind: "date" } });
    // 対応可能言語は登録支援機関の情報に登録が無ければ国籍から出し、その場で編集できる（全員共通）
    expect(find("5 (12)対応可能言語")).toMatchObject({ value: "ベトナム語", editValue: "", edit: { target: "custodian", column: "languages" } });
    expect(find("2 (1)雇用契約期間")).toMatchObject({ value: "2024年5月15日 から 2026年5月14日 まで", parts: ["2024", "5", "15", "2026", "5", "14"] });
    expect(find("2 (3)所定労働時間（週平均）")?.value).toBe("40");
    expect(find("2 (3)所定労働時間（月平均）")?.value).toBe("173.3");
    // 登録済みの値を編集するときは、表示値ではなく保存されている値を入力欄に入れる
    expect(find("2 生年月日")?.editValue).toBe("1995-04-02");
    expect(find("2 (3)所定労働時間（月平均）")?.editValue).toBe("173時間20分");
    expect(find("健康保険及び厚生年金保険の適用事業所")).toMatchObject({ value: "有", editValue: "社会保険" });
    expect(find("3 (10)所在地")).toMatchObject({ value: org.address, editValue: "" });
    expect(find("3 氏名")?.editValue).toBeUndefined();
    expect(find("2 (4)月額報酬")?.value).toBe("182070");
    expect(find("2 (4)基本給の時間換算額")?.value).toBe(String(Math.round((182070 * 12) / 2080)));
    expect(find("3 (8)常勤職員数")?.value).toBe("10");
    expect(find("健康保険及び厚生年金保険の適用事業所")?.value).toBe("有");
    expect(find("5 (12)対応可能言語")?.value).toBe("ベトナム語");
    expect(find("5 (6)登録番号")?.value).toBe("20登-005746");
    const careers = groups.find((g) => g.title.includes("職歴"))!.items;
    expect(careers[0]).toMatchObject({ value: "2017年11月〜2021年7月 荒木農園", parts: ["2017", "11", "2021", "7", "荒木農園"] });
    expect(careers[1].value).toContain("〜現在");
    // 2023年10月〜2025年5月（1日でも在留した月は1か月）= 20か月
    expect(find("21 申請時における特定技能1号での通算在留期間")).toMatchObject({ value: "1年8か月", parts: ["1", "8"] });
    expect(copyGroupText(groups[1])).toContain("17 特定技能所属機関 (1)氏名又は名称: 藤本　未和");
  });

  it("21 通算在留期間は書類作成日の時点で数え、いつの時点かを出す", () => {
    const label = "21 申請時における特定技能1号での通算在留期間";
    // 書類作成日が無ければ今日の時点
    const today = buildApplicationCopyGroups({ worker, org, intake, wages: [], histories, planDates: {}, today: "2025-05-01" })
      .flatMap((g) => g.items)
      .find((i) => i.label === label)!;
    expect(today.parts).toEqual(["1", "8"]);
    expect(today.asOf).toBe("2025年5月1日時点（今日。書類作成日が未登録）");
    // 書類作成日があれば、その日まで数える（今日より先でも）。申請予定日は使わない
    const apply = buildApplicationCopyGroups({ worker, org, intake, wages: [], histories, planDates: { doc: "2025-09-01", apply: "2026-03-01" }, today: "2025-05-01" })
      .flatMap((g) => g.items)
      .find((i) => i.label === label)!;
    // 2023年10月〜2025年9月 = 24か月（申請予定日の 2026年3月 ではない）
    expect(apply.parts).toEqual(["2", "0"]);
    expect(apply.asOf).toBe("2025年9月1日時点（書類作成日）");
    expect(apply.note).toContain("書類作成日まで");
  });

  it("合格証（日本語・専門外・2件目以降）と良好に修了した技能実習2号を申請人等作成用2に出す", () => {
    const groups = buildApplicationCopyGroups({
      worker: {
        ...worker,
        cert_senmongai_name: "外国人食品産業技能評価機構",
        cert_senmongai_location: "日本国内",
        cert_nihongo_name: "日本語能力試験　JLPT",
        cert_nihongo_location: "ベトナム",
        cert_nihongo_level: "N4",
        cert_exams: [
          { id: "a1", kind: "nihongo", name: "国際交流基金日本語基礎テスト", location: "日本国内", level: "", doc_key: "cert_nihongo_a1" },
          { id: "b2", kind: "senmongai", name: "", location: "", level: "", doc_key: "cert_senmongai_b2" },
        ],
        specialty_grade: "農業（耕種）専門級",
        jisshu2_shokushu: "耕種農業",
        jisshu2_sagyo: "施設園芸",
        jisshu2_proof: "実技試験の合格",
      },
      org, intake, wages: [], histories: [], planDates: {}, today: "2025-05-01",
    });
    const g = groups.find((x) => x.title.startsWith("申請人等作成用 2"))!;
    const find = (label: string) => g.items.find((i) => i.label === label);
    expect(find("18 技能水準 (1)試験名")?.value).toBe("外国人食品産業技能評価機構");
    expect(find("18 (2)受験地")?.value).toBe("日本国内");
    expect(find("18 専門級の合格名（技能実習）")?.value).toBe("農業（耕種）専門級");
    expect(find("19 日本語能力 (1)試験名")?.value).toBe("日本語能力試験　JLPT");
    expect(find("19 (2)受験地")?.value).toBe("ベトナム");
    expect(find("19 レベル")).toMatchObject({ value: "N4", edit: { target: "worker", column: "cert_nihongo_level" } });
    // 2件目以降は件数付きで出す。空の受験情報は出さない
    expect(find("19 (1)試験名（2件目）")?.value).toBe("国際交流基金日本語基礎テスト");
    expect(find("18 (1)試験名（2件目）")).toBeUndefined();
    expect(find("20 技能実習2号良好修了 (1)職種名")?.value).toBe("耕種農業");
    expect(find("20 (2)作業名")?.value).toBe("施設園芸");
    expect(find("20 (3)良好修了の証明方法")?.value).toBe("実技試験の合格");
    // 未登録ならその場で入力できる編集先が付く
    const empty = buildApplicationCopyGroups({ worker, org, intake, wages: [], histories: [], planDates: {} });
    const item = empty.flatMap((x) => x.items).find((i) => i.label === "20 (2)作業名");
    expect(item).toMatchObject({ value: "", edit: { target: "worker", column: "jisshu2_sagyo" } });
  });

  it("未登録は空。時給なら月額に換算する", () => {
    const groups = buildApplicationCopyGroups({ worker: { ...worker, passport_no: "" }, org: null, intake: null, wages: [], histories: [], planDates: {} });
    const find = (label: string) => groups.flatMap((g) => g.items).find((i) => i.label === label);
    expect(find("10 旅券 (1)番号")?.value).toBe("");
    expect(find("17 特定技能所属機関 (1)氏名又は名称")?.value).toBe("");
    expect(find("2 (1)雇用契約期間")?.value).toBe("2024年5月15日 から 2026年5月14日 まで"); // 雇用開始年月日から
    expect(copyGroupText(groups[0])).toContain("10 旅券 (1)番号: 未登録");
    expect(totalStaff(null)).toBe("");
    const h = wageForApplication([wage({ kind: "時給", amount: 1050 })], intake, "2024-05-15");
    expect(h).toMatchObject({ hourly: "1050", monthly: String(Math.round((1050 * 2080) / 12)) });
  });

  it("月給の時間換算：求人票の年間が無ければ所属機関の年間所定労働時間 → 月平均×12 で換算する", () => {
    const blank = { ...emptyOrganizationIntake(), posting_annual_hours: "", posting_monthly_hours: "" };
    const m = wage({ kind: "月給", amount: 280000 });
    // 所属機関の年間所定労働時間（外国人詳細の賃金で登録した 2,085時間）
    expect(wageForApplication([m], blank, "2027-01-15", null, "", 2085).hourly).toBe(String(Math.round((280000 * 12) / 2085)));
    // 月平均 173.75時間 × 12 = 2085時間
    expect(wageForApplication([m], { ...blank, posting_monthly_hours: "173.75" }, "2027-01-15").hourly).toBe(
      String(Math.round((280000 * 12) / 2085)),
    );
    // 賃金ごとに入れた年間所定労働時間（1-6号別紙）がいちばん先
    expect(wageForApplication([{ ...m, detail: { annual_hours: 2000 } }], blank, "2027-01-15", null, "", 2085).hourly).toBe(
      String(Math.round((280000 * 12) / 2000)),
    );
    // どこにも無ければ空
    expect(wageForApplication([m], blank, "2027-01-15").hourly).toBe("");
  });
});

describe("desiredResidenceStatus", () => {
  it("申請内容と申請種別から希望する在留資格を決める", () => {
    expect(desiredResidenceStatus("特定技能申請準備中", "変更", "特定活動")).toBe("特定技能1号");
    expect(desiredResidenceStatus("特定技能2号申請準備中", "変更", "特定技能1号")).toBe("特定技能2号");
    expect(desiredResidenceStatus("特定活動（特定技能２号移行準備のため）準備中", "特定活動", "特定技能1号")).toBe("特定活動");
    expect(desiredResidenceStatus("特定活動で申請準備中", "特定活動", "技能実習3号")).toBe("特定活動");
    expect(desiredResidenceStatus("特定技能更新の準備中", "更新", "特定技能1号")).toBe("特定技能1号");
    expect(desiredResidenceStatus("在留資格認定申請書の準備中", "認定", "")).toBe("特定技能1号");
    expect(desiredResidenceStatus("", "", "")).toBe("");
  });
});

describe("ymdCompact", () => {
  it("YYYY-MM-DD を区切り無しの8桁にする", () => {
    expect(ymdCompact("1994-07-10")).toBe("19940710");
    expect(ymdCompact(" 2026-01-05 ")).toBe("20260105");
  });
  it("日付でなければ undefined", () => {
    expect(ymdCompact("")).toBeUndefined();
    expect(ymdCompact(null)).toBeUndefined();
    expect(ymdCompact("1994/07/10")).toBeUndefined();
  });
});

describe("申請準備中の所属機関の賃金・日本人職員の報酬・主たる業種・取次機関", () => {
  const worker = {
    name: "A", kana: "", nationality: "ベトナム", birth: "1994-07-10", gender: "女", has_spouse: "無", field: "農業",
    home_address: "", address: "", passport_no: "", passport_expiry_date: null, residence_status: "特定技能1号", residence_period: "1年",
    residence_permit_date: null, residence_expiry_date: null, residence_card_no: "", employment_start_on: "2024-05-15",
  };
  const org = { name: "有限会社國崎青果", industry: "農業", business_category: "耕種農業", address: "", contact: "", corporate_no: "" };
  const wage = (patch: Partial<WorkerWage>): WorkerWage => ({
    id: "w1", worker_id: "x", organization_id: null, kind: "月給", amount: 182070, started_on: "2024-05-15", reason: "採用時", note: "", detail: null, created_at: "2024-05-01", updated_at: "2024-05-01", ...patch,
  });
  const intake = { ...emptyOrganizationIntake(), posting_annual_hours: "2080", koyo_no: "4301-629022-2", rosai_no: "43-1-01-123456-000" };

  it("申請準備中の所属機関の賃金があればそれを使う（転職先の時給 → 月給換算）", () => {
    const wages = [wage({ id: "old", amount: 182070 }), wage({ id: "new", organization_id: "org-2", kind: "時給", amount: 1200, started_on: null, created_at: "2024-06-01" })];
    const w = wageForApplication(wages, intake, "2024-05-15", "org-2", "転職先");
    expect(w.hourly).toBe("1200");
    expect(w.monthly).toBe(String(Math.round((1200 * 2080) / 12)));
    expect(w.note).toContain("所属機関「転職先」の賃金（時給1,200円）");
    // その機関の賃金が無ければ全部からいちばん新しいもの（案内付き）
    const f = wageForApplication([wage({})], intake, "2024-05-15", "org-9", "別の機関");
    expect(f.monthly).toBe("182070");
    expect(f.note).toContain("申請準備中の所属機関の賃金が未登録");
  });

  it("雇用開始日が改定日（12/1）以降なら、12/1 からの時給・月給を使う", () => {
    const wages = [
      wage({ id: "apply", organization_id: "org-2", kind: "時給", amount: 1050, started_on: null, reason: "申請時", created_at: "2026-10-01" }),
      wage({ id: "raise", organization_id: "org-2", kind: "時給", amount: 1100, started_on: "2026-12-01", reason: "昇給", created_at: "2026-10-20" }),
    ];
    const after = wageForApplication(wages, intake, "2026-12-01", "org-2", "村田敬一");
    expect(after.hourly).toBe("1100");
    expect(after.monthly).toBe(String(Math.round((1100 * 2080) / 12)));
    expect(after.note).toContain("雇用開始日 2026-12-01 時点の賃金（2026-12-01 から適用）");
    expect(wageForApplication(wages, intake, "2027-01-10", "org-2", "村田敬一").hourly).toBe("1100");
    // 12/1 より前に雇用開始なら申請時の時給のまま
    const before = wageForApplication(wages, intake, "2026-11-15", "org-2", "村田敬一");
    expect(before.hourly).toBe("1050");
    // 申請時の賃金をあとから登録していても、同じ日なら日付を入れた改定後の賃金を優先
    const later = [wages[1], { ...wages[0], created_at: "2026-10-30" }];
    expect(wageForApplication(later, intake, "2026-12-01", "org-2", "村田敬一").hourly).toBe("1100");
  });

  it("2.10・2.11 は 2.1 と同じ雇用開始日（支援計画書の日付）で賃金を選ぶ", () => {
    const wages = [
      wage({ id: "apply", kind: "時給", amount: 1050, started_on: null, created_at: "2026-10-01" }),
      wage({ id: "raise", kind: "時給", amount: 1100, started_on: "2026-12-01", created_at: "2026-10-20" }),
    ];
    const groups = buildApplicationCopyGroups({
      worker: { ...worker, employment_start_on: null },
      org,
      intake,
      wages,
      histories: [],
      planDates: { es: "2026-12-01" },
    });
    const find = (label: string) => groups.flatMap((g) => g.items).find((i) => i.label === label);
    expect(find("2 (4)基本給の時間換算額")?.value).toBe("1100");
  });

  it("同等の業務に従事する日本人の月額報酬は所属機関の専従者の報酬から（時給は月額換算）", () => {
    const withStaff = { ...intake, japanese_staff: [{ name: "山田 太郎", role: "", profile: "", pay: "月給250,000円" }] };
    const j = japaneseStaffMonthly(withStaff, "有限会社國崎青果");
    expect(j.monthly).toBe("250000");
    expect(j.note).toContain("所属機関「有限会社國崎青果」の日本人常勤職員 山田 太郎");
    const hourly = japaneseStaffMonthly({ ...intake, japanese_staff: [{ name: "", role: "", profile: "", pay: "時給1,100円" }] }, "X");
    expect(hourly.monthly).toBe(String(Math.round((1100 * 2080) / 12)));
    const none = japaneseStaffMonthly(intake, "X");
    expect(none.monthly).toBe("");
    expect(none.note).toContain("未登録");
    // 紙の順の項目: 未登録なら所属機関の専従者（1人目）にその場で保存できる
    const groups = buildApplicationCopyGroups({ worker, org, orgId: "org-1", intake, wages: [], histories: [], planDates: {} });
    const items = groups.flatMap((g) => g.items);
    expect(items.find((i) => i.label === "2 (4)同等の業務に従事する日本人の月額報酬")).toMatchObject({ value: "", edit: { target: "staff", index: 0, field: "pay" } });
    expect(items.find((i) => i.label === "2 (4)同等の業務に従事する日本人（氏名）")).toMatchObject({ edit: { target: "staff", index: 0, field: "name" } });
  });

  it("主たる業種は所属機関に保存（未登録なら分野からの目安）、取次機関は外国人ごとに入力できる", () => {
    const groups = buildApplicationCopyGroups({ worker, org, intake, wages: [], histories: [], planDates: {} });
    const items = groups.flatMap((g) => g.items);
    const main = items.find((i) => i.label === "3 (4)業種 主たる業種");
    expect(main).toMatchObject({ value: "", edit: { target: "org", column: "main_industry" } });
    expect(main?.note).toContain("農林業");
    expect(items.find((i) => i.label === "(14)取次機関 氏名又は名称")).toMatchObject({ value: "", edit: { target: "worker", column: "agency_name" } });
    const g2 = buildApplicationCopyGroups({ worker, org: { ...org, main_industry: "農林業" }, intake, wages: [], histories: [], planDates: {} });
    expect(g2.flatMap((g) => g.items).find((i) => i.label === "3 (4)業種 主たる業種")?.value).toBe("農林業");
  });
});

describe("desiredResidenceStatus（特定技能２号の更新）", () => {
  it("特定技能２号の更新は、希望する在留資格が特定技能2号", () => {
    expect(desiredResidenceStatus("特定技能2号更新の準備中", "更新", "特定技能2号")).toBe("特定技能2号");
  });
});


describe("staffCountNote（常勤職員数の内訳といまの在籍）", () => {
  it("登録した内訳と、アプリの在籍の人数を並べる。未登録は「未」", () => {
    const intake = { ...emptyOrganizationIntake(), staff_japanese: "5", staff_trainee: "", staff_ssw1: "3", staff_ssw2: "0", staff_katsudo: "1" };
    const note = staffCountNote(intake, { ssw1: 4, ssw2: 0, trainee: 2, katsudo: 1, other: 0 });
    expect(note).toContain("日本人5");
    expect(note).toContain("技能実習未");
    expect(note).toContain("特定技能1号3");
    expect(note).toContain("アプリの在籍（いま）: 特定技能4人（1号4・2号0）・技能実習2人・特定活動1人");
  });
  it("在籍の人数が無ければ登録した内訳だけ", () => {
    const note = staffCountNote(null, null);
    expect(note).toContain("日本人未");
    expect(note).not.toContain("アプリの在籍");
  });
});

describe("28 職歴：続けて同じ会社の職歴は1件にまとめる", () => {
  const h = (start: string, end: string | null, org: string, visa = "") => ({ id: start, visa, start, end, org, role: "", note: "" });
  it("在留資格ごとに分けて登録した同じ会社の職歴を1件にする（継続中があれば継続中）", () => {
    const merged = mergeCareersByCompany([
      h("2024-06-01", "2026-05-26", "株式会社リバイバル", "特定技能1号"),
      h("2021-01-01", "2024-01-31", "株式会社リバイバル", "技能実習"),
      h("2026-05-27", null, "株式会社リバイバル", "特定技能2号"),
      h("2024-02-01", "2024-05-31", "株式会社リバイバル", "特定活動"),
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ start: "2021-01-01", end: null, org: "株式会社リバイバル" });
  });
  it("間に別の会社をはさむときと、会社名が空のときはまとめない", () => {
    const merged = mergeCareersByCompany([
      h("2018-01-01", "2019-12-31", "A社"),
      h("2020-01-01", "2020-12-31", "B社"),
      h("2021-01-01", "2022-12-31", "Ａ社"),
      h("2023-01-01", "2023-06-30", ""),
      h("2023-07-01", "2023-12-31", ""),
    ]);
    expect(merged.map((m) => m.org)).toEqual(["A社", "B社", "Ａ社", "", ""]);
    // 全角・半角の違いと空白は同じ会社として扱う
    expect(mergeCareersByCompany([h("2020-01-01", "2020-12-31", "株式会社 Ａ"), h("2021-01-01", "2021-12-31", "株式会社A")])).toEqual([
      expect.objectContaining({ start: "2020-01-01", end: "2021-12-31" }),
    ]);
  });
});

import { describe, expect, it } from "vitest";
import {
  INSTRUCTEE_NO_NATIONALITY,
  candidateNote,
  instructeeCandidates,
  isSsw2Applicant,
  isSsw2Holder,
  instructeeMissingFields,
  instructeeNationalityOptions,
  matchesInstructeeNationality,
  ssw2ApplicantOrgId,
  orgSsw2Field,
  ssw2Capacity,
  instructeeShortage,
  requiredInstructeeCount,
  SSW2_PREP_SITUATION,
  type Ssw2Applicant,
  type Ssw2InstructeeInput,
} from "@/lib/ssw2-instructees";

const row = (patch: Partial<Ssw2InstructeeInput> = {}): Ssw2InstructeeInput => ({
  worker_id: "self",
  target_worker_id: null,
  name: "山田　太郎",
  residence_card_no: "",
  office: "八代工場　製造部",
  position: "班長",
  duties: "野菜の選別",
  sort_order: 0,
  ...patch,
});

describe("SSW2_PREP_SITUATION", () => {
  it("準備の内容のいちばん下（特定技能2号）の保存値と同じ", () => {
    expect(SSW2_PREP_SITUATION).toBe("特定技能2号申請準備中");
  });
});

describe("requiredInstructeeCount", () => {
  it("様式の（参考）表のとおりの人数を返す", () => {
    expect(requiredInstructeeCount("農業")).toBe(2);
    expect(requiredInstructeeCount("建設")).toBe(2);
    expect(requiredInstructeeCount("飲食料品製造業")).toBe(2);
    expect(requiredInstructeeCount("自動車整備")).toBe(1);
    expect(requiredInstructeeCount("航空")).toBe(1);
  });

  it("人数の記載が無い分野は0（対象者が不在でも差し支えない）", () => {
    expect(requiredInstructeeCount("漁業")).toBe(0);
    expect(requiredInstructeeCount("外食業")).toBe(0);
  });

  it("分野名の後ろに区分が付いていても読み取れる", () => {
    expect(requiredInstructeeCount("農業（耕種農業全般）")).toBe(2);
    expect(requiredInstructeeCount("飲食料品製造業（惣菜製造）")).toBe(2);
  });

  it("未入力・知らない分野は0", () => {
    expect(requiredInstructeeCount("")).toBe(0);
    expect(requiredInstructeeCount("介護")).toBe(0);
  });
});

describe("instructeeShortage", () => {
  it("足りない人数を返す", () => {
    expect(instructeeShortage("農業", 0)).toBe(2);
    expect(instructeeShortage("農業", 1)).toBe(1);
    expect(instructeeShortage("農業", 2)).toBe(0);
    expect(instructeeShortage("農業", 3)).toBe(0);
  });

  it("人数の決まりが無い分野は足りないことにならない", () => {
    expect(instructeeShortage("外食業", 0)).toBe(0);
  });
});

describe("instructeeMissingFields", () => {
  it("様式の4欄が埋まっていれば足りない欄は無い", () => {
    expect(instructeeMissingFields(row())).toEqual([]);
  });

  it("空の欄を並べる", () => {
    expect(instructeeMissingFields(row({ name: "", duties: "  " }))).toEqual([
      "氏名",
      "指導を受ける職務内容",
    ]);
  });

  it("登録のある外国人を選んだときは在留カード番号も要る", () => {
    expect(instructeeMissingFields(row({ target_worker_id: "w1" }))).toEqual(["在留カード番号"]);
    expect(
      instructeeMissingFields(row({ target_worker_id: "w1", residence_card_no: "AB1234567CD" })),
    ).toEqual([]);
  });
});

describe("isSsw2Holder", () => {
  it("すでに特定技能2号の人", () => {
    expect(isSsw2Holder("特定技能2号")).toBe(true);
    expect(isSsw2Holder("特定技能２号")).toBe(true); // 全角でも同じ
  });

  it("2号への移行準備中はまだ2号ではない", () => {
    expect(isSsw2Holder("特定活動（特定技能2号移行準備）")).toBe(false);
  });

  it("1号・技能実習・未登録は2号ではない", () => {
    expect(isSsw2Holder("特定技能1号")).toBe(false);
    expect(isSsw2Holder("技能実習2号")).toBe(false);
    expect(isSsw2Holder("")).toBe(false);
    expect(isSsw2Holder(null)).toBe(false);
  });
});

describe("instructeeCandidates", () => {
  const workers = [
    { id: "self", name: "本人", status: "在籍中", current_organization_id: "org1" },
    {
      id: "a",
      name: "あさひ",
      status: "在籍中",
      nationality: "ベトナム",
      residence_status: "特定技能1号",
      residence_card_no: "A1",
      current_organization_id: "org1",
    },
    { id: "b", name: "いろは", status: "申請準備中", residence_status: "技能実習2号", current_organization_id: "org1" },
    { id: "c", name: "うえだ", status: "退職", current_organization_id: "org1" },
    { id: "d", name: "えのき", status: "在籍中", current_organization_id: "org2" },
    { id: "e", name: "おおた", status: "在籍中", residence_status: "特定技能2号", current_organization_id: "org1" },
  ];
  const opts = { selfWorkerId: "self", organizationId: "org1", takenBy: new Map<string, string>() };

  it("本人・退職者・ほかの所属機関の人・すでに2号の人は出さない", () => {
    expect(instructeeCandidates(workers, opts).map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("国籍・在留資格と在籍の状態も返す（候補の横に出す・しぼるため）", () => {
    const a = instructeeCandidates(workers, opts).find((c) => c.id === "a");
    expect(a?.nationality).toBe("ベトナム");
    // 国籍が登録されていない人は空文字にする
    expect(instructeeCandidates(workers, opts).find((c) => c.id === "b")?.nationality).toBe("");
    expect(a?.residenceStatus).toBe("特定技能1号");
    expect(a?.workerStatus).toBe("在籍中");
    expect(a?.residence_card_no).toBe("A1");
  });

  it("特例延長者は理由を付けて選べないようにする", () => {
    const list = instructeeCandidates(workers, { ...opts, blocked: new Map([["a", "特例延長者"]]) });
    const a = list.find((c) => c.id === "a");
    expect(a?.blocked).toBe("特例延長者");
    expect(candidateNote(a!)).toContain("特例延長者のため選べません");
    expect(list.find((c) => c.id === "b")?.blocked).toBeNull();
  });

  it("他の2号申請者が押さえている人には、誰の対象者かを付ける", () => {
    const taken = new Map([["a", "グエン"]]);
    const list = instructeeCandidates(workers, { ...opts, takenBy: taken });
    expect(list.find((c) => c.id === "a")?.takenBy).toBe("グエン");
    expect(list.find((c) => c.id === "b")?.takenBy).toBeNull();
  });

  it("ほかに2号の申請準備をしている人は出さない（申請種別・只今の状況・対象者の登録のどれでも）", () => {
    const more = [
      ...workers,
      { id: "f", name: "かとう", status: "在籍中", current_organization_id: "org1" },
      { id: "g", name: "きむら", status: "在籍中", current_situation: SSW2_PREP_SITUATION, current_organization_id: "org1" },
      { id: "h", name: "くどう", status: "在籍中", current_organization_id: "org1" },
    ];
    const list = instructeeCandidates(more, {
      ...opts,
      ssw2PrepIds: new Set(["f"]),
      linkApplicantIds: new Set(["h"]),
    });
    expect(list.map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("所属機関が分からないときは会社で絞らない", () => {
    const list = instructeeCandidates(workers, { ...opts, organizationId: null });
    expect(list.map((c) => c.id)).toEqual(["a", "b", "d"]);
  });
});

describe("candidateNote", () => {
  const c = {
    id: "a",
    name: "あさひ",
    nationality: "ベトナム",
    residenceStatus: "特定技能1号",
    workerStatus: "在籍中",
    residence_card_no: "",
    takenBy: null as string | null,
  };

  it("国籍・在留資格と在籍の状態を並べる", () => {
    expect(candidateNote(c)).toBe("ベトナム・特定技能1号・在籍中");
  });

  it("押さえられている人は理由も付ける", () => {
    expect(candidateNote({ ...c, takenBy: "グエン" })).toBe(
      "ベトナム・特定技能1号・在籍中・グエンさんの対象者のため選べません",
    );
  });

  it("未登録でも文言が壊れない", () => {
    expect(candidateNote({ ...c, nationality: "", residenceStatus: "", workerStatus: "" })).toBe(
      "国籍未登録・在留資格未登録・状態未登録",
    );
  });
});

describe("国籍でしぼる", () => {
  const cand = (id: string, name: string, nationality: string) => ({
    id,
    name,
    nationality,
    residenceStatus: "特定技能1号",
    workerStatus: "在籍中",
    residence_card_no: "",
    takenBy: null as string | null,
  });
  const list = [
    cand("a", "あさひ", "ベトナム"),
    cand("b", "いろは", "インドネシア"),
    cand("c", "うえだ", "ベトナム"),
    cand("d", "えのき", ""),
  ];

  it("国籍ごとの人数を五十音順で返し、登録なしは最後にする", () => {
    expect(instructeeNationalityOptions(list)).toEqual([
      { value: "インドネシア", label: "インドネシア", count: 1 },
      { value: "ベトナム", label: "ベトナム", count: 2 },
      { value: INSTRUCTEE_NO_NATIONALITY, label: "国籍の登録なし", count: 1 },
    ]);
  });

  it("選んだ国籍の人だけ当てはまる（空の指定なら全員）", () => {
    expect(list.filter((c) => matchesInstructeeNationality(c, "ベトナム")).map((c) => c.id)).toEqual([
      "a",
      "c",
    ]);
    expect(
      list.filter((c) => matchesInstructeeNationality(c, INSTRUCTEE_NO_NATIONALITY)).map((c) => c.id),
    ).toEqual(["d"]);
    expect(list.filter((c) => matchesInstructeeNationality(c, "")).length).toBe(4);
  });
});

describe("orgSsw2Field", () => {
  it("在籍者の分野のうち、いちばん多いものを使う", () => {
    expect(
      orgSsw2Field([
        { field: "農業", status: "在籍中" },
        { field: "農業", status: "在籍中" },
        { field: "外食業", status: "在籍中" },
      ]),
    ).toBe("農業");
  });

  it("退職した人と未入力は数えない", () => {
    expect(
      orgSsw2Field([
        { field: "外食業", status: "退職" },
        { field: "", status: "在籍中" },
        { field: "建設", status: "在籍中" },
      ]),
    ).toBe("建設");
  });

  it("誰も分野を登録していなければ空", () => {
    expect(orgSsw2Field([{ field: "", status: "在籍中" }])).toBe("");
  });
});

describe("ssw2Capacity", () => {
  const applicant = (n: number, field = "農業"): Ssw2Applicant => ({
    workerId: `w${n}`,
    name: `申請者${n}`,
    field,
    instructeeCount: 0,
  });

  it("空いている人数を必要人数で割った数だけ受け入れられる", () => {
    const cap = ssw2Capacity({ field: "農業", applicants: [], free: 7 });
    expect(cap.required).toBe(2);
    expect(cap.more).toBe(3); // 7名 ÷ 2名 = 3名
  });

  it("準備中の人に足りないぶんを先に引く", () => {
    // 農業は1人あたり2名。準備中が1人で対象者0名なので、まず2名が要る
    const cap = ssw2Capacity({ field: "農業", applicants: [applicant(1)], free: 6 });
    expect(cap.shortage).toBe(2);
    expect(cap.more).toBe(2); // (6 - 2) ÷ 2 = 2名
  });

  it("準備中の人が満たされていれば引かない", () => {
    const cap = ssw2Capacity({
      field: "農業",
      applicants: [{ ...applicant(1), instructeeCount: 2 }],
      free: 4,
    });
    expect(cap.shortage).toBe(0);
    expect(cap.more).toBe(2);
  });

  it("足りていないときは受け入れ0名になる", () => {
    const cap = ssw2Capacity({ field: "農業", applicants: [applicant(1)], free: 1 });
    expect(cap.shortage).toBe(2);
    expect(cap.more).toBe(0); // マイナスにはしない
  });

  it("人数の決まりが無い分野は more を出さない", () => {
    const cap = ssw2Capacity({ field: "外食業", applicants: [], free: 3 });
    expect(cap.required).toBe(0);
    expect(cap.more).toBeNull();
  });

  it("申請者ごとに分野が違うときは、その人の分野で必要人数を見る", () => {
    const cap = ssw2Capacity({
      field: "農業",
      applicants: [applicant(1, "自動車整備")], // 1名以上
      free: 5,
    });
    expect(cap.shortage).toBe(1);
    expect(cap.more).toBe(2); // (5 - 1) ÷ 2 = 2名
  });
});

describe("isSsw2Applicant", () => {
  const w = { id: "w", status: "在籍中", residence_status: "特定技能1号", current_situation: "" };
  const none = { ssw2PrepIds: new Set<string>() };

  it("申請種別が２号の申請準備があれば、只今の状況が空でも申請者", () => {
    expect(isSsw2Applicant(w, { ssw2PrepIds: new Set(["w"]) })).toBe(true);
  });

  it("只今の状況が２号の申請準備中なら申請者", () => {
    expect(isSsw2Applicant({ ...w, current_situation: SSW2_PREP_SITUATION }, none)).toBe(true);
  });

  it("対象者を登録していれば申請者", () => {
    expect(isSsw2Applicant(w, { ...none, linkApplicantIds: new Set(["w"]) })).toBe(true);
  });

  it("どれにも当てはまらなければ申請者ではない", () => {
    expect(isSsw2Applicant(w, none)).toBe(false);
  });

  it("許可が出て特定技能2号になった人・退職した人は外す", () => {
    const prep = { ssw2PrepIds: new Set(["w"]) };
    expect(isSsw2Applicant({ ...w, residence_status: "特定技能２号" }, prep)).toBe(false);
    expect(isSsw2Applicant({ ...w, status: "退職" }, prep)).toBe(false);
  });
});

describe("ssw2ApplicantOrgId", () => {
  it("申請準備の所属機関（転職先）があればそちら", () => {
    expect(
      ssw2ApplicantOrgId({ current_organization_id: "org1", application_prep_organization_id: "org2" }),
    ).toBe("org2");
  });

  it("無ければ現在の所属機関", () => {
    expect(ssw2ApplicantOrgId({ current_organization_id: "org1", application_prep_organization_id: null })).toBe(
      "org1",
    );
    expect(ssw2ApplicantOrgId({})).toBeNull();
  });
});

describe("指導を受ける対象者の被り", () => {
  it("ほかの2号の人の対象者と、選んだ外国人または氏名（全角・半角・空白を無視）で被ったら知らせる", async () => {
    const { instructeeConflicts } = await import("./ssw2-instructees");
    const links = [
      { applicantId: "other", applicantName: "TRAN VAN X", targetWorkerId: "w1", targetName: "NGUYEN VAN B" },
      { applicantId: "other", applicantName: "TRAN VAN X", targetWorkerId: null, targetName: "山田 花子" },
      { applicantId: "me", applicantName: "VI THI THIN", targetWorkerId: "w9", targetName: "LE VAN C" },
    ];
    const rows = [
      { id: "a", name: "NGUYEN VAN B", target_worker_id: "w1" },
      { id: "b", name: "山田花子", target_worker_id: null },
      { id: "c", name: "ＬＥ ＶＡＮ Ｃ", target_worker_id: null },
      { id: "d", name: "PHAM VAN D", target_worker_id: "w5" },
    ];
    const c = instructeeConflicts(rows, links, "me");
    expect(c.get("a")).toBe("TRAN VAN X");
    expect(c.get("b")).toBe("TRAN VAN X");
    expect(c.has("c")).toBe(false); // 自分の登録とは被りにしない
    expect(c.has("d")).toBe(false);
  });
});

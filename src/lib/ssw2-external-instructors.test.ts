import { describe, expect, it } from "vitest";
import {
  externalInstructorMissing,
  externalTakenMap,
  SSW2_PLEDGE_EXEMPT_NOTE,
  isSsw1SpecialExtension,
  retiredTargetText,
  ssw2ReleaseMessage,
  ssw2RosterFileName,
  ssw2RosterSheets,
  ssw2StateLabel,
  type Ssw2ExternalInstructor,
  type Ssw2RosterWorker,
} from "@/lib/ssw2-external-instructors";

const ext = (over: Partial<Ssw2ExternalInstructor>): Ssw2ExternalInstructor => ({
  id: "e1",
  organization_id: "o1",
  name: "NGUYEN VAN AN",
  birth: "1990-04-12",
  nationality: "ベトナム",
  target_worker_ids: [],
  note: "",
  created_at: "",
  updated_at: "",
  ...over,
});

const worker = (over: Partial<Ssw2RosterWorker>): Ssw2RosterWorker => ({
  id: "w",
  name: "",
  kana: "",
  employee_code: "",
  nationality: "",
  gender: "",
  birth: "",
  residence_status: "特定技能1号",
  residence_card_no: "",
  employment_start: "",
  residence_expiry_date: "",
  assigned_office: "",
  ...over,
});

describe("externalTakenMap", () => {
  it("指導対象者から支援対象外の２号の方を引ける", () => {
    const m = externalTakenMap([ext({ target_worker_ids: ["a", "b"] })]);
    expect(m.get("a")?.name).toBe("NGUYEN VAN AN");
    expect(m.get("b")?.name).toBe("NGUYEN VAN AN");
    expect(m.has("c")).toBe(false);
  });
});

describe("externalInstructorMissing", () => {
  it("氏名と指導対象者が要る", () => {
    expect(
      externalInstructorMissing({
        organization_id: "o1",
        name: " ",
        birth: null,
        nationality: "",
        target_worker_ids: [],
        note: "",
      }),
    ).toEqual(["２号の方の氏名", "指導対象者"]);
  });
});

describe("ssw2RosterSheets", () => {
  it("雇用開始日の古い順に並べ、指導する２号の方と区分を出す", () => {
    const [roster, groups] = ssw2RosterSheets({
      orgName: "サンプル農園",
      baseDate: "2026-12-21",
      rows: [
        { worker: worker({ id: "b", name: "B", employment_start: "2024-01-10" }), state: { kind: "external", by: "NGUYEN VAN AN", birth: "1990-04-12", nationality: "ベトナム" } },
        { worker: worker({ id: "a", name: "A", employment_start: "2023-06-01" }), state: { kind: "instructee", by: "VONG", byKind: "holder" } },
        { worker: worker({ id: "c", name: "C" }), state: { kind: "free" } },
      ],
      groups: [
        { name: "NGUYEN VAN AN", kind: "特定技能２号（アプリに登録なし・所属機関から聞き取り）", employee_code: "", birth: "1990-04-12", nationality: "ベトナム", targets: [{ name: "B", employee_code: "105" }], note: "電話" },
      ],
    });
    const body = roster.rows.slice(4);
    expect(body.map((r) => r[1])).toEqual(["A", "B", "C"]);
    expect(body[0].slice(13)).toEqual(["指導対象者", "VONG", "特定技能２号（アプリに登録あり）", "", ""]);
    expect(body[1].slice(13)).toEqual(["指導対象者", "NGUYEN VAN AN", "特定技能２号（アプリに登録なし・所属機関から聞き取り）", "1990-04-12・ベトナム", ""]);
    expect(body[2][13]).toBe("空き（対象者にできます）");
    expect(groups.rows[4]).toEqual([1, "NGUYEN VAN AN", "", "特定技能２号（アプリに登録なし・所属機関から聞き取り）", "1990-04-12", "ベトナム", 1, "B", "105", "電話"]);
  });

  it("状況の表示とファイル名", () => {
    expect(ssw2StateLabel({ kind: "holder" })).toBe("特定技能２号（指導する側）");
    expect(ssw2StateLabel({ kind: "applicant", elsewhere: true })).toBe("２号の申請準備中（転職先で申請）");
    expect(ssw2RosterFileName("サンプル農園", "2026-12-21")).toBe("在籍名簿_２号の指導体制_2026年12月_サンプル農園.xlsx");
  });
});

describe("1-32号がいらなかった２号の方の備考", () => {
  it("備考の列に入る", () => {
    const [roster] = ssw2RosterSheets({
      orgName: "X",
      baseDate: "2026-12-21",
      rows: [{ worker: worker({ id: "t", name: "T" }), state: { kind: "holder" }, note: SSW2_PLEDGE_EXEMPT_NOTE }],
      groups: [],
    });
    expect(roster.rows[3][17]).toBe("備考");
    expect(roster.rows[4][17]).toBe(
      "特定技能２号取得の際には必要なかったので、指導対象者は入りませんが更新の際には指導対象者がいります。",
    );
  });
});

describe("ssw2ReleaseMessage", () => {
  it("指導していた人をまとめて知らせる", () => {
    expect(
      ssw2ReleaseMessage([
        { instructorName: "SOK", targetName: "LIM", reason: "instructor" },
        { instructorName: "SOK", targetName: "KEO", reason: "instructor" },
        { instructorName: "VONG", targetName: "CHEA", reason: "target" },
      ]),
    ).toBe(
      "SOKさんが指導していたLIMさん・KEOさんを、特定技能２号の指導対象から外しました。\nCHEAさんを、VONGさんの特定技能２号の指導対象から外しました。",
    );
    expect(ssw2ReleaseMessage([])).toBe("");
  });
});

describe("isSsw1SpecialExtension（特例延長者）", () => {
  const h = (start: string, end: string | null) => ({
    id: start,
    visa: "特定技能1号" as const,
    start,
    end,
    org: "",
    role: "",
    note: "",
  });
  it("特定技能1号で通算5年に達していれば特例延長者", () => {
    expect(isSsw1SpecialExtension("特定技能1号", [h("2020-04-01", null)], "2027-04-01", "2026-12-21")).toBe(true);
  });
  it("在留期限が5年に届く日より後なら特例延長者", () => {
    expect(isSsw1SpecialExtension("特定技能１号", [h("2022-01-01", null)], "2027-06-01", "2026-12-21")).toBe(true);
  });
  it("5年に届かず、在留期限も5年の内なら違う", () => {
    expect(isSsw1SpecialExtension("特定技能1号", [h("2023-01-01", null)], "2027-01-01", "2026-12-21")).toBe(false);
  });
  it("２号・職歴の無い人は判定しない", () => {
    expect(isSsw1SpecialExtension("特定技能2号", [h("2020-04-01", null)], "2029-04-01", "2026-12-21")).toBe(false);
    expect(isSsw1SpecialExtension("特定技能1号", [], "2029-04-01", "2026-12-21")).toBe(false);
  });
});

describe("retiredTargetText", () => {
  it("退職日を添える", () => {
    expect(retiredTargetText("LIM", "2026-12-10")).toBe("LIM（2026-12-10 退職）");
    expect(retiredTargetText("LIM", null)).toBe("LIM（退職）");
  });
});

describe("特例延長者は対象者にできない", () => {
  it("状況の表示", () => {
    expect(ssw2StateLabel({ kind: "blocked", reason: "特例延長者" })).toBe("特例延長者のため対象者にできません");
  });
});

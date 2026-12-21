import { describe, expect, it } from "vitest";
import {
  externalInstructorMissing,
  externalTakenMap,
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
        { worker: worker({ id: "a", name: "A", employment_start: "2023-06-01" }), state: { kind: "instructee", by: "VONG" } },
        { worker: worker({ id: "c", name: "C" }), state: { kind: "free" } },
      ],
      groups: [
        { name: "NGUYEN VAN AN", kind: "支援対象外（所属機関から聞き取り）", birth: "1990-04-12", nationality: "ベトナム", targets: ["B"], note: "電話" },
      ],
    });
    const body = roster.rows.slice(4);
    expect(body.map((r) => r[1])).toEqual(["A", "B", "C"]);
    expect(body[0].slice(12)).toEqual(["指導対象者", "VONG", "当社で支援", ""]);
    expect(body[1].slice(12)).toEqual(["指導対象者", "NGUYEN VAN AN", "支援対象外（所属機関から聞き取り）", "1990-04-12・ベトナム"]);
    expect(body[2][12]).toBe("空き（対象者にできます）");
    expect(groups.rows[4]).toEqual([1, "NGUYEN VAN AN", "支援対象外（所属機関から聞き取り）", "1990-04-12", "ベトナム", 1, "B", "電話"]);
  });

  it("状況の表示とファイル名", () => {
    expect(ssw2StateLabel({ kind: "holder" })).toBe("特定技能２号（指導する側）");
    expect(ssw2StateLabel({ kind: "applicant", elsewhere: true })).toBe("２号の申請準備中（転職先で申請）");
    expect(ssw2RosterFileName("サンプル農園", "2026-12-21")).toBe("在籍名簿_２号の指導体制_2026年12月_サンプル農園.xlsx");
  });
});

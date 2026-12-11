import { describe, expect, it } from "vitest";
import { isPastExamination, mailApprovalTargets } from "./mail-approval";

const app = (id: string, workerId: string | null, status: string, approved = false) => ({ id, workerId, status, approved });

describe("入管メールで納付待ちになった申請を許可済に進める", () => {
  it("納付待ち以降だけ", () => {
    expect(isPastExamination("審査中")).toBe(false);
    expect(isPastExamination("納付待ち")).toBe(true);
    expect(isPastExamination("入金済・受領待ち")).toBe(true);
    expect(isPastExamination("完了")).toBe(true);
    expect(isPastExamination("")).toBe(false);
  });

  it("紐づいた申請が審査中なら、その申請を進める", () => {
    const apps = [app("a1", "w1", "申請済"), app("a2", "w2", "通知書到着"), app("a3", "w3", "LINE報告済")];
    const t = mailApprovalTargets(
      [
        { applicationId: "a1", workerId: "w1", status: "納付待ち", applicant: "VUONG VAN THANH" },
        { applicationId: "a2", workerId: "w2", status: "審査中" }, // まだ審査中
        { applicationId: "a3", workerId: "w3", status: "入金済・受領待ち" },
        { applicationId: "a1", workerId: "w1", status: "納付待ち" }, // 同じ申請は1回
      ],
      apps,
    );
    expect(t.map((x) => x.app.id)).toEqual(["a1", "a3"]);
    expect(t[0].applicant).toBe("VUONG VAN THANH");
  });

  it("許可済・受領・取下げ・申請前は触らない", () => {
    const apps = [app("a1", "w1", "許可済", true), app("a2", "w2", "在留カード受領", true), app("a3", "w3", "取下げ"), app("a4", "w4", "申請前")];
    const rows = apps.map((a) => ({ applicationId: a.id, workerId: a.workerId, status: "納付待ち" }));
    expect(mailApprovalTargets(rows, apps)).toEqual([]);
  });

  it("申請に紐づいていなければ、その外国人の審査中の申請が1つだけのときに進める", () => {
    const apps = [app("old", "w1", "在留カード受領", true), app("now", "w1", "申請済"), app("x", "w2", "申請済"), app("y", "w2", "LINE報告済")];
    expect(mailApprovalTargets([{ applicationId: null, workerId: "w1", status: "納付待ち" }], apps).map((x) => x.app.id)).toEqual(["now"]);
    // 審査中が2つあればどれか分からないので進めない
    expect(mailApprovalTargets([{ applicationId: null, workerId: "w2", status: "納付待ち" }], apps)).toEqual([]);
    // 紐づいた申請がもう許可済なら、ほかの申請は探さない
    expect(mailApprovalTargets([{ applicationId: "old", workerId: "w1", status: "納付待ち" }], apps)).toEqual([]);
  });
});

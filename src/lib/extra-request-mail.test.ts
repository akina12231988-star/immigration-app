import { describe, expect, it } from "vitest";
import { SUPPLEMENT_ITEMS_FALLBACK, isSupplementRequestMail, jstDate, parseSupplementRequestMail, planSupplementInserts } from "./extra-request-mail";

const body = [
  "（本メールは、在留申請オンラインシステムから送信しております。）",
  "TANOUE NATSUKI様",
  "利用者ID ： BLUCZBP465",
  "申請された在留諸申請に関して、下記のとおりご対応をお願いいたします。",
  "申請人氏名 ： MA THI HA様",
  "申請受付日 ： 2026/11/26",
  "申請受付番号 ： 福オンＣＶ26011032",
  "追完期限 ： 2026/12/24",
  "追完依頼内容 ：",
  "・雇用契約書の写し（署名のあるもの）",
  "・住民税の納税証明書",
  "※本メールに返信されても対応できません。",
].join("\n");

describe("追完依頼のメールを読む", () => {
  it("件名で見分ける", () => {
    expect(isSupplementRequestMail("【入管庁】在留諸申請に関するお知らせ（追完依頼）")).toBe(true);
    expect(isSupplementRequestMail("【入管庁】審査完了に関するお知らせ")).toBe(false);
  });
  it("受付番号・申請人・期限・依頼の内容を読む。依頼が来た日は受け取った日（日本時間）", () => {
    const r = parseSupplementRequestMail("（追完依頼）", body, "2026-12-10T09:46:00Z");
    expect(r).toEqual({
      requestedOn: "2026-12-10",
      dueOn: "2026-12-24",
      items: "・雇用契約書の写し（署名のあるもの）\n・住民税の納税証明書",
      receipt: "福オンCV26011032",
      applicant: "MA THI HA",
    });
    // 日本時間で日付が変わる（UTC 15:30 = 翌日 0:30）
    expect(jstDate("2026-12-10T15:30:00Z")).toBe("2026-12-11");
  });
  it("期限・内容が読めなくても、空で返す（依頼は登録できる）", () => {
    const r = parseSupplementRequestMail("（追完依頼）", "申請人氏名 ： NGUYEN VAN TIEN様\n申請受付日 ： 2026/11/20", "2026-12-10T09:03:00Z");
    expect(r.dueOn).toBeNull();
    expect(r.items).toBe("");
    expect(r.applicant).toBe("NGUYEN VAN TIEN");
  });
  it("「〇年〇月〇日までに」の書き方の期限も読む", () => {
    const r = parseSupplementRequestMail("（追完依頼）", "下記資料を2026年12月20日までに提出してください。", "2026-12-10T00:00:00Z");
    expect(r.dueOn).toBe("2026-12-20");
  });
});

describe("追完依頼のメールから登録する依頼", () => {
  const mail = (over: Partial<import("./extra-request-mail").SupplementMail> = {}) => ({
    subject: "【入管庁】在留諸申請に関するお知らせ（追完依頼）",
    body,
    receivedAt: "2026-12-10T09:46:00Z",
    gmailLink: "https://mail.google.com/x/1",
    matchedApplicationId: "a1",
    matchedWorkerId: "w1",
    ...over,
  });
  const apps = [
    { id: "a1", workerId: "w1", status: "LINE報告済" },
    { id: "old", workerId: "w2", status: "在留カード受領" },
    { id: "a2", workerId: "w2", status: "申請済" },
    { id: "x", workerId: "w3", status: "取下げ" },
  ];
  it("紐づいた申請に、期限・内容・メールのリンクつきで登録する", () => {
    expect(planSupplementInserts([mail()], apps, [])).toEqual([
      {
        application_id: "a1",
        requested_on: "2026-12-10",
        due_on: "2026-12-24",
        items: "・雇用契約書の写し（署名のあるもの）\n・住民税の納税証明書",
        mail_link: "https://mail.google.com/x/1",
        applicant: "MA THI HA",
      },
    ]);
  });
  it("追完依頼でないメール・取下げの申請・同じメール・同じ日のメールの依頼は登録しない", () => {
    expect(planSupplementInserts([mail({ subject: "【入管庁】審査完了に関するお知らせ" })], apps, [])).toEqual([]);
    expect(planSupplementInserts([mail({ matchedApplicationId: "x", matchedWorkerId: "w3" })], apps, [])).toEqual([]);
    expect(planSupplementInserts([mail()], apps, [{ application_id: "a1", requested_on: "2026-11-30", method: "メール", mail_link: "https://mail.google.com/x/1" }])).toEqual([]);
    expect(planSupplementInserts([mail({ gmailLink: "" })], apps, [{ application_id: "a1", requested_on: "2026-12-10", method: "メール" }])).toEqual([]);
    // 同じメールが2回来ても1件
    expect(planSupplementInserts([mail(), mail()], apps, [])).toHaveLength(1);
  });
  it("申請に紐づいていなければ、外国人の審査中の申請が1つだけのときに登録する。内容が読めなければ決まった文", () => {
    const r = planSupplementInserts([mail({ matchedApplicationId: null, matchedWorkerId: "w2", body: "申請人氏名 ： A様" })], apps, []);
    expect(r.map((x) => x.application_id)).toEqual(["a2"]);
    expect(r[0].items).toBe(SUPPLEMENT_ITEMS_FALLBACK);
    expect(r[0].due_on).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { workerAdhocReportItems } from "./worker-adhoc-reports";

describe("workerAdhocReportItems", () => {
  it("支援委託終了と契約内容変更の記録を新しい順に並べる", () => {
    const items = workerAdhocReportItems(
      [{ id: "s1", todo_no: "TODO-2238", ended_on: "2026-08-30", org_name: "井上　洋介", status: "署名依頼中" }],
      [{ id: "c1", todo_no: "", changed_on: "2026-10-01", org_name: "A社", status: undefined }],
    );
    expect(items.map((i) => i.key)).toEqual(["cc-c1", "se-s1"]);
    expect(items[1]).toMatchObject({ label: "支援委託終了", todoNo: "TODO-2238", status: "署名依頼中", href: "/resignations/support-end" });
    expect(items[0].status).toBe("準備中");
  });
});

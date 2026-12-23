import { describe, expect, it } from "vitest";
import { sswTodosByWorker, type SswInsuranceWorker } from "@/lib/ssw-insurance";
import {
  isSswCancelRecordEmpty,
  isSswCancelTodoFinished,
  sswCancelOrgName,
  sswCancelRowKey,
  sswOrgCancelRow,
  sswOrgCancelTodoTitle,
  sswOrgCancelWarnings,
  type SswOrgCancel,
} from "@/lib/ssw-org-cancel";

const worker = { id: "w1", name: "TEST", ssw_insurance_no: "", ssw_insurance_expiry_date: null, leaving_on: null } as unknown as SswInsuranceWorker;
const rec: SswOrgCancel = {
  id: "c1", worker_id: "w1", org_name: "前の機関", cert_no: "B1", start_on: "2026-09-08", expiry_on: "2027-08-07",
  leaving_on: "2026-12-10", todo_id: "t1", mailed_on: null, tracking_no: "", refund_amount: null, refund_paid_on: null,
  refund_sales_no: "", note: "", created_at: "",
};
const todo = (title: string, status: string) => ({ id: title, todo_no: "1", kind: "特定技能総合保険", worker_id: "w1", title, status });

describe("所属機関ごとの解約", () => {
  it("所属機関名の付いた解約のTODOは、加入のTODOにも1人1件の解約のTODOにも数えない", () => {
    const map = sswTodosByWorker([todo(sswOrgCancelTodoTitle("前の機関"), "未着手")], []);
    expect(map.get("w1")).toBeUndefined();
    const both = sswTodosByWorker(
      [todo(sswOrgCancelTodoTitle("前の機関"), "未着手"), todo("特定技能総合保険の加入手続き", "未着手")],
      [],
    );
    expect(both.get("w1")?.join?.title).toBe("特定技能総合保険の加入手続き");
    expect(both.get("w1")?.cancel).toBeUndefined();
  });

  it("解約の行には、その所属機関での番号・期限・退職日を出し、元の外国人は変えない", () => {
    const row = sswOrgCancelRow(rec, worker, undefined);
    expect(row.orgName).toBe("前の機関");
    expect(row.worker).toMatchObject({ id: "w1", ssw_insurance_no: "B1", ssw_insurance_expiry_date: "2027-08-07", leaving_on: "2026-12-10" });
    expect(worker.ssw_insurance_no).toBe("");
    expect(sswCancelRowKey(row)).toBe("c1");
    expect(sswCancelRowKey({ worker })).toBe("w1");
  });

  it("キャンセルしたTODOは解約済みに数えない", () => {
    const ref = (status: string) => sswTodosByWorker([todo("特定技能総合保険の解約手続き", status)], []).get("w1")?.cancel;
    expect(isSswCancelTodoFinished(ref("キャンセル"))).toBe(false);
    expect(isSswCancelTodoFinished({ ...ref("キャンセル")!, status: "完了" })).toBe(true);
    expect(isSswCancelTodoFinished(undefined)).toBe(false);
  });

  it("解約の所属機関は、退職の記録があれば退職した所属機関", () => {
    expect(sswCancelOrgName({ leaving_on: "2026-08-31", leaving_org_name: "前の機関" }, "今の機関")).toBe("前の機関");
    expect(sswCancelOrgName({ leaving_on: null, leaving_org_name: "前の機関" }, "今の機関")).toBe("今の機関");
    expect(sswCancelOrgName({ leaving_on: "2026-08-31", leaving_org_name: "" }, "今の機関")).toBe("今の機関");
  });

  it("番号・投函日・返戻金のどれも無い人だけを、まだ解約していないかもしれない人とする", () => {
    expect(isSswCancelRecordEmpty(worker)).toBe(true);
    expect(isSswCancelRecordEmpty({ ...worker, ssw_insurance_no: "B1" })).toBe(false);
    expect(isSswCancelRecordEmpty({ ...worker, ssw_insurance_refund_amount: 0 })).toBe(false);
  });

  it("退職日が保険始期より前・解約できる期限切れを知らせる", () => {
    const v = { org_name: "前の機関", cert_no: "B1", start_on: "2026-09-08", expiry_on: "2027-08-07", leaving_on: "2026-08-31" };
    expect(sswOrgCancelWarnings(v, "2026-12-23").join()).toContain("退職日が保険始期より前");
    expect(sswOrgCancelWarnings({ ...v, leaving_on: "2026-12-10" }, "2026-12-23")).toEqual([]);
    expect(sswOrgCancelWarnings({ ...v, leaving_on: "2026-12-10" }, "2027-12-23").join()).toContain("解約できない可能性");
  });
});

import { describe, expect, it } from "vitest";
import { PREP_DOC_STATUS_OPTIONS, isDocComplete, prepStatusOption } from "@/lib/application-prep";
import {
  NENKIN_REISSUE_STATUS,
  PREP_STATUS_EXEMPT_WAIT,
  exemptDueRows,
  exemptStatusChange,
  exemptWaitInfo,
} from "@/lib/nenkin-exempt";

describe("年金免除結果待ち", () => {
  it("年金記録の準備中の選択肢にあり、免除手続きの次に並ぶ", () => {
    const values = PREP_DOC_STATUS_OPTIONS.nenkin.map((o) => o.value);
    expect(values.indexOf(PREP_STATUS_EXEMPT_WAIT)).toBe(values.indexOf("年金免除手続きの発行依頼中") + 1);
    expect(prepStatusOption("nenkin", PREP_STATUS_EXEMPT_WAIT)?.done).toBe(false);
    expect(isDocComplete("nenkin", false, PREP_STATUS_EXEMPT_WAIT)).toBe(false);
    expect(values).toContain(NENKIN_REISSUE_STATUS);
  });

  it("手続きした日の2か月後を目安にする（月末は月の最後の日）", () => {
    expect(exemptWaitInfo("2026-12-23", "2026-12-23")).toEqual({ resultOn: "2027-02-23", days: 62, due: false });
    expect(exemptWaitInfo("2026-12-31", "2027-02-28")).toEqual({ resultOn: "2027-02-28", days: 0, due: true });
    expect(exemptWaitInfo(null, "2026-12-23")).toBeNull();
  });

  it("結果待ちにすると前の依頼日を消し、結果待ちから変えると手続き日を備考に残す", () => {
    expect(
      exemptStatusChange({ status: "年金免除手続きの発行依頼中", date_on: "2026-12-01", memo: "" }, PREP_STATUS_EXEMPT_WAIT),
    ).toEqual({ date_on: null });
    expect(
      exemptStatusChange({ status: PREP_STATUS_EXEMPT_WAIT, date_on: "2026-12-23", memo: "本人へ連絡済み" }, NENKIN_REISSUE_STATUS),
    ).toEqual({ date_on: null, memo: "本人へ連絡済み\n年金免除の手続き日 2026/12/23" });
    expect(exemptStatusChange({ status: "発行済み", date_on: "2026-12-01", memo: "" }, "")).toEqual({});
  });

  it("目安の日になった人だけを出し、新しいリストで進んでいれば出さない", () => {
    const row = (worker_id: string, status: string, date_on: string | null, updated_at: string) => ({
      worker_id, todo_no: "1", status, date_on, updated_at,
    });
    const rows = [
      row("a", PREP_STATUS_EXEMPT_WAIT, "2026-10-20", "1"),
      row("b", PREP_STATUS_EXEMPT_WAIT, "2026-12-01", "1"),
      row("c", PREP_STATUS_EXEMPT_WAIT, "2026-10-01", "1"),
      row("c", "発行済み", null, "2"),
      row("d", PREP_STATUS_EXEMPT_WAIT, null, "1"),
    ];
    expect(exemptDueRows(rows, "2026-12-23").map((r) => r.worker_id)).toEqual(["a"]);
  });
});

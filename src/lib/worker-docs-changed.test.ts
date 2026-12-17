import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyWorkerDocsChanged, onWorkerDocsChanged } from "./worker-docs-changed";

describe("同じ外国人の書類の欄どうしを連動させる知らせ", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("同じ外国人の知らせだけ受け取り、購読をやめたら受け取らない", () => {
    vi.stubGlobal("window", new EventTarget());
    const a = vi.fn();
    const b = vi.fn();
    const stopA = onWorkerDocsChanged("w1", a);
    onWorkerDocsChanged("w2", b);
    notifyWorkerDocsChanged("w1");
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    stopA();
    notifyWorkerDocsChanged("w1");
    expect(a).toHaveBeenCalledTimes(1);
  });

  it("サーバー側（window が無い）では何もしない", () => {
    expect(() => notifyWorkerDocsChanged("w1")).not.toThrow();
    expect(onWorkerDocsChanged("w1", () => undefined)()).toBeUndefined();
  });
});

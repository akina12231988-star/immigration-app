// 同じ画面に、同じ外国人の書類（入社書類データ onboarding_documents）を見ている欄がいくつもあるとき
// （申請準備の「添付・差し替え」の専門級の合格証と、良好に修了した技能実習2号の「専門級合格証or技能評価調書」など）、
// どれかで添付・差し替え・削除したら、ほかの欄も読み直して同じ内容を出すための知らせ。

const EVENT = "worker-docs-changed";

// 添付・差し替え・削除のあとに呼ぶ
export function notifyWorkerDocsChanged(workerId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { workerId } }));
}

// この外国人の書類が変わったら onChange を呼ぶ。戻り値で購読をやめる
export function onWorkerDocsChanged(workerId: string, onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const handler = (e: Event) => {
    if ((e as CustomEvent<{ workerId?: string }>).detail?.workerId === workerId) onChange();
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

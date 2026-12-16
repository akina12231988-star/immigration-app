// 扶養控除等（異動）申告書の様式の年（画面でも使うので pdf-lib を読み込まない別のファイルにしている）

// 何年分の様式で作るか。年ごとの国税庁の入力用PDFを public/forms に置く。
// 国税庁のPDFは編集制限の暗号化がかかっていて pdf-lib で読めないため、暗号化を外して保存する。
// rename: 令和8年分の欄の名前 → その年の様式での名前（欄の位置は同じで、名前だけ変わったもの）
export interface FuyoFormYear {
  year: number; // 西暦（令和8年分 = 2026）
  label: string; // 令和8年分
  file: string; // public/forms の中のファイル名
  rename?: Record<string, string>;
}
export const FUYO_FORM_YEARS: readonly FuyoFormYear[] = [
  { year: 2026, label: "令和8年分", file: "fuyo-r8.pdf" },
  {
    year: 2027,
    label: "令和9年分",
    file: "fuyo-r9.pdf",
    // 住民税に関する事項（16歳未満）の生年月日と、その下の欄（位置は令和8年分と同じ）
    rename: {
      Text94: "テキスト2", Text95: "テキスト3", Text96: "テキスト4",
      Text119: "テキスト5", Text104: "テキスト6", Text105: "テキスト7",
      Text113: "テキスト8", Text114: "テキスト9", Text115: "テキスト10",
    },
  },
];

// 指定の年の様式（無ければ null）
export function fuyoFormYear(year: number | string | null | undefined): FuyoFormYear | null {
  const y = Number(year);
  return FUYO_FORM_YEARS.find((f) => f.year === y) ?? null;
}

// 年を選んでいないときの様式: 今年の分。今年の様式が無ければ、今年より前でいちばん新しい様式
// （今年より前のものも無ければ、いちばん古い様式）
export function defaultFuyoFormYear(today: string): FuyoFormYear {
  const y = Number(today.slice(0, 4));
  return (
    fuyoFormYear(y) ??
    [...FUYO_FORM_YEARS].filter((f) => f.year <= y).sort((a, b) => b.year - a.year)[0] ??
    FUYO_FORM_YEARS[0]
  );
}

// 作る様式を決める。年が指定されていて様式があればそれ、無ければ既定の様式
export function resolveFuyoFormYear(year: number | string | null | undefined, today: string): FuyoFormYear {
  return fuyoFormYear(year) ?? defaultFuyoFormYear(today);
}

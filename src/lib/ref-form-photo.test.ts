import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { readFileSync } from "node:fs";
import {
  REF_FORM_SAMPLE_DATA,
  applyRefFormEdits,
  fillRefForm,
  formatRefFormPhotoCrop,
  parseRefFormPhotoCrop,
  refFormPhotoBox,
  refFormPhotoPlacement,
  type RefFormItem,
} from "./ref-form";

describe("顔写真（申請書の写真欄）", () => {
  it("枠は横幅の 4/3 の高さ。既定は横3cm", () => {
    expect(refFormPhotoBox({})).toEqual({ w: 85, h: (85 * 4) / 3 });
    expect(refFormPhotoBox({ maxWidth: 90 }).h).toBe(120);
  });

  it("拡大率1で枠いっぱい（横長の写真は左右を切る）。真ん中に置く", () => {
    const p = refFormPhotoPlacement({ w: 30, h: 40 }, { w: 800, h: 600 }, { zoom: 1, ox: 0, oy: 0 });
    expect(p.h).toBeCloseTo(40);
    expect(p.w).toBeCloseTo(160 / 3);
    expect(p.x).toBeCloseTo((30 - 160 / 3) / 2);
    expect(p.y).toBeCloseTo(0);
  });

  it("ずれは枠に空きができないところまで", () => {
    const p = refFormPhotoPlacement({ w: 30, h: 40 }, { w: 300, h: 400 }, { zoom: 2, ox: 5, oy: -5 });
    // 2倍で 60×80。横は (60-30)/2/30 = 0.5、縦は (80-40)/2/40 = 0.5 まで
    expect(p.crop).toEqual({ zoom: 2, ox: 0.5, oy: -0.5 });
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(-40);
  });

  it("トリミングの保存文字を読み書きする（読めないときは枠いっぱい・真ん中）", () => {
    expect(parseRefFormPhotoCrop("")).toEqual({ zoom: 1, ox: 0, oy: 0 });
    expect(parseRefFormPhotoCrop("9,0.1,-0.2")).toEqual({ zoom: 4, ox: 0.1, oy: -0.2 });
    expect(formatRefFormPhotoCrop({ zoom: 1.23456, ox: 0.1, oy: 0 })).toBe("1.235,0.1,0");
  });

  it("作成画面のトリミングを記入位置に重ね、写真を枠に貼った PDF ができる", async () => {
    const layout: RefFormItem[] = [{ id: "p", kind: "photo", page: 0, x: 400, y: 80, size: 10 }];
    const applied = applyRefFormEdits(layout, { texts: { p: "1.5,0.1,0" }, moves: {}, off: [] });
    expect(applied[0].text).toBe("1.5,0.1,0");
    const src = await PDFDocument.create();
    src.addPage([595, 842]);
    // 1×1 の PNG
    const png = Uint8Array.from(
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
    );
    const doc = await fillRefForm(await src.save(), readFileSync("public/fonts/NotoSansJP-Regular.ttf"), applied, {
      ...REF_FORM_SAMPLE_DATA,
      photo: png,
    });
    expect(doc.getPageCount()).toBe(1);
  }, 30000);
});

describe("作成画面で自動で入る項目の中身を直す", () => {
  it("直した中身（空なら書かない）を書き、直していない項目はもとのまま", async () => {
    const { refFormValue } = await import("./ref-form");
    const layout: RefFormItem[] = [
      { id: "a", kind: "address", page: 0, x: 0, y: 0, size: 10 },
      { id: "n", kind: "name", page: 0, x: 0, y: 20, size: 10 },
      { id: "c", kind: "copy:申請人等作成用 1|9 住居地", page: 0, x: 0, y: 40, size: 10 },
    ];
    const applied = applyRefFormEdits(layout, { texts: { a: "熊本県八代市", c: "" }, moves: {}, off: [] });
    const data = { ...REF_FORM_SAMPLE_DATA, copy: { "copy:申請人等作成用 1|9 住居地": "長い住所" } };
    expect(refFormValue(applied[0], data)).toBe("熊本県八代市");
    expect(refFormValue(applied[1], data)).toBe(REF_FORM_SAMPLE_DATA.person.name);
    expect(refFormValue(applied[2], data)).toBe("");
  });
});

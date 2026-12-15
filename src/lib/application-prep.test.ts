import { describe, expect, it } from "vitest";
import {
  EMPTY_PREP_META,
  evaluatePrepChecklist,
  isDocComplete,
  normalizePrepStatus,
  PREP_STATUS_UNPAID_WAIT,
  PREP_STATUS_ADVANCE_INSTRUCTED,
  PREP_STATUS_ADVANCE_PAID,
  isAdvancePrepStatus,
  PREP_STATUS_REUSE_NO,
  isPrepPageKeyOf,
  isRequired,
  isSatisfied,
  letterPackTrackingUrl,
  parseAttachItems,
  PREP_DOC_ALWAYS_EXTRAS,
  compareGensenKazei,
  parsePrepAmounts,
  prepAmountValue,
  serializePrepAmounts,
  prepAmountRows,
  sumPrepAmounts,
  PREP_DOC_ATTACH_ITEMS,
  PREP_DOC_DEFS,
  PREP_DOC_STATUS_OPTIONS,
  TOKUTEI_KATSUDO_RENEWAL_CONTENT,
  PREP_ISSUE_REQUEST_OPTIONS,
  PREP_TANTOU_OPTIONS,
  prepApplyDocKey,
  prepDocLabel,
  prepPageKey,
  prepProgressOf,
  prepStatusOption,
  serializeAttachItems,
  type PrepChecklistMeta,
  type PrepDocSources,
  NENKIN_ALWAYS_APP_CONTENTS,
  docYearFor,
  otherAttachedYears,
  yearOfPrepDocKey,
  SSW2_APP_CONTENT,
} from "./application-prep";


function meta(over: Partial<PrepChecklistMeta>): PrepChecklistMeta {
  return { ...EMPTY_PREP_META, ...over };
}
function sources(over: Partial<PrepDocSources>): PrepDocSources {
  return { filledDocKeys: new Set(), photoPath: null, healthComplete: false, ...over };
}
const def = (id: string) => PREP_DOC_DEFS.find((d) => d.id === id)!;

describe("isRequired", () => {
  it("申請種別未選択なら何も必要にならない", () => {
    expect(isRequired(def("zairyu"), meta({}))).toBe(false);
  });

  it("変更申請では健康診断書が必要、更新では不要", () => {
    expect(isRequired(def("kenshin"), meta({ app_type: "変更" }))).toBe(true);
    expect(isRequired(def("kenshin"), meta({ app_type: "更新" }))).toBe(false);
  });

  it("国保加入時のみ国保税納税証明書・保険証が必要", () => {
    expect(isRequired(def("nozei_kokuho"), meta({ app_type: "更新" }))).toBe(false);
    expect(isRequired(def("nozei_kokuho"), meta({ app_type: "更新", has_kokuho: true }))).toBe(true);
    expect(isRequired(def("hokensho"), meta({ app_type: "変更", has_kokuho: true }))).toBe(true);
  });

  it("健康保険・年金は最初は未選択（null）。未選択のあいだは国保・国民年金の書類を出さない", () => {
    expect(EMPTY_PREP_META.has_kokuho).toBeNull();
    expect(EMPTY_PREP_META.has_nenkin).toBeNull();
    expect(isRequired(def("nozei_kokuho"), meta({ app_type: "更新", has_kokuho: null }))).toBe(false);
  });

  it("保険証・資格確認証は国保加入なら更新でも必要（認定・特定活動は加入を問わず不要）", () => {
    expect(isRequired(def("hokensho"), meta({ app_type: "更新" }))).toBe(false);
    expect(isRequired(def("hokensho"), meta({ app_type: "更新", has_kokuho: true }))).toBe(true);
    expect(isRequired(def("hokensho"), meta({ app_type: "認定", has_kokuho: true }))).toBe(false);
    expect(isRequired(def("nozei_kokuho"), meta({ app_type: "認定", has_kokuho: true }))).toBe(false);
    expect(isRequired(def("nenkin"), meta({ app_type: "特定活動", has_nenkin: true }))).toBe(false);
  });

  it("認定・特定活動では源泉徴収票・課税/納税証明書（市県民税）は不要", () => {
    for (const id of ["gensen", "kazei", "nozei_shiken"] as const) {
      expect(isRequired(def(id), meta({ app_type: "認定" }))).toBe(false);
      expect(isRequired(def(id), meta({ app_type: "特定活動" }))).toBe(false);
      expect(isRequired(def(id), meta({ app_type: "更新" }))).toBe(true);
      expect(isRequired(def(id), meta({ app_type: "変更" }))).toBe(true);
    }
  });

  it("年金記録は国民年金加入時のみ必要", () => {
    expect(isRequired(def("nenkin"), meta({ app_type: "変更" }))).toBe(false);
    expect(isRequired(def("nenkin"), meta({ app_type: "変更", has_nenkin: true }))).toBe(true);
  });

  it("特定技能の更新・変更・2号への変更では、加入のチェックが無くても年金記録を必ず求める", () => {
    expect(NENKIN_ALWAYS_APP_CONTENTS).toEqual(["特定技能更新の準備中", "特定技能申請準備中", "特定技能2号申請準備中", "特定技能2号更新の準備中"]);
    expect(isRequired(def("nenkin"), meta({ app_type: "更新", app_content: "特定技能更新の準備中" }))).toBe(true);
    expect(isRequired(def("nenkin"), meta({ app_type: "変更", app_content: "特定技能申請準備中" }))).toBe(true);
    expect(isRequired(def("nenkin"), meta({ app_type: "変更", app_content: "特定技能2号申請準備中" }))).toBe(true);
    // 特定活動・認定・特定活動ビザの更新はこれまでどおり
    expect(isRequired(def("nenkin"), meta({ app_type: "更新", app_content: TOKUTEI_KATSUDO_RENEWAL_CONTENT }))).toBe(false);
    expect(isRequired(def("nenkin"), meta({ app_type: "特定活動", app_content: "特定活動で申請準備中", has_nenkin: true }))).toBe(false);
    // 保険証は加入のチェックどおり
    expect(isRequired(def("hokensho"), meta({ app_type: "更新", app_content: "特定技能更新の準備中" }))).toBe(false);
  });
});

describe("isSatisfied", () => {
  it("在留カードは cert_zairyu のファイルがあれば充足", () => {
    expect(isSatisfied(def("zairyu"), meta({}), sources({}))).toBe(false);
    expect(
      isSatisfied(def("zairyu"), meta({}), sources({ filledDocKeys: new Set(["cert_zairyu"]) })),
    ).toBe(true);
  });

  it("顔写真は photo_path があれば充足", () => {
    expect(isSatisfied(def("photo"), meta({}), sources({ photoPath: "p.jpg" }))).toBe(true);
  });

  it("源泉徴収票は対象年度の前年分（target-1）の gensen_r{年} があれば充足", () => {
    const m = meta({ target_reiwa: 7 }); // 令和7年度課税 → 令和6年分源泉
    expect(isSatisfied(def("gensen"), m, sources({ filledDocKeys: new Set(["gensen_r6"]) }))).toBe(true);
    expect(isSatisfied(def("gensen"), m, sources({ filledDocKeys: new Set(["gensen_r7"]) }))).toBe(false);
  });

  it("健康診断書はファイル（kenshin）が添付されていれば充足（詳細確認はステータスで管理）", () => {
    expect(isSatisfied(def("kenshin"), meta({}), sources({}))).toBe(false);
    expect(
      isSatisfied(def("kenshin"), meta({}), sources({ filledDocKeys: new Set(["kenshin"]) })),
    ).toBe(true);
  });
});

describe("evaluatePrepChecklist", () => {
  it("更新・国保&年金加入で必要書類と不足を集計する（完了＝添付＋ステータス完了）", () => {
    const m = meta({ app_type: "更新", has_kokuho: true, has_nenkin: true, target_reiwa: 7 });
    const { items, missing } = evaluatePrepChecklist(
      m,
      sources({ filledDocKeys: new Set(["cert_zairyu", "gensen_r6"]), photoPath: "p.jpg" }),
      {
        zairyu: "預かった",
        photo: "顔写真加工なし確認済み",
        gensen: "本人から送られてきた",
      },
    );
    // 更新の必要書類: 在留カード/顔写真/パスポート/源泉/課税/納税(市県民)/納税(国保)/
    // 保険証・資格確認証/年金記録 = 9件
    expect(items).toHaveLength(9);
    // 完了: 在留カード・顔写真・源泉（添付あり＋完了ステータス） → 不足は 6件
    expect(missing.map((x) => x.def.id).sort()).toEqual(
      ["hokensho", "kazei", "nenkin", "nozei_kokuho", "nozei_shiken", "passport"].sort(),
    );
  });

  it("添付があってもステータスが完了でなければ不足のまま", () => {
    const m = meta({ app_type: "更新", has_kokuho: false, has_nenkin: false, target_reiwa: 7 });
    const { items } = evaluatePrepChecklist(
      m,
      sources({ filledDocKeys: new Set(["cert_zairyu"]) }),
      { zairyu: "写真だけ先に本人に依頼中" },
    );
    const zairyu = items.find((x) => x.def.id === "zairyu")!;
    expect(zairyu.fileSatisfied).toBe(true);
    expect(zairyu.satisfied).toBe(false);
  });
});

describe("isDocComplete", () => {
  it("準備状況が完了なら完了（添付が無くても完了。紙で受け取っている場合など）", () => {
    expect(isDocComplete("zairyu", true, "預かった")).toBe(true);
    expect(isDocComplete("zairyu", false, "預かった")).toBe(true);
    expect(isDocComplete("zairyu", true, "写真だけ先に本人に依頼中")).toBe(false);
    // オンライン申請は画像で受け取って完了（在留カード・パスポート）
    expect(isDocComplete("zairyu", false, "画像を送ってもらった：オンライン申請のため")).toBe(true);
    expect(isDocComplete("passport", false, "画像を送ってもらった：オンライン申請のため")).toBe(true);
    // 「対象外」はどの書類でも完了扱い（添付が無くてもよい）
    expect(isDocComplete("zairyu", false, "対象外")).toBe(true);
    expect(isDocComplete("kenshin", false, "対象外")).toBe(true);
    // 健康診断書・推薦状も、準備状況が完了なら完了になる
    expect(isDocComplete("kenshin", false, "完了")).toBe(true);
    expect(isDocComplete("kenshin", false, "受診済み・発行待ち")).toBe(false);
    expect(isDocComplete("suisenjo", false, "発行済")).toBe(true);
  });
  it("準備状況が未選択なら、添付があっても完了にならない", () => {
    expect(isDocComplete("kenshin", true, "")).toBe(false);
  });
  it("発行できない系（noFile）の完了ステータスも完了", () => {
    expect(isDocComplete("nozei_shiken", false, "非課税のため発行できなかった")).toBe(true);
    expect(
      isDocComplete("kazei", false, "1月1日時点で日本に在住していなかった為発行できなかった"),
    ).toBe(true);
    // 推薦状: 特定活動からの資格変更（ベトナム）は発行なしで完了
    expect(
      isDocComplete("suisenjo", false, "特定活動からの資格変更の為、発行なし（国籍：ベトナム）"),
    ).toBe(true);
  });
  it("ステータス選択肢の無い書類（合格証）は添付のみで完了", () => {
    expect(isDocComplete("cert_senmonkyu", true, "")).toBe(true);
    expect(isDocComplete("cert_senmonkyu", false, "")).toBe(false);
  });
});

describe("特定活動へ資格変更申請", () => {
  it("必要書類は在留カード・顔写真・パスポート・合格証3種", () => {
    const ids = evaluatePrepChecklist(
      meta({ app_type: "特定活動", has_kokuho: true, has_nenkin: true, target_reiwa: 7 }),
      sources({}),
    ).items.map((x) => x.def.id);
    expect(ids.sort()).toEqual(
      ["zairyu", "photo", "passport", "cert_senmonkyu", "cert_nihongo", "cert_senmongai"].sort(),
    );
  });
  it("変更申請には合格証3種も含まれる", () => {
    const ids = evaluatePrepChecklist(
      meta({ app_type: "変更", has_kokuho: false, has_nenkin: false, target_reiwa: 7 }),
      sources({}),
    ).items.map((x) => x.def.id);
    expect(ids).toContain("cert_senmonkyu");
    expect(ids).toContain("cert_nihongo");
    expect(ids).toContain("cert_senmongai");
  });
});

describe("添付する資料項目（attach_items）", () => {
  it("年金記録には 年金記録／免除申請書 の選択肢がある", () => {
    expect(PREP_DOC_ATTACH_ITEMS.nenkin).toEqual(["年金記録", "免除申請書"]);
  });
  it("カンマ区切りで保存・復元できる", () => {
    expect(serializeAttachItems(["年金記録", "免除申請書"])).toBe("年金記録,免除申請書");
    expect(parseAttachItems("年金記録,免除申請書")).toEqual(["年金記録", "免除申請書"]);
    expect(parseAttachItems("")).toEqual([]);
  });
});

describe("複数添付のキー（prepPageKey / isPrepPageKeyOf）", () => {
  it("1枚目は基本キー、2枚目以降は _p{n} を付ける", () => {
    expect(prepPageKey("prep_kazei_r7", 1)).toBe("prep_kazei_r7");
    expect(prepPageKey("prep_kazei_r7", 2)).toBe("prep_kazei_r7_p2");
  });
  it("基本キーと枝番キーだけがその書類の添付と判定される", () => {
    expect(isPrepPageKeyOf("prep_kazei_r7", "prep_kazei_r7")).toBe(true);
    expect(isPrepPageKeyOf("prep_kazei_r7", "prep_kazei_r7_p2")).toBe(true);
    expect(isPrepPageKeyOf("prep_kazei_r7", "prep_kazei_r70")).toBe(false);
    expect(isPrepPageKeyOf("prep_kazei_r7", "prep_kazei_r7_px")).toBe(false);
  });
});

describe("prepDocLabel", () => {
  it("課税証明書は対象年度そのまま", () => {
    expect(prepDocLabel(def("kazei"), 7, 8)).toBe("令和7年度 課税証明書");
  });
  it("源泉徴収票は対象年度の前年分（令和7年度課税→令和6年分源泉）", () => {
    expect(prepDocLabel(def("gensen"), 7, 8)).toBe("令和6年分 源泉徴収票");
  });
  it("国保税納税証明書は現時点の最新年度", () => {
    expect(prepDocLabel(def("nozei_kokuho"), 7, 8)).toBe("令和8年度 納税証明書（国保税）");
  });
  it("年つきでない書類はそのまま", () => {
    expect(prepDocLabel(def("zairyu"), 7, 8)).toBe("在留カード（両面・現住所がわかるもの）");
  });
});

describe("準備状況（ステータス）の定義", () => {
  it("選択肢が定義されている書類IDは PREP_DOC_DEFS に存在する", () => {
    const ids = new Set(PREP_DOC_DEFS.map((d) => d.id));
    for (const docId of Object.keys(PREP_DOC_STATUS_OPTIONS)) {
      expect(ids.has(docId), `${docId} が書類定義にない`).toBe(true);
    }
    for (const docId of Object.keys(PREP_DOC_ALWAYS_EXTRAS)) {
      expect(ids.has(docId), `${docId} が書類定義にない`).toBe(true);
    }
  });
  it("どの書類にも準備中と完了の選択肢がある", () => {
    for (const [docId, options] of Object.entries(PREP_DOC_STATUS_OPTIONS)) {
      expect(options.some((o) => !o.done), `${docId} に準備中がない`).toBe(true);
      expect(options.some((o) => o.done), `${docId} に完了がない`).toBe(true);
    }
  });
  it("prepStatusOption は選択中の選択肢を返す（未選択は null）", () => {
    expect(prepStatusOption("zairyu", "預かった")?.done).toBe(true);
    expect(prepStatusOption("zairyu", "")).toBeNull();
  });
});

describe("在留資格認定申請（認定）", () => {
  it("認定は推薦状が必要で、日本での課税・保険関係の書類は不要", () => {
    const ninteiIds = evaluatePrepChecklist(
      meta({ app_type: "認定", has_kokuho: true, has_nenkin: true, target_reiwa: 7 }),
      sources({}),
    ).items.map((x) => x.def.id);
    expect(ninteiIds).toContain("suisenjo");
    // 海外から呼ぶ申請のため、在留カード・日本での課税実績・保険加入の書類は出さない
    for (const id of [
      "zairyu",
      "gensen",
      "kazei",
      "nozei_shiken",
      "nozei_kokuho",
      "hokensho",
      "nenkin",
    ]) {
      expect(ninteiIds).not.toContain(id);
    }
  });
  it("更新には推薦状は不要", () => {
    const ids = evaluatePrepChecklist(
      meta({ app_type: "更新", has_kokuho: true, has_nenkin: true, target_reiwa: 7 }),
      sources({}),
    ).items.map((x) => x.def.id);
    expect(ids).not.toContain("suisenjo");
  });
});

describe("letterPackTrackingUrl", () => {
  it("追跡番号から記号を除いて日本郵便の追跡ページを組み立てる", () => {
    expect(letterPackTrackingUrl("1234-5678-9012")).toBe(
      "https://trackings.post.japanpost.jp/services/srv/search/direct?searchKind=S002&locale=ja&reqCodeNo1=123456789012",
    );
  });
});

describe("合格証の組み合わせ（cert_pattern）", () => {
  const ids = (pattern: PrepChecklistMeta["cert_pattern"]) =>
    evaluatePrepChecklist(
      meta({ app_type: "特定活動", cert_pattern: pattern }),
      sources({}),
    ).items
      .map((x) => x.def.id)
      .filter((id) => ["cert_senmonkyu", "cert_nihongo", "cert_senmongai", "hyoka_chosho"].includes(id))
      .sort();

  it("未選択のときは合格証3種を表示（調書は出さない）", () => {
    expect(ids("")).toEqual(["cert_nihongo", "cert_senmongai", "cert_senmonkyu"].sort());
  });
  it("専門級あり（同じ分野）→ 専門級のみ", () => {
    expect(ids("専門級")).toEqual(["cert_senmonkyu"]);
  });
  it("専門級以外の分野で就職（専門級あり）→ 専門外＋専門級", () => {
    expect(ids("別分野・専門級")).toEqual(["cert_senmongai", "cert_senmonkyu"].sort());
  });
  it("専門級なし → 専門外＋日本語（日本語は必須）", () => {
    expect(ids("専門外・日本語")).toEqual(["cert_nihongo", "cert_senmongai"].sort());
  });
  it("専門級なし・技能実習2号を良好修了 → 技能評価調書", () => {
    expect(ids("技能評価調書")).toEqual(["hyoka_chosho"]);
  });
  it("専門級以外の分野で就職（技能評価調書あり）→ 専門外＋技能評価調書", () => {
    expect(ids("専門外・技能評価調書")).toEqual(["cert_senmongai", "hyoka_chosho"].sort());
  });
  it("特定技能２号の申請は、組み合わせが空のままでも２号の合格証だけ（日本語・専門外は出ない）", () => {
    const got = evaluatePrepChecklist(
      meta({ app_type: "変更", app_content: SSW2_APP_CONTENT, cert_pattern: "" }),
      sources({}),
    ).items
      .map((x) => x.def.id)
      .filter((id) =>
        ["cert_senmonkyu", "cert_nihongo", "cert_senmongai", "cert_ssw2", "hyoka_chosho"].includes(id),
      );
    expect(got).toEqual(["cert_ssw2"]);
  });
  it("更新申請には合格証・調書は出ない", () => {
    const updateIds = evaluatePrepChecklist(
      meta({ app_type: "更新", cert_pattern: "専門級" }),
      sources({}),
    ).items.map((x) => x.def.id);
    expect(updateIds).not.toContain("cert_senmonkyu");
    expect(updateIds).not.toContain("hyoka_chosho");
  });
});

describe("prepProgressOf", () => {
  // 申請準備のTODO一覧に出す「書類 ○%（○/○件）」の計算
  const items = (n: number, doneCount: number) =>
    Array.from({ length: n }, (_, i) => ({
      def: PREP_DOC_DEFS[i],
      required: true,
      satisfied: i < doneCount,
      fileSatisfied: i < doneCount,
    }));

  it("必要書類が0件（申請種別未選択）のときは0%", () => {
    expect(prepProgressOf([])).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it("何件中何件そろったかと％を返す", () => {
    expect(prepProgressOf(items(4, 1))).toEqual({ done: 1, total: 4, percent: 25 });
    expect(prepProgressOf(items(3, 3))).toEqual({ done: 3, total: 3, percent: 100 });
  });

  it("割り切れないときは四捨五入する", () => {
    expect(prepProgressOf(items(3, 1)).percent).toBe(33);
    expect(prepProgressOf(items(3, 2)).percent).toBe(67);
  });

  it("チェックリストの判定（evaluatePrepChecklist）とつないで計算できる", () => {
    const { items: evaluated } = evaluatePrepChecklist(
      meta({ app_type: "更新", target_reiwa: 7 }),
      sources({}),
    );
    expect(prepProgressOf(evaluated)).toEqual({
      done: 0,
      total: evaluated.length,
      percent: 0,
    });
  });
});

describe("prepApplyDocKey", () => {
  // 申請する書類（最後に添付する完成した書類）の保存キー
  it("TODO番号ごとに別のキーになる", () => {
    expect(prepApplyDocKey("TODO-1306")).toBe("prep_shinsei_1306");
    expect(prepApplyDocKey("1306")).toBe("prep_shinsei_1306");
    expect(prepApplyDocKey("todo 1306")).toBe("prep_shinsei_1306");
  });

  it("番号未設定のときは基本キー", () => {
    expect(prepApplyDocKey("")).toBe("prep_shinsei");
  });

  it("保存キーの制限（英数字と_のみ・32文字まで）に収まる", () => {
    for (const no of ["TODO-1306", "", "TODO-999999999999999999"]) {
      const key = prepApplyDocKey(no);
      expect(key).toMatch(/^[a-z0-9_]{1,32}$/);
      // 2枚目以降の枝番を足しても収まる
      expect(prepPageKey(key, 99)).toMatch(/^[a-z0-9_]{1,32}$/);
    }
  });

  it("枝番キーは同じ書類として扱われる", () => {
    const key = prepApplyDocKey("TODO-1306");
    expect(isPrepPageKeyOf(key, prepPageKey(key, 2))).toBe(true);
    expect(isPrepPageKeyOf(key, prepApplyDocKey("TODO-1307"))).toBe(false);
  });
});

describe("発行依頼先（課税証明書・納税証明書の「発行依頼中」）", () => {
  const 依頼先を出す書類 = ["kazei", "nozei_shiken", "nozei_kokuho"];

  it("依頼先の名簿はこの4名", () => {
    expect([...PREP_ISSUE_REQUEST_OPTIONS]).toEqual([
      "VUONG VAN THANH",
      "NGAさん",
      "野口　明菜",
      "秋吉　伽恋",
    ]);
  });

  it.each(依頼先を出す書類)("%s の「発行依頼中」で発行依頼先と依頼日を入れられる", (docId) => {
    const opt = PREP_DOC_STATUS_OPTIONS[docId].find((o) => o.value === "発行依頼中");
    expect(opt?.extras).toEqual([
      { kind: "issuer", label: "発行依頼先（誰に依頼したか）" },
      { kind: "date", label: "依頼日" },
    ]);
  });

  it.each(依頼先を出す書類)("%s の「発行依頼中」はまだ完了ではない", (docId) => {
    const opt = PREP_DOC_STATUS_OPTIONS[docId].find((o) => o.value === "発行依頼中");
    expect(opt?.done).toBe(false);
  });

  it("担当者の名簿（社内）は発行依頼先とは別のまま", () => {
    // 申請準備の担当者は社内の名簿。VUONG VAN THANH などは入れない
    expect(PREP_TANTOU_OPTIONS).not.toContain("VUONG VAN THANH");
    expect(PREP_ISSUE_REQUEST_OPTIONS).not.toContain("市原　彩奈");
  });
});

describe("在留期間の更新許可（特定活動）で外す書類", () => {
  // 特定活動ビザの更新は短い期間の延長なので、税に関する書類は求められない
  const meta = {
    ...EMPTY_PREP_META,
    app_type: "更新" as const,
    app_content: TOKUTEI_KATSUDO_RENEWAL_CONTENT,
    has_kokuho: true,
    has_nenkin: true,
  };
  const 税の書類 = ["gensen", "kazei", "nozei_shiken", "nozei_kokuho"];

  it.each(税の書類)("%s は必要書類に出ない", (docId) => {
    const def = PREP_DOC_DEFS.find((d) => d.id === docId)!;
    expect(isRequired(def, meta)).toBe(false);
  });

  it("特定技能の更新では、これまでどおり出る", () => {
    const ssw = { ...meta, app_content: "特定技能更新の準備中" };
    for (const docId of ["gensen", "kazei", "nozei_shiken"]) {
      const def = PREP_DOC_DEFS.find((d) => d.id === docId)!;
      expect(isRequired(def, ssw)).toBe(true);
    }
  });

  it("税以外の書類は、特定活動の更新でも出る", () => {
    for (const docId of ["zairyu", "passport", "photo"]) {
      const def = PREP_DOC_DEFS.find((d) => d.id === docId)!;
      expect(isRequired(def, meta)).toBe(true);
    }
  });

  it("申請の内容を選んでいなければ、これまでどおり出る（既存データを消さない）", () => {
    const old = { ...meta, app_content: "" };
    const def = PREP_DOC_DEFS.find((d) => d.id === "kazei")!;
    expect(isRequired(def, old)).toBe(true);
  });
});

describe("源泉徴収票と課税証明書の金額の照合", () => {
  it("金額の読み取り・「+」区切りの保存形式", () => {
    expect(prepAmountValue("1,710,036")).toBe(1710036);
    expect(prepAmountValue("８７１，６０８円")).toBe(871608);
    expect(prepAmountValue("")).toBeNull();
    expect(parsePrepAmounts("871608+500000")).toEqual(["871608", "500000"]);
    expect(parsePrepAmounts("")).toEqual([]);
    expect(serializePrepAmounts(["871,608", "", "500,000円"])).toBe("871608+500000");
    expect(sumPrepAmounts("871608+500000")).toBe(1371608);
    // 以前の1件だけの保存（「,」入り）もそのまま読める
    expect(sumPrepAmounts("871,608")).toBe(871608);
  });

  it("一致・足りない・多い・未入力を判定する", () => {
    expect(compareGensenKazei("1,710,036", "1710036").ok).toBe(true);
    const short = compareGensenKazei("1,710,036", "871608");
    expect(short.ok).toBe(false);
    expect(short.diff).toBe(838428);
    expect(short.text).toContain("源泉徴収票が 838,428円 足りません");
    const over = compareGensenKazei("1,710,036", "871608+1000000");
    expect(over.ok).toBe(false);
    expect(over.text).toContain("161,572円 多く");
    expect(compareGensenKazei("", "871608").ok).toBeNull();
    expect(compareGensenKazei("1,710,036", "").text).toContain("源泉徴収票の金額が未入力");
    expect(compareGensenKazei("", "").ok).toBeNull();
    expect(compareGensenKazei("1,710,036", "871608+838428").ok).toBe(true);
  });
});

describe("別の年度の課税・納税証明書で対応する（use_reiwa）", () => {
  const kazei = PREP_DOC_DEFS.find((d) => d.id === "kazei")!;
  it("使う年度が入っていればそれ、無ければ対象年度", () => {
    expect(docYearFor(kazei, { target_reiwa: 7 })).toBe(7);
    expect(docYearFor(kazei, { target_reiwa: 7 }, { kazei: 6 })).toBe(6);
    expect(docYearFor(kazei, { target_reiwa: 7 }, { kazei: null })).toBe(7);
  });
  it("キーから令和年を読む（枝番も）", () => {
    expect(yearOfPrepDocKey("prep_kazei", "prep_kazei_r6")).toBe(6);
    expect(yearOfPrepDocKey("prep_kazei", "prep_kazei_r6_p2")).toBe(6);
    expect(yearOfPrepDocKey("prep_kazei", "prep_nozei_shiken_r6")).toBeNull();
    expect(yearOfPrepDocKey("prep_kazei", "prep_kazei")).toBeNull();
  });
  it("対象年度以外で添付されている年度を新しい順に出す", () => {
    const docs = [
      { doc_key: "prep_kazei_r5", storage_path: "x" },
      { doc_key: "prep_kazei_r6_p2", storage_path: "x" },
      { doc_key: "prep_kazei_r7", storage_path: "x" },
      { doc_key: "prep_kazei_r4", storage_path: "" },
    ];
    expect(otherAttachedYears(kazei, docs, 7)).toEqual([6, 5]);
  });
  it("別の年度で対応すると、その年度の添付で揃っている扱いになる", () => {
    const meta = { ...EMPTY_PREP_META, app_type: "更新" as const, target_reiwa: 7 };
    const filled = new Set(["prep_kazei_r6"]);
    expect(isSatisfied(kazei, meta, { filledDocKeys: filled, photoPath: null, healthComplete: false })).toBe(false);
    expect(
      isSatisfied(kazei, meta, { filledDocKeys: filled, photoPath: null, healthComplete: false, yearOverrides: { kazei: 6 } }),
    ).toBe(true);
  });
});

describe("転用番号で申請する（旧「転用番号で対応する」）", () => {
  it("今の言い方は課税証明書・納税証明書・源泉徴収票で完了（添付なし）", () => {
    for (const docId of ["kazei", "nozei_shiken", "nozei_kokuho", "gensen"]) {
      expect(isDocComplete(docId, false, PREP_STATUS_REUSE_NO)).toBe(true);
      expect(prepStatusOption(docId, PREP_STATUS_REUSE_NO)?.noFile).toBe(true);
    }
  });

  it("古い言い方で保存されていても同じ扱い", () => {
    expect(normalizePrepStatus("転用番号で対応する")).toBe("転用番号で申請する");
    expect(normalizePrepStatus("発行完了")).toBe("発行完了");
    // 納税証明書の未納の言い方も旧→新にそろえる
    expect(normalizePrepStatus("未納のため領収書発行待ち")).toBe(PREP_STATUS_UNPAID_WAIT);
    expect(prepStatusOption("nozei_shiken", "未納のため領収書発行待ち")?.value).toBe(PREP_STATUS_UNPAID_WAIT);
    expect(prepStatusOption("nozei_kokuho", "未納のため領収書発行待ち")?.done).toBe(false);
    expect(isDocComplete("kazei", false, "転用番号で対応する")).toBe(true);
    expect(prepStatusOption("kazei", "転用番号で対応する")?.value).toBe("転用番号で申請する");
  });
});

describe("立替払いの準備状況（納税証明書・年金記録）", () => {
  it("納税証明書（市県民税・国保税）と年金記録に、立替払いの2つの選択肢がある（準備中扱い）", () => {
    for (const docId of ["nozei_shiken", "nozei_kokuho", "nenkin"]) {
      const a = prepStatusOption(docId, PREP_STATUS_ADVANCE_INSTRUCTED);
      const b = prepStatusOption(docId, PREP_STATUS_ADVANCE_PAID);
      expect(a?.done).toBe(false);
      expect(b?.done).toBe(false);
      // どちらも口座案内（国籍別の画像）と督促への導線を出す
      expect(a?.extras?.some((e) => e.kind === "bank_guide")).toBe(true);
      expect(a?.extras?.some((e) => e.kind === "reminder")).toBe(true);
      expect(b?.extras?.some((e) => e.kind === "bank_guide")).toBe(true);
    }
    expect(isAdvancePrepStatus(PREP_STATUS_ADVANCE_INSTRUCTED)).toBe(true);
    expect(isAdvancePrepStatus(PREP_STATUS_ADVANCE_PAID)).toBe(true);
    expect(isAdvancePrepStatus("発行完了")).toBe(false);
  });
  it("課税証明書には立替払いの選択肢を出さない", () => {
    expect(prepStatusOption("kazei", PREP_STATUS_ADVANCE_INSTRUCTED)).toBeNull();
  });
});

describe("源泉徴収票の金額の入力欄（もう1枚追加）", () => {
  it("足した空の欄も並べる。何も無ければ空欄1つ", () => {
    expect(prepAmountRows("184648+")).toEqual(["184648", ""]);
    expect(prepAmountRows("")).toEqual([""]);
    expect(prepAmountRows("871608+500000")).toEqual(["871608", "500000"]);
  });
});

describe("推薦状が要るか", () => {
  it("カンボジアは在留資格を問わず、ベトナムは技能実習のときだけ（未登録は出す）", async () => {
    const { suisenjoRequired } = await import("./application-prep");
    expect(suisenjoRequired("カンボジア", "特定活動")).toBe(true);
    expect(suisenjoRequired("ベトナム", "技能実習3号ロ")).toBe(true);
    expect(suisenjoRequired("ベトナム", "特定活動")).toBe(false);
    expect(suisenjoRequired("ベトナム", "")).toBe(true);
    expect(suisenjoRequired("インドネシア", "技能実習2号ロ")).toBe(false);
    expect(suisenjoRequired("", "")).toBe(true);
  });
});

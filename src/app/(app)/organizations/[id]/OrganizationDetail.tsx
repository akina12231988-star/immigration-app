"use client";

import { OrgIcon } from "@/components/organizations/OrgIcon";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { OrgEditContext, type OrgEditSection } from "@/components/organizations/OrgEditContext";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { UnsavedChangesGuard } from "@/components/UnsavedChangesGuard";
import { createClient } from "@/lib/supabase/client";
import { updateOrganization } from "@/lib/supabase/queries/organizations";
import {
  OrganizationFormBody,
  organizationToInput,
} from "../OrganizationFormFields";
import {
  isContractedOrg,
  requiredSupportStaffCount,
  orgSupportManagers,
  orgSupportStaff,
} from "@/lib/support-system";
import type { Organization } from "@/types/db";
import { OrgTabBar, OrgTabProvider, type OrgTabId } from "@/components/organizations/OrgTabs";

// 所属機関の詳細表示。開いた時点で入力済みの欄は表示のみ・未記入の欄はそのまま入力できる。
// 「編集」を押すとこの画面がそのまま編集モードになり、入力済みの項目も直して保存できる
// （以前の「会社・機関を編集」モーダルは廃止し、この画面に統一した）
export function OrganizationDetail({
  organization,
  managerNames = [],
  staffNames = [],
  workerCount = 0,
  roster,
  ssw2,
  contacts,
  iconUrls = {},
}: {
  organization: Organization;
  iconUrls?: Record<string, string>; // ロゴマーク・代表者の顔写真の保存先 → 表示用URL（0221）
  managerNames?: string[]; // 支援責任者にしている従業員（/employees で設定）
  staffNames?: string[]; // 支援担当者にしている従業員（/employees で設定）
  workerCount?: number; // この機関に在籍している1号特定技能外国人数
  roster?: ReactNode; // 在籍者・過去の在籍者（「支援体制・在籍者」のタブに出す）
  ssw2?: ReactNode; // 特定技能２号の指導体制（「２号の指導体制」のタブに出す）
  contacts?: ReactNode; // 会社との連絡の記録（「連絡の記録」のタブに出す）
}) {
  // 案B: 中身はそのままで、タブに分けて見せる
  const [tab, setTab] = useState<OrgTabId>("company");
  const router = useRouter();
  // #council（申請書に貼る情報のフリー欄から）で開いたら「提出書類」タブに切り替えて、協力確認書の提出の欄へ移動する
  useEffect(() => {
    // #ssw2（申請準備の1-32号の行から）で開いたら「２号の指導体制」タブにする
    if (window.location.hash === "#ssw2") {
      void Promise.resolve().then(() => setTab("ssw2"));
      return;
    }
    if (window.location.hash !== "#council") return;
    void Promise.resolve().then(() => {
      setTab("docs");
      setTimeout(() => document.getElementById("council")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    });
  }, []);
  // snapshot = 表示のみにする基準（保存すると入力した欄も表示に切り替わる）
  const [snapshot, setSnapshot] = useState(() => organizationToInput(organization));
  const [form, setForm] = useState(() => organizationToInput(organization));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  // 編集モード: 入力済みの項目のロックを外して、この画面のまま修正できる
  const [editing, setEditing] = useState(false);

  const formDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(snapshot),
    [form, snapshot],
  );
  // 別に保存している欄（２号の指導体制など）。画面の「編集」「編集した内容を保存」で一緒に扱う
  const sections = useRef(new Map<string, OrgEditSection>());
  const [sectionDirty, setSectionDirty] = useState<Set<string>>(new Set());
  const registerSection = useCallback((key: string, section: OrgEditSection | null) => {
    if (section) sections.current.set(key, section);
    else sections.current.delete(key);
    setSectionDirty((prev) => {
      const has = prev.has(key);
      const want = !!section?.dirty;
      if (has === want) return prev;
      const next = new Set(prev);
      if (want) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const editCtx = useMemo(() => ({ editing, register: registerSection }), [editing, registerSection]);
  const dirty = formDirty || sectionDirty.size > 0;

  // 支援体制の表示は保存済みの内容（form ではなく organization）を使う
  const managers = orgSupportManagers(organization.intake);
  const supportStaff = orgSupportStaff(organization.intake);
  const dual = managers.filter((n) => supportStaff.includes(n));
  // 在籍数から必要な支援担当者の人数を出す（支援担当者1人当たり50人未満）
  const needStaff = requiredSupportStaffCount(workerCount);
  const shortage = Math.max(0, needStaff - supportStaff.length);
  const contractStatus = (organization.intake?.support_contract_status ?? "").trim();
  const contracted = isContractedOrg(organization.intake, workerCount);

  // 保存できたら true（移動前の確認の「保存して移動」でも使う）
  const handleSave = async (): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      if (formDirty) {
        await updateOrganization(createClient(), organization.id, {
          ...form,
          name: form.name.trim(),
        });
        setSnapshot(form);
      }
      // 別に保存している欄（２号の指導体制など）も保存する
      for (const s of sections.current.values()) {
        if (s.dirty && !(await s.save())) throw new Error("２号の指導体制などの欄を保存できませんでした");
      }
      setEditing(false);
      setNotice({ ok: true, message: "保存しました" });
      router.refresh();
      return true;
    } catch (err) {
      setNotice({
        ok: false,
        message: `保存に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <OrgEditContext.Provider value={editCtx}>
    <div className="flex flex-col gap-4">
      {/* 保存していない変更があるまま別の画面へ行くときの確認 */}
      <UnsavedChangesGuard
        dirty={dirty}
        onSave={handleSave}
        saveLabel={editing ? "編集した内容を保存" : "入力した内容を保存"}
      />
      {/* 会社名のバー・編集ボタン・タブは上部に固定して、下にスクロールしても常に見えるようにする。
          ボタンは表示モードでは「編集」、編集モードでは「編集した内容を保存」に切り替わる */}
      <div className="sticky top-0 z-20 -mx-4 -mt-4 flex flex-col gap-3 border-b border-border bg-background px-4 pb-3 pt-2 shadow-sm md:-mx-8 md:-mt-6 md:px-8 md:pt-3">
      <AppHeader title={organization.name} backHref="/organizations" />
      {notice && (
        <p
          role="status"
          className={`rounded-lg px-3 py-2 text-sm ${
            notice.ok ? "bg-brand/10 text-brand" : "bg-seal/10 text-seal"
          }`}
        >
          {notice.message}
        </p>
      )}
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs leading-relaxed text-muted">
          {editing
            ? "編集モードです。入力済みの項目もこの画面のまま修正して保存できます。"
            : "未記入の欄はこの画面でそのまま入力して保存できます。入力済みの項目を修正する場合は「編集」を押してください。"}
        </p>
        {editing ? (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                // 変更を破棄して表示モードに戻す（別に保存している欄も元に戻す）
                setForm(snapshot);
                for (const s of sections.current.values()) s.reset();
                setEditing(false);
              }}
              className="flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold text-muted"
            >
              <X size={14} />
              編集をやめる
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={busy || !dirty}
              className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
            >
              {busy ? "保存中…" : "編集した内容を保存"}
            </button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            {dirty && (
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={busy}
                className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-foreground disabled:opacity-50"
              >
                {busy ? "保存中…" : "入力した内容を保存"}
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-bold"
            >
              <Pencil size={14} />
              編集
            </button>
          </div>
        )}
      </div>
      <OrgTabBar tab={tab} onChange={setTab} />
      </div>

      {/* ロゴマーク・代表者の顔写真。画像をドラッグ＆ドロップ（または押して選ぶ）で登録・差し替え */}
      {tab === "company" && (
        <Card className="p-4">
          <h2 className="mb-1 text-sm font-bold">アイコン画像</h2>
          <p className="mb-3 text-[11px] text-muted">
            ロゴマークと代表者の顔写真を登録できます。画像を枠にドラッグ＆ドロップするか、枠を押して選んでください。
            ロゴマーク（無ければ顔写真）は所属機関の一覧の名前の横にも出ます。
          </p>
          <div className="flex flex-wrap gap-6">
            <OrgIcon
              organizationId={organization.id}
              kind="logo"
              initialUrl={(organization.logo_path && iconUrls[organization.logo_path]) || null}
              canEdit
            />
            <OrgIcon
              organizationId={organization.id}
              kind="rep_photo"
              initialUrl={(organization.rep_photo_path && iconUrls[organization.rep_photo_path]) || null}
              canEdit
            />
          </div>
        </Card>
      )}
      {tab === "support" && (
        <>
          {/* 支援体制（令和9年4月1日施行の要件）。在籍数と選任状況をひと目で確認できるようにする */}
          <Card className="p-4">
            <h2 className="mb-1 text-sm font-bold">支援体制</h2>
            <p className="mb-1 text-xs">
              <span className="text-muted">支援委託の状況: </span>
              <span className="font-bold">{contractStatus || "未設定"}</span>
              <span className="ml-2 text-muted">
                {contracted
                  ? "委託を受けている機関として数えています"
                  : "委託を受けている機関として数えていません"}
              </span>
            </p>
            <p className="text-xs">
              <span className="text-muted">在籍（1号特定技能）: </span>
              <span className="font-bold">{workerCount}名</span>
              <span className="ml-2 text-muted">
                必要な支援担当者: {needStaff}名（選任 {supportStaff.length}名）
              </span>
              {shortage > 0 && <span className="font-bold text-seal"> ← {shortage}名不足</span>}
            </p>
            <p className="mt-1 text-xs">
              <span className="text-muted">支援責任者: </span>
              {managers.length > 0 ? (
                managers.join("・")
              ) : (
                <span className="font-bold text-seal">未選任（1人以上必要）</span>
              )}
            </p>
            <p className="text-xs">
              <span className="text-muted">支援担当者: </span>
              {supportStaff.length > 0 ? (
                supportStaff.join("・")
              ) : (
                <span className="font-bold text-seal">未選任（1人以上必要）</span>
              )}
            </p>
            {dual.length > 0 && <p className="text-xs text-muted">兼任: {dual.join("・")}</p>}
          </Card>
        </>
      )}
      {/* 入力欄はどのタブでも描いたままにして（入力中の内容が消えないように）、タブで見せる所だけ切り替える */}
      <OrgTabProvider tab={tab}>
      {/* ２号の指導体制・連絡の記録のタブは入力欄を持たないので、フォームのカードごと隠す */}
      <Card className={`p-4 ${tab === "ssw2" || tab === "contacts" ? "hidden" : ""}`}>
        <div className="flex flex-col gap-2.5">
          <OrganizationFormBody
            form={form}
            setForm={setForm}
            managerNames={managerNames}
            staffNames={staffNames}
            orgId={organization.id}
            snapshot={editing ? null : snapshot}
          />
          <Button fullWidth disabled={busy || !dirty} onClick={() => void handleSave()} className="mt-1">
            {busy ? "保存中…" : editing ? "編集した内容を保存" : "入力した内容を保存"}
          </Button>
        </div>
      </Card>
      </OrgTabProvider>
      {tab === "support" && roster}
      {tab === "ssw2" && ssw2}
      {tab === "contacts" && contacts}
    </div>
    </OrgEditContext.Provider>
  );
}

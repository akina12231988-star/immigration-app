"use client";

import { useEffect, useState } from "react";

// ファイルのドラッグ&ドロップを受け付ける領域。
// 「追加」ボタン（hidden な input[type=file]）と併用でき、
// この領域にファイルを落としても同じアップロード処理が動く。
// dropLabel を渡すと、ファイルを画面に持ってきている間はこの領域を点線で囲み、
// 上に重ねたときに「ここに離すと◯◯に添付します」と大きく出す（どこに落とせばよいか分かるように）
export function FileDropArea({
  id,
  onFiles,
  disabled = false,
  className = "",
  style,
  title = "ここにファイルをドロップしてもアップロードできます",
  dropLabel,
  dropHighlight = !!dropLabel,
  children,
}: {
  id?: string;
  onFiles: (files: FileList) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  dropLabel?: string; // 重ねたときに出す添付先の名前
  dropHighlight?: boolean; // ファイルを持ってきている間、点線で囲む（表の中など、dropLabel の文字が入らない小さい枠用）
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  const dragging = useFileDragging(dropHighlight && !disabled);

  return (
    <div
      id={id}
      className={`${className} ${dropLabel ? "relative" : ""} ${over ? "border-brand ring-2 ring-brand/30" : ""} ${
        dragging && !over ? "outline-dashed outline-2 -outline-offset-2 outline-brand/50" : ""
      }`}
      style={style}
      title={disabled ? undefined : title}
      onDragOver={(e) => {
        if (disabled) return;
        // ドロップを受け付けるにはブラウザの既定動作を止める必要がある
        e.preventDefault();
        if (!over) setOver(true);
      }}
      onDragLeave={(e) => {
        // 子要素へ移っただけのときは解除しない
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setOver(false);
      }}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(false);
        const files = e.dataTransfer?.files;
        if (files && files.length > 0) onFiles(files);
      }}
    >
      {children}
      {dropLabel && over && !disabled && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] border-2 border-dashed border-brand bg-brand/10 p-2">
          <span className="rounded-lg bg-brand px-3 py-1.5 text-center text-sm font-black text-brand-foreground shadow">
            ここに離すと「{dropLabel}」に添付します
          </span>
        </div>
      )}
    </div>
  );
}

// ファイルを画面の上に持ってきている間 true（ファイル以外のドラッグ・画面の外へ出たとき・落としたときは false）
function useFileDragging(enabled: boolean): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let depth = 0;
    const isFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!isFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!isFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onEnd = () => {
      depth = 0;
      setDragging(false);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onEnd);
    window.addEventListener("dragend", onEnd);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onEnd);
      window.removeEventListener("dragend", onEnd);
    };
  }, [enabled]);
  return enabled && dragging;
}

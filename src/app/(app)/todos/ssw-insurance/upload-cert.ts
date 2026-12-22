import { compressImage } from "@/lib/image-compress";
import { createClient } from "@/lib/supabase/client";
import { createSswCertTicket } from "./actions";

export interface UploadedSswCertFile {
  path: string;
  fileName: string;
  mimeType: string;
}

// 被保険者証などの画像・PDFを保存先に置く（記録は registerSswCert で行う）。
// 特定技能総合保険の画面と外国人詳細の両方で使う
export async function uploadSswCertFile(workerId: string, file: File): Promise<UploadedSswCertFile> {
  const { blob, fileName, mimeType } = await compressImage(file);
  const ticket = await createSswCertTicket(workerId, fileName, mimeType);
  if (!ticket.ok) throw new Error(ticket.message);
  const { error } = await createClient()
    .storage.from("app-files")
    .uploadToSignedUrl(ticket.path, ticket.token, blob, { contentType: mimeType });
  if (error) throw new Error(`アップロードに失敗しました: ${error.message}`);
  return { path: ticket.path, fileName, mimeType };
}

import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system/legacy";

import type { LocalSqliteRepository } from "@/data/sqlite/localRepository";
import type { ImportPreview, ImportResult } from "@/domain/models";
import { imageFileName, protectImage } from "@/services/media/imageProtection";
import { IMAGE_DIR } from "@/services/media/persistImage";

import type { BackupBundle } from "./bundle";
import { requireFreeSpace } from "./freeSpace";

/**
 * フルバックアップの復元 (docs/specs/follow-up/data-protection.md SAFE02・SAFE03)。
 * 写真はDBのトランザクションに入れられない。書き出すファイル名を先に控えておき、
 * 失敗したときと、途中で終わった次の起動のときに、使われなかった分だけを消す。
 */

type RestoreRepository = Pick<LocalSqliteRepository, "imports" | "images" | "settings">;

const EXTENSIONS: [string, string][] = [
  ["iVBORw0KGgo", "png"],
  ["R0lGOD", "gif"],
  ["UklGR", "webp"],
];

/** 中身から拡張子を決める。バンドル内の id はファイル名に使わない(パスを含みうるため)。 */
function newImageName(base64: string): string {
  const found = EXTENSIONS.find(([head]) => base64.startsWith(head));
  return `${Crypto.randomUUID()}.${found?.[1] ?? "jpg"}`;
}

export async function restoreFullBackup(
  bundle: BackupBundle,
  repository: RestoreRepository,
): Promise<ImportResult & { preview: ImportPreview }> {
  // 確認画面を出してから状態が変わっていることがあるので、直前に数え直す。
  const preview = await repository.imports.previewFullBackup(bundle);
  const targets = preview.images.ids.map((id) => ({ id, name: newImageName(bundle.images[id]) }));
  await requireFreeSpace(
    targets.reduce((total, { id }) => total + Math.ceil((bundle.images[id].length * 3) / 4), 0),
  );

  const files = targets.map(({ name }) => name);
  if (files.length > 0) {
    await repository.settings.setPreference("restoreInProgress", {
      startedAt: new Date().toISOString(),
      files,
    });
  }
  const written = new Map<string, string>();
  try {
    if (files.length > 0) await FileSystem.makeDirectoryAsync(IMAGE_DIR, { intermediates: true });
    for (const { id, name } of targets) {
      const uri = IMAGE_DIR + name;
      protectImage(uri);
      try {
        await FileSystem.writeAsStringAsync(uri, bundle.images[id], {
          encoding: FileSystem.EncodingType.Base64,
        });
        written.set(id, uri);
      } catch {
        // 1枚だけなら欠損として続ける。容量が尽きたのなら、残りも書けないので止める。
        await requireFreeSpace(0);
      }
    }
    const result = await repository.imports.importFullBackup(bundle, (id) => written.get(id));
    return { ...result, preview };
  } finally {
    // 成功しても失敗しても、参照されなかったファイルだけを片付ける。
    await finishRestore(files, repository).catch(() => {});
  }
}

/** 途中で終わった復元の後始末。起動後、画像の整理などを始める前に呼ぶ。 */
export async function recoverInterruptedRestore(repository: RestoreRepository): Promise<boolean> {
  const { restoreInProgress } = await repository.settings.getPreferences();
  if (!restoreInProgress) return false;
  await finishRestore(restoreInProgress.files, repository);
  return true;
}

async function finishRestore(files: string[], repository: RestoreRepository): Promise<void> {
  if (files.length === 0) return;
  // 参照を読めなければ例外になり、1枚も消さない。控えも残るので次の起動でやり直せる。
  const referenced = new Set((await repository.images.listAll()).map(imageFileName));
  for (const file of files) {
    const name = imageFileName(file);
    if (name && !referenced.has(name)) {
      await FileSystem.deleteAsync(IMAGE_DIR + name, { idempotent: true });
    }
  }
  await repository.settings.setPreference("restoreInProgress", undefined);
}

import type { LocalSqliteRepository } from "@/data/sqlite";
import type { Draft, SaveDraftInput } from "@/domain/models";
import { toPhoto } from "@/domain/photos";

/**
 * 登録フォームを開いたまま別のアプリへ移り、その間に OS がこのアプリを終わらせたときの回収
 * (docs/specs/follow-up/quality.md PERF09)。入力の控えと、撮り終えていた写真を「あとで整理」に残す。
 */
export async function recoverInterruptedForm(
  repository: LocalSqliteRepository,
  photoUri: string | null,
): Promise<Draft | null> {
  const { unsavedForm } = await repository.settings.getPreferences();
  if (!unsavedForm && !photoUri) return null;
  const input = addPhoto(unsavedForm?.input ?? { sourceType: "manual" }, photoUri);
  return repository.transaction(async () => {
    const existing = unsavedForm?.draftId
      ? await repository.drafts.findById(unsavedForm.draftId)
      : null;
    const draft = existing
      ? await repository.drafts.update(existing.id, input, existing.updatedAt)
      : await repository.drafts.create(input);
    // 控えを消すのは、下書きに残せたときだけ。
    await repository.settings.setPreference("unsavedForm", undefined);
    return draft;
  });
}

function addPhoto(input: SaveDraftInput, uri: string | null): SaveDraftInput {
  if (!uri) return input;
  if (!input.imageUri) return { ...input, imageUri: uri };
  const form = input.form ?? { version: 1 as const };
  return { ...input, form: { ...form, photos: [...(form.photos ?? []), toPhoto(uri)] } };
}

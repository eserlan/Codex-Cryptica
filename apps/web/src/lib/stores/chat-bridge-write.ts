import { normalizeEntityLabels } from "schema";
import type { CommitNote } from "chat-bridge-engine";
import type { LocalEntity } from "./vault/types";
import type { vault } from "./vault.svelte";

type Target = Pick<
  typeof vault,
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "updateEntity"
  | "isGuest"
  | "isInitialized"
>;

export const sameLabels = (a?: readonly string[], b?: readonly string[]) => {
  const left = normalizeEntityLabels(a);
  const right = normalizeEntityLabels(b);
  return (
    left.length === right.length &&
    left.every((label, index) => label === right[index])
  );
};

function patchOf(
  { field, body }: Parameters<CommitNote>[1],
  live: Pick<LocalEntity, "content">,
): Partial<LocalEntity> {
  if (field === "gmOnlyLore") return { lore: body };
  if (field === "content") return { content: body };
  // Include verified content so the ordinary update path saves immediately.
  return { title: body, content: live.content ?? "" };
}

export function vaultWriter(
  notes: Target,
  editing: (id: string) => boolean,
): CommitNote {
  return async (before, edit, current) => {
    const id = before.id;
    const available = () =>
      current() &&
      notes.isInitialized &&
      !notes.isGuest &&
      Object.hasOwn(notes.entities, id);
    if (!available()) return "unavailable";
    if (editing(id)) return "editing";
    // The cached preview may omit the entire unedited field.
    await notes.loadEntityContent(id);
    if (!available() || !notes.isContentVerified(id)) return "unavailable";
    if (editing(id)) return "editing";
    const live = notes.entities[id];
    if (
      live.id !== id ||
      live.title !== before.title ||
      (live.content ?? "") !== before.content ||
      (live.lore ?? "") !== (before.gmOnlyLore ?? "") ||
      !sameLabels(live.labels, before.labels)
    )
      return "conflict";
    // updateEntity patches memory synchronously before awaiting the immediate save.
    return (await notes.updateEntity(id, patchOf(edit, live)))
      ? "saved"
      : "unavailable";
  };
}

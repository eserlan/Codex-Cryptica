import type { CommitNote } from "chat-bridge-engine";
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
      live.type !== "note" ||
      live.id !== id ||
      live.title !== before.title ||
      (live.content ?? "") !== before.content ||
      (live.lore ?? "") !== (before.gmOnlyLore ?? "")
    )
      return "conflict";
    // updateEntity patches memory synchronously before awaiting the immediate save.
    const patch =
      edit.field === "gmOnlyLore"
        ? { lore: edit.body }
        : { content: edit.body };
    return (await notes.updateEntity(id, patch)) ? "saved" : "unavailable";
  };
}

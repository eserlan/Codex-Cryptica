import { normalizeEntityLabels } from "schema";
import {
  applyLabelMutation,
  normalizeParentId,
  type CommitLabels,
  type CommitNote,
} from "chat-bridge-engine";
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

type LiveNote = Target["entities"][string];

type Prepared =
  | { ok: true; live: LiveNote }
  | { ok: false; status: "unavailable" | "editing" | "conflict" };

const matchesBefore = (
  live: LiveNote,
  before: Parameters<CommitNote>[0],
): boolean =>
  live.id === before.id &&
  live.title === before.title &&
  (live.content ?? "") === before.content &&
  (live.lore ?? "") === (before.gmOnlyLore ?? "") &&
  sameLabels(live.labels, before.labels) &&
  normalizeParentId(live.parent) === before.parentId;

async function prepareWrite(
  notes: Target,
  editing: (id: string) => boolean,
  before: Parameters<CommitNote>[0],
  current: () => boolean,
): Promise<Prepared> {
  const id = before.id;
  const available = () =>
    current() &&
    notes.isInitialized &&
    !notes.isGuest &&
    Object.hasOwn(notes.entities, id);
  if (!available()) return { ok: false, status: "unavailable" };
  if (editing(id)) return { ok: false, status: "editing" };
  // The cached preview may omit the entire unedited field.
  await notes.loadEntityContent(id);
  if (!available() || !notes.isContentVerified(id))
    return { ok: false, status: "unavailable" };
  if (editing(id)) return { ok: false, status: "editing" };
  const live = notes.entities[id];
  return matchesBefore(live, before)
    ? { ok: true, live }
    : { ok: false, status: "conflict" };
}

export function vaultWriter(
  notes: Target,
  editing: (id: string) => boolean,
): CommitNote {
  return async (before, edit, current) => {
    const prep = await prepareWrite(notes, editing, before, current);
    if (!prep.ok) return prep.status;
    // updateEntity patches memory synchronously before awaiting the immediate save.
    return (await notes.updateEntity(before.id, patchOf(edit, prep.live)))
      ? "saved"
      : "unavailable";
  };
}

export function vaultLabelWriter(
  notes: Target,
  editing: (id: string) => boolean,
): CommitLabels {
  return async (before, edit, current) => {
    const prep = await prepareWrite(notes, editing, before, current);
    if (!prep.ok) return { status: prep.status };
    const liveLabels = normalizeEntityLabels(prep.live.labels);
    const nextLabels = applyLabelMutation(liveLabels, edit);
    if (sameLabels(liveLabels, nextLabels)) {
      return { status: "saved", id: before.id, labels: liveLabels };
    }
    // Include verified content so the ordinary update path saves immediately.
    const ok = await notes.updateEntity(before.id, {
      labels: nextLabels,
      content: prep.live.content ?? "",
    });
    if (!ok) return { status: "unavailable" };
    const persisted = notes.entities[before.id];
    return {
      status: "saved",
      id: before.id,
      labels: normalizeEntityLabels(persisted?.labels ?? nextLabels),
    };
  };
}

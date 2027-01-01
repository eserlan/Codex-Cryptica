import { normalizeEntityAliases, normalizeEntityLabels } from "schema";
import {
  applyAliasMutation,
  applyLabelMutation,
  validateMoveDestination,
  normalizeParentId,
  planTitleRenameAliases,
  wouldCreateCycle,
  type CommitAliases,
  type CommitLabels,
  type CommitMove,
  type CommitNote,
  type MoveEditResult,
} from "chat-bridge-engine";
import { enterCommitting } from "./chat-bridge-change-lifecycle";
import type { LocalEntity } from "./vault/types";
import type { vault } from "./vault.svelte";

type Target = Pick<
  typeof vault,
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "updateEntity"
  | "confirmSaved"
  | "activeVaultId"
  | "isGuest"
  | "isInitialized"
>;

/** "unknown" when the entry changed in memory but may not be on the disk. */
export async function updateDurably(
  notes: Pick<Target, "activeVaultId" | "updateEntity" | "confirmSaved">,
  id: string,
  patch: Partial<LocalEntity>,
): Promise<"saved" | "unknown" | "unavailable"> {
  const vaultId = notes.activeVaultId;
  if (!vaultId || !(await notes.updateEntity(id, patch))) return "unavailable";
  return (await notes.confirmSaved(id, vaultId)) ? "saved" : "unknown";
}

/** For a change that is there already, perhaps after a write that failed. */
const isOnDisk = async (notes: Target, id: string): Promise<boolean> =>
  !!notes.activeVaultId && notes.confirmSaved(id, notes.activeVaultId);

export const sameLabels = (a?: readonly string[], b?: readonly string[]) => {
  const left = normalizeEntityLabels(a);
  const right = normalizeEntityLabels(b);
  return (
    left.length === right.length &&
    left.every((label, index) => label === right[index])
  );
};

export const sameAliases = (a?: readonly string[], b?: readonly string[]) => {
  const left = normalizeEntityAliases(a);
  const right = normalizeEntityAliases(b);
  return (
    left.length === right.length &&
    left.every((alias, index) => alias === right[index])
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
  sameAliases(live.aliases, before.aliases) &&
  normalizeParentId(live.parent) === before.parentId;

async function prepareWrite(
  notes: Target,
  editing: (id: string) => boolean,
  before: Parameters<CommitNote>[0],
  current: () => boolean,
  expectedVaultId?: string,
): Promise<Prepared> {
  const id = before.id;
  const vaultMatches = () =>
    expectedVaultId === undefined ||
    notes.activeVaultId === undefined ||
    notes.activeVaultId === expectedVaultId;
  const available = () =>
    current() &&
    vaultMatches() &&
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
  expectedVaultId?: string,
): CommitNote {
  return async (before, edit, current) => {
    const prep = await prepareWrite(
      notes,
      editing,
      before,
      current,
      edit.expectedVaultId ?? expectedVaultId,
    );
    if (!prep.ok) return prep.status;
    let patch = patchOf(edit, prep.live);
    if (edit.field === "title" && edit.preserveOldTitleAsAlias === true) {
      const planned = planTitleRenameAliases(prep.live, edit.body, true);
      if (!planned.ok) return "invalid";
      patch = { ...patch, aliases: planned.aliases };
    }
    if (!enterCommitting(current)) return "unavailable";
    // updateEntity patches memory synchronously before awaiting the immediate save.
    return updateDurably(notes, before.id, patch);
  };
}

export function vaultLabelWriter(
  notes: Target,
  editing: (id: string) => boolean,
  expectedVaultId?: string,
): CommitLabels {
  return async (before, edit, current) => {
    const prep = await prepareWrite(
      notes,
      editing,
      before,
      current,
      edit.expectedVaultId ?? expectedVaultId,
    );
    if (!prep.ok) return { status: prep.status };
    const liveLabels = normalizeEntityLabels(prep.live.labels);
    const nextLabels = applyLabelMutation(liveLabels, edit);
    if (!enterCommitting(current)) return { status: "unavailable" };
    if (sameLabels(liveLabels, nextLabels)) {
      return (await isOnDisk(notes, before.id))
        ? { status: "saved", id: before.id, labels: liveLabels }
        : { status: "unknown" };
    }
    // Include verified content so the ordinary update path saves immediately.
    const status = await updateDurably(notes, before.id, {
      labels: nextLabels,
      content: prep.live.content ?? "",
    });
    if (status !== "saved") return { status };
    const persisted = notes.entities[before.id];
    return {
      status: "saved",
      id: before.id,
      labels: normalizeEntityLabels(persisted?.labels ?? nextLabels),
    };
  };
}

const MAX_ENTITY_ALIASES = 16;

export function vaultAliasWriter(
  notes: Target,
  editing: (id: string) => boolean,
  expectedVaultId?: string,
): CommitAliases {
  return async (before, edit, current) => {
    const prep = await prepareWrite(
      notes,
      editing,
      before,
      current,
      edit.expectedVaultId ?? expectedVaultId,
    );
    if (!prep.ok) return { status: prep.status };
    const liveAliases = normalizeEntityAliases(prep.live.aliases);
    const nextAliases = applyAliasMutation(liveAliases, edit);
    if (nextAliases.length > MAX_ENTITY_ALIASES) {
      return { status: "invalid" };
    }
    if (!enterCommitting(current)) return { status: "unavailable" };
    if (sameAliases(liveAliases, nextAliases)) {
      return (await isOnDisk(notes, before.id))
        ? { status: "saved", id: before.id, aliases: liveAliases }
        : { status: "unknown" };
    }
    // Include verified content so the ordinary update path saves immediately.
    const status = await updateDurably(notes, before.id, {
      aliases: nextAliases,
      content: prep.live.content ?? "",
    });
    if (status !== "saved") return { status };
    const persisted = notes.entities[before.id];
    return {
      status: "saved",
      id: before.id,
      aliases: normalizeEntityAliases(persisted?.aliases ?? nextAliases),
    };
  };
}

function checkMoveInvariants(
  entities: Target["entities"],
  id: string,
  live: LiveNote,
  newParentId: string | null,
): MoveEditResult | null {
  const destinationError = validateMoveDestination(id, live, newParentId);
  if (destinationError || newParentId === null) return destinationError;
  if (!Object.hasOwn(entities, newParentId)) {
    return { status: "invalid", reason: "missing_parent" };
  }
  if (wouldCreateCycle(id, newParentId, entities)) {
    return { status: "invalid", reason: "cycle" };
  }
  return null;
}

type PreparedMove =
  | { ok: true; live: LiveNote }
  | { ok: false; result: MoveEditResult };

async function prepareMove(
  notes: Target,
  editing: (id: string) => boolean,
  before: Parameters<CommitMove>[0],
  newParentId: string | null,
  current: () => boolean,
  expectedVaultId?: string,
): Promise<PreparedMove> {
  const id = before.id;
  const vaultMatches = () =>
    expectedVaultId === undefined ||
    notes.activeVaultId === undefined ||
    notes.activeVaultId === expectedVaultId;
  const vaultAvailable = () =>
    current() && vaultMatches() && notes.isInitialized && !notes.isGuest;
  if (!vaultAvailable()) {
    return { ok: false, result: { status: "unavailable" } };
  }
  if (!Object.hasOwn(notes.entities, id)) {
    return {
      ok: false,
      result: { status: "invalid", reason: "missing_entity" },
    };
  }
  if (editing(id)) return { ok: false, result: { status: "editing" } };

  const preCheck = checkMoveInvariants(
    notes.entities,
    id,
    notes.entities[id],
    newParentId,
  );
  if (preCheck) return { ok: false, result: preCheck };

  await notes.loadEntityContent(id);
  if (!vaultAvailable()) {
    return { ok: false, result: { status: "unavailable" } };
  }
  if (!Object.hasOwn(notes.entities, id)) {
    return {
      ok: false,
      result: { status: "invalid", reason: "missing_entity" },
    };
  }
  if (!notes.isContentVerified(id)) {
    return { ok: false, result: { status: "unavailable" } };
  }
  if (editing(id)) return { ok: false, result: { status: "editing" } };

  const live = notes.entities[id];
  if (!matchesBefore(live, before)) {
    return {
      ok: false,
      result: { status: "conflict", reason: "stale_revision" },
    };
  }
  const postCheck = checkMoveInvariants(notes.entities, id, live, newParentId);
  return postCheck ? { ok: false, result: postCheck } : { ok: true, live };
}

export function vaultMover(
  notes: Target,
  editing: (id: string) => boolean,
  expectedVaultId?: string,
): CommitMove {
  return async (before, edit, current) => {
    const prep = await prepareMove(
      notes,
      editing,
      before,
      edit.newParentId,
      current,
      edit.expectedVaultId ?? expectedVaultId,
    );
    if (!prep.ok) return prep.result;
    if (!enterCommitting(current)) return { status: "unavailable" };

    const oldParentId = normalizeParentId(prep.live.parent);
    if (oldParentId === edit.newParentId) {
      if (!(await isOnDisk(notes, before.id))) return { status: "unknown" };
      return {
        status: "saved",
        id: before.id,
        oldParentId,
        newParentId: edit.newParentId,
      };
    }

    // Include verified content so the ordinary update path saves immediately.
    const status = await updateDurably(notes, before.id, {
      parent: edit.newParentId ?? undefined,
      content: prep.live.content ?? "",
    });
    if (status !== "saved") return { status };
    return {
      status: "saved",
      id: before.id,
      oldParentId,
      newParentId: edit.newParentId,
    };
  };
}

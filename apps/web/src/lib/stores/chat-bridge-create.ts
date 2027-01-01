import { normalizeEntityAliases, normalizeEntityLabels } from "schema";
import {
  hasLink,
  normalTitle,
  type BridgeDependencies,
} from "chat-bridge-engine";
import { sanitizeId } from "../utils/markdown";
import { enterCommitting } from "./chat-bridge-change-lifecycle";
import { updateDurably } from "./chat-bridge-write";
import type { vault } from "./vault.svelte";
import { addConnection } from "./vault/entities";

type CreateRecord = NonNullable<BridgeDependencies["createRecord"]>;
type Target = Pick<
  typeof vault,
  | "isGuest"
  | "isInitialized"
  | "activeVaultId"
  | "loadEntityContent"
  | "isContentVerified"
  | "updateEntity"
  | "confirmSaved"
> & {
  entityStore: Pick<typeof vault.entityStore, "createEntity" | "entities">;
};
type Command = Parameters<CreateRecord>[0];
const has = (notes: Target, id: string) =>
  Object.hasOwn(notes.entityStore.entities, id) &&
  notes.entityStore.entities[id]?.id === id;

function validParent(notes: Target, id: string) {
  return sanitizeId(id) === id && has(notes, id);
}
async function createEntry(
  notes: Target,
  cmd: Extract<Command, { name: "create_entity" }>,
  allowed: () => boolean,
  beginCommit: () => boolean,
  wantedId?: string,
): ReturnType<CreateRecord> {
  const parent = cmd.parentId;
  if (parent && !validParent(notes, parent)) return { status: "invalid" };
  const title = normalTitle(cmd.title);
  if (
    (wantedId && has(notes, wantedId)) ||
    Object.values(notes.entityStore.entities).some(
      (e) => normalTitle(e.title) === title,
    )
  )
    return { status: "conflict" };
  // Enter the store synchronously after the last grant check. The UI wrapper
  // awaits a template import which could otherwise span a vault switch.
  const vaultId = notes.activeVaultId;
  if (!vaultId || !beginCommit()) return { status: "unavailable" };
  const id = await notes.entityStore.createEntity(
    cmd.type ?? "note",
    cmd.title,
    { ...initialFields(cmd), ...(wantedId ? { id: wantedId } : {}) },
  );
  const isSaved = has(notes, id) && (await notes.confirmSaved(id, vaultId));
  return isSaved && allowed() ? { status: "saved", id } : { status: "unknown" };
}

export function vaultCreator(notes: Target, editing: (id: string) => boolean) {
  return async (
    cmd: Command,
    current: () => boolean,
    /** The ID a new entry was promised, if any. */
    wantedId?: string,
  ): ReturnType<CreateRecord> => {
    const vaultId = notes.activeVaultId;
    if (cmd.expectedVaultId !== undefined && cmd.expectedVaultId !== vaultId) {
      return { status: "unavailable" };
    }
    const allowed = () =>
      !!vaultId &&
      notes.activeVaultId === vaultId &&
      (cmd.expectedVaultId === undefined ||
        notes.activeVaultId === cmd.expectedVaultId) &&
      notes.isInitialized &&
      !notes.isGuest &&
      current();
    if (!allowed()) return { status: "unavailable" };
    const beginCommit = () => allowed() && enterCommitting(current);
    if (cmd.name === "create_entity")
      return createEntry(notes, cmd, allowed, beginCommit, wantedId);
    return createLink(notes, cmd, allowed, beginCommit, editing);
  };
}
async function createLink(
  notes: Target,
  cmd: Extract<Command, { name: "create_relationship" }>,
  allowed: () => boolean,
  beginCommit: () => boolean,
  editing: (id: string) => boolean,
): ReturnType<CreateRecord> {
  const { sourceId: id, targetId } = cmd;
  const present = () => has(notes, id) && has(notes, targetId);
  if (!present() || id === targetId) return { status: "invalid" };
  if (editing(id)) return { status: "editing" };
  await notes.loadEntityContent(id);
  if (!allowed() || !present() || !notes.isContentVerified(id))
    return { status: "unavailable" };
  if (editing(id)) return { status: "editing" };
  if (hasLink(notes.entityStore.entities[id].connections, cmd))
    return { status: "conflict" };
  return persistLink(notes, cmd, allowed, beginCommit);
}
async function persistLink(
  notes: Target,
  cmd: Extract<Command, { name: "create_relationship" }>,
  allowed: () => boolean,
  beginCommit: () => boolean,
): ReturnType<CreateRecord> {
  const { sourceId: id, targetId, relation, label } = cmd;
  const source = notes.entityStore.entities[id];
  const { updatedSource } = addConnection(
    notes.entityStore.entities,
    id,
    targetId,
    relation,
    label,
    1,
    { hidden: cmd.hidden ?? false },
  );
  if (!updatedSource || !beginCommit()) return { status: "unavailable" };
  // Include verified content so the ordinary update path saves immediately.
  const status = await updateDurably(notes, id, {
    connections: updatedSource.connections,
    content: source.content ?? "",
  });
  return status === "saved" && allowed()
    ? { status: "saved", id }
    : { status: "unknown" };
}

function initialFields(
  cmd: Extract<Command, { name: "create_entity" }>,
): Parameters<Target["entityStore"]["createEntity"]>[2] {
  const parent = cmd.parentId;
  const labels = normalizeEntityLabels(cmd.labels);
  const aliases = normalizeEntityAliases(cmd.aliases);
  return {
    content: cmd.content ?? "",
    lore: cmd.gmOnlyLore ?? "",
    ...(parent ? { parent } : {}),
    ...(labels.length > 0 ? { labels } : {}),
    ...(aliases.length > 0 ? { aliases } : {}),
    ...(cmd.hidden === undefined
      ? {}
      : { visibility: cmd.hidden ? "hidden" : "visible" }),
  };
}

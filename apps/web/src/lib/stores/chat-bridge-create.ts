import type { BridgeDependencies } from "chat-bridge-engine";
import { sanitizeId } from "../utils/markdown";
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
> & {
  entityStore: Pick<typeof vault.entityStore, "createEntity" | "entities">;
};
type Command = Parameters<CreateRecord>[0];
const normal = (s: string) => s.normalize("NFC").trim().toLowerCase();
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
): ReturnType<CreateRecord> {
  const parent = cmd.parentId;
  if (parent && !validParent(notes, parent)) return { status: "invalid" };
  const title = normal(cmd.title);
  if (
    Object.values(notes.entityStore.entities).some(
      (e) => normal(e.title) === title,
    )
  )
    return { status: "conflict" };
  // Enter the store synchronously after the last grant check. The UI wrapper
  // awaits a template import which could otherwise span a vault switch.
  if (!allowed()) return { status: "unavailable" };
  const id = await notes.entityStore.createEntity(
    cmd.type ?? "note",
    cmd.title,
    initialFields(cmd),
  );
  return allowed() && has(notes, id)
    ? { status: "saved", id }
    : { status: "unknown" };
}

export function vaultCreator(
  notes: Target,
  editing: (id: string) => boolean,
): CreateRecord {
  return async (cmd, current) => {
    const vaultId = notes.activeVaultId;
    const allowed = () =>
      !!vaultId &&
      notes.activeVaultId === vaultId &&
      notes.isInitialized &&
      !notes.isGuest &&
      current();
    if (!allowed()) return { status: "unavailable" };
    if (cmd.name === "create_entity") return createEntry(notes, cmd, allowed);
    return createLink(notes, cmd, allowed, editing);
  };
}
async function createLink(
  notes: Target,
  cmd: Extract<Command, { name: "create_relationship" }>,
  allowed: () => boolean,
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
  if (hasLink(notes, cmd)) return { status: "conflict" };
  return persistLink(notes, cmd, allowed);
}
async function persistLink(
  notes: Target,
  cmd: Extract<Command, { name: "create_relationship" }>,
  allowed: () => boolean,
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
  if (!updatedSource) return { status: "unavailable" };
  // Include verified content so the ordinary update path saves immediately.
  const saved = await notes.updateEntity(id, {
    connections: updatedSource.connections,
    content: source.content ?? "",
  });
  return saved && allowed() ? { status: "saved", id } : { status: "unknown" };
}

function hasLink(
  notes: Target,
  cmd: Extract<Command, { name: "create_relationship" }>,
) {
  return notes.entityStore.entities[cmd.sourceId].connections?.some(
    (link) =>
      link.target === cmd.targetId &&
      link.type === cmd.relation &&
      normal(link.label ?? "") === normal(cmd.label ?? ""),
  );
}

function initialFields(
  cmd: Extract<Command, { name: "create_entity" }>,
): Parameters<Target["entityStore"]["createEntity"]>[2] {
  const parent = cmd.parentId;
  return {
    content: cmd.content ?? "",
    lore: cmd.gmOnlyLore ?? "",
    ...(parent ? { parent } : {}),
    ...(cmd.hidden === undefined
      ? {}
      : { visibility: cmd.hidden ? "hidden" : "visible" }),
  };
}

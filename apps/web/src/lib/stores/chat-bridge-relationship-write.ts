import {
  planRelationshipEdit,
  type CommitRelationship,
  type RelationshipRefusal,
} from "chat-bridge-engine";
import type { RelationshipCommand } from "schema";
import type { LocalEntity } from "./vault/types";
import { enterCommitting } from "./chat-bridge-change-lifecycle";
import { updateDurably } from "./chat-bridge-write";
import { vaultEventBus } from "./vault/events.svelte";
import type { vault } from "./vault.svelte";

type Target = Pick<
  typeof vault,
  | "activeVaultId"
  | "confirmSaved"
  | "entities"
  | "isContentVerified"
  | "isGuest"
  | "isInitialized"
  | "loadEntityContent"
  | "updateEntity"
>;

export interface RemovedLink {
  vaultId: string;
  sourceId: string;
  targetId: string;
  connectionType: string;
}

/** As when the user removes a link, so that the app does not suggest it again. */
const announceRemoval = (link: RemovedLink) =>
  void vaultEventBus.emit({ type: "CONNECTION_REMOVED", ...link });

const stateOf = (links: LocalEntity["connections"]) =>
  JSON.stringify(links ?? []);

/** Why the entry cannot be changed at this moment, or null when it can. */
type Check = () => RelationshipRefusal | null;

function checkFor(
  notes: Target,
  editing: (id: string) => boolean,
  { sourceId, expectedVaultId }: RelationshipCommand,
  current: () => boolean,
): Check {
  const vaultId = notes.activeVaultId;
  const isRightVault = () =>
    !!vaultId &&
    notes.activeVaultId === vaultId &&
    (expectedVaultId === undefined || expectedVaultId === vaultId);
  return () => {
    if (!isRightVault() || !notes.isInitialized || notes.isGuest || !current())
      return { status: "unavailable" };
    if (!Object.hasOwn(notes.entities, sourceId))
      return { status: "invalid", reason: "missing_entity" };
    return editing(sourceId) ? { status: "editing" } : null;
  };
}

/** Works out the change, unless the user does something in the meantime. */
async function planLive(
  notes: Target,
  command: RelationshipCommand,
  check: Check,
) {
  const { sourceId: id } = command;
  const refuse = (refusal: RelationshipRefusal) => ({
    ok: false as const,
    refusal,
  });
  const before = check();
  if (before) return refuse(before);
  await notes.loadEntityContent(id);
  const loaded = check();
  if (loaded) return refuse(loaded);
  if (!notes.isContentVerified(id)) return refuse({ status: "unavailable" });
  const { connections } = notes.entities[id];
  const seen = stateOf(connections);
  const plan = await planRelationshipEdit(command, connections);
  const after = check();
  if (after) return refuse(after);
  return stateOf(notes.entities[id].connections) === seen
    ? plan
    : refuse({ status: "conflict", reason: "stale_revision" });
}

/** Changes or removes one link of an entry in the open vault. */
export function vaultRelationshipWriter(
  notes: Target,
  editing: (id: string) => boolean,
  onRemoved: (link: RemovedLink) => void = announceRemoval,
): CommitRelationship {
  return async (command, current) => {
    const { sourceId: id, targetId } = command;
    const vaultId = notes.activeVaultId;
    const check = checkFor(notes, editing, command, current);
    const plan = await planLive(notes, command, check);
    if (!plan.ok) return plan.refusal;
    const refusal = check();
    if (refusal) return refusal;
    if (!vaultId || !enterCommitting(current)) return { status: "unavailable" };
    if (!plan.changed)
      return (await notes.confirmSaved(id, vaultId))
        ? plan.saved
        : { status: "unknown" };
    // Include verified content so the ordinary update path saves immediately.
    const status = await updateDurably(notes, id, {
      connections: plan.links,
      content: notes.entities[id].content ?? "",
    });
    if (status !== "saved") return { status };
    if (command.name === "delete_relationship")
      onRemoved({
        vaultId,
        sourceId: id,
        targetId,
        connectionType: plan.link.type,
      });
    return plan.saved;
  };
}

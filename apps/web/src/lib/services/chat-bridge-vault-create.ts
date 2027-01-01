import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  sanitizeId,
  type Creation,
  type RequestEnvelope,
} from "schema";
import { hasLink, normalTitle, type CreateRecord } from "chat-bridge-engine";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { type EntityDb } from "#lib/utils/entity-db.js";
import { systemClock } from "#lib/utils/runtime-deps.js";
import { type InactiveVaultAccessDeps } from "./chat-bridge-vault-types";
import { resolveDb } from "./chat-bridge-vault-storage";
import { locateAndReadOpfsEntity } from "./chat-bridge-vault-read";
import { listInactiveVaultEntities } from "./chat-bridge-vault-list";
import { persistInactiveEntityWrite } from "./chat-bridge-vault-persistence";
import { runLockedVaultMutation } from "./chat-bridge-vault-mutations";

function allocateUniqueEntityId(
  title: string,
  existing: ReadonlyMap<string, LocalEntity>,
): string {
  const base = sanitizeId(title) || "untitled";
  let id = base;
  let counter = 1;
  while (existing.has(id)) {
    id = `${base}-${counter}`;
    counter++;
  }
  return id;
}

function hasDuplicateTitle(
  existing: ReadonlyMap<string, LocalEntity>,
  title: string,
): boolean {
  const targetTitle = normalTitle(title);
  for (const entry of existing.values()) {
    if (normalTitle(entry.title) === targetTitle) return true;
  }
  return false;
}

async function executeCreateEntity(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  command: Extract<Creation, { name: "create_entity" }>,
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): Promise<Awaited<ReturnType<CreateRecord>>> {
  const listed = await listInactiveVaultEntities(vaultId, deps, envelope);
  if (!listed.ok) return { status: "unavailable" };
  const existing = listed.value;

  if (
    command.parentId &&
    (sanitizeId(command.parentId) !== command.parentId ||
      !existing.has(command.parentId))
  ) {
    return { status: "invalid" };
  }
  if (hasDuplicateTitle(existing, command.title)) {
    return { status: "conflict" };
  }

  const id = allocateUniqueEntityId(command.title, existing);
  const now = (deps.now ?? systemClock.now)();
  const entity: LocalEntity = {
    id,
    title: command.title,
    type: command.type ?? "note",
    labels: normalizeEntityLabels(command.labels),
    aliases: normalizeEntityAliases(command.aliases),
    connections: [],
    content: command.content ?? "",
    lore: command.gmOnlyLore ?? "",
    metadata: {},
    status: "active",
    createdAt: now,
    updatedAt: now,
    modifiedAt: now,
    contentLoaded: true,
    _path: [`${id}.md`],
    ...(command.parentId ? { parent: command.parentId } : {}),
    ...(command.hidden === undefined
      ? {}
      : { visibility: command.hidden ? "hidden" : "visible" }),
  };

  await persistInactiveEntityWrite(vaultDir, vaultId, entity, deps);
  return { status: "saved", id };
}

async function executeCreateLink(
  vaultDir: FileSystemDirectoryHandle,
  vaultId: string,
  command: Exclude<Creation, { name: "create_entity" }>,
  db: EntityDb,
  deps: InactiveVaultAccessDeps,
): Promise<Awaited<ReturnType<CreateRecord>>> {
  const { sourceId, targetId, relation, label, hidden } = command;
  if (sourceId === targetId) return { status: "invalid" };
  if (deps.isEntityEditing?.(vaultId, sourceId)) {
    return { status: "editing" };
  }

  const [source, target] = await Promise.all([
    locateAndReadOpfsEntity(vaultDir, vaultId, sourceId, db),
    locateAndReadOpfsEntity(vaultDir, vaultId, targetId, db),
  ]);
  if (!source || !target) return { status: "invalid" };
  if (hasLink(source.connections, command)) return { status: "conflict" };

  const next: LocalEntity = {
    ...source,
    connections: [
      ...(source.connections ?? []),
      {
        target: targetId,
        type: relation,
        strength: 1,
        ...(label ? { label } : {}),
        ...(hidden !== undefined ? { hidden } : {}),
      },
    ],
  };
  await persistInactiveEntityWrite(vaultDir, vaultId, next, deps);
  return { status: "saved", id: source.id };
}

export function createInactiveVaultCreateRecord(
  envelope: RequestEnvelope,
  deps: InactiveVaultAccessDeps,
): CreateRecord {
  const vaultId = envelope.vaultId;
  return async (command: Creation, current: () => boolean) => {
    if (!current()) return { status: "unavailable" };
    if (
      command.expectedVaultId !== undefined &&
      command.expectedVaultId !== vaultId
    ) {
      return { status: "unavailable" };
    }

    return await runLockedVaultMutation(
      vaultId,
      deps,
      envelope,
      () => ({ status: "unavailable" as const }),
      async (vaultDir) => {
        if (!current()) return { status: "unavailable" };
        if (command.name === "create_entity") {
          return await executeCreateEntity(
            vaultDir,
            vaultId,
            command,
            envelope,
            deps,
          );
        }
        return await executeCreateLink(
          vaultDir,
          vaultId,
          command,
          resolveDb(deps),
          deps,
        );
      },
    );
  };
}

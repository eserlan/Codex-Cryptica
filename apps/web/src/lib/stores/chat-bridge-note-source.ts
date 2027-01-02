import { vault } from "#lib/stores/vault.svelte.js";
import {
  noteSummaryBodyFields,
  noteSummaryReferences,
} from "#lib/utils/chat-bridge-note-summary.js";
import { searchService as defaultSearch } from "@codex/search-orchestrator";
import {
  aggregateLabels,
  connectionsOf,
  optionalEntryFields,
  toEntityImageDiscoverySource,
  toSharedNote,
  type ListNotesOptions,
  type NoteSource,
  type ReadNoteOptions,
  type VaultNoteSummary,
} from "chat-bridge-engine";
import {
  isPlayerSafeEntity,
  normalizeEntityAliases,
  normalizeEntityLabels,
  VaultGraphAnalysisLimitError,
  type Entity,
} from "schema";
import { listSharedMaps } from "./chat-bridge-maps";

type VaultView = Pick<
  typeof vault,
  | "activeVaultId"
  | "allEntities"
  | "defaultVisibility"
  | "entities"
  | "isGuest"
  | "readFullEntity"
> &
  Partial<Pick<typeof vault, "areMapsLoaded" | "maps">>;

const isSecret = (notes: VaultView, entity: Entity): boolean =>
  !isPlayerSafeEntity(entity, notes.defaultVisibility);

function toForegroundNoteSummary(
  entry: VaultView["allEntities"][number],
  hidden: boolean,
  includeBodies = true,
): VaultNoteSummary {
  const raw = entry as VaultView["allEntities"][number] & {
    tags?: string[];
    summary?: string;
    contentPreview?: string;
    contentLoaded?: boolean;
  };
  const textLoaded = raw.contentLoaded === true;
  return {
    id: entry.id,
    title: entry.title,
    type: entry.type,
    labels: normalizeEntityLabels(entry.labels),
    aliases: normalizeEntityAliases(entry.aliases),
    hidden,
    ...optionalEntryFields(raw),
    ...noteSummaryBodyFields(
      {
        summary: raw.summary,
        content: entry.content,
        lore: entry.lore,
        textLoaded,
      },
      includeBodies,
    ),
    textLoaded,
    ...noteSummaryReferences(entry),
  };
}

const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

function assertNoteByteLimit(
  entity: { content?: string; lore?: string },
  maxBytes: number,
): void {
  const byteSize =
    measureUtf8Bytes(entity.content) + measureUtf8Bytes(entity.lore);
  if (byteSize > maxBytes) {
    throw new VaultGraphAnalysisLimitError("entities", byteSize, maxBytes);
  }
}

async function readEntityWithLimit(
  notes: VaultView,
  id: string,
  maxBytes: number | undefined,
): Promise<Awaited<ReturnType<VaultView["readFullEntity"]>>> {
  if (maxBytes === undefined) return await notes.readFullEntity(id);
  const cached = notes.entities?.[id];
  if (cached && (cached as { contentLoaded?: boolean }).contentLoaded) {
    assertNoteByteLimit(cached, maxBytes);
  }
  const entity = await notes.readFullEntity(id, { maxBytes });
  if (entity) assertNoteByteLimit(entity, maxBytes);
  return entity;
}

/** Reads whole entries, GM lore included, without changing the vault. */
export function createVaultNoteSource(
  notes: VaultView,
  isAiDisabled: () => boolean,
  search: Pick<typeof defaultSearch, "search"> = defaultSearch,
): NoteSource {
  return {
    activeVaultId: () => (notes.isGuest ? null : notes.activeVaultId),
    async findNotes(query, limit) {
      if (isAiDisabled()) return [];
      const found = await search.search(query, { limit, includeDrafts: true });
      return found.map((result) => result.id);
    },
    async readNote(id, options?: ReadNoteOptions) {
      if (isAiDisabled()) return null;
      const entity = await readEntityWithLimit(notes, id, options?.maxBytes);
      return entity
        ? toSharedNote(entity, entity, isSecret(notes, entity))
        : null;
    },
    connectionsOf: (id) =>
      isAiDisabled()
        ? []
        : connectionsOf(
            id,
            (other) => notes.entities[other],
            notes.allEntities,
            (entry) => isSecret(notes, entry),
          ),
    listLabels: async () => {
      if (notes.isGuest || isAiDisabled()) return [];
      return aggregateLabels(
        (function* () {
          for (const entry of notes.allEntities) {
            yield { labels: entry.labels, hidden: isSecret(notes, entry) };
          }
        })(),
      );
    },
    listNotes: async (options?: ListNotesOptions) => {
      if (notes.isGuest || isAiDisabled()) return [];
      const maxExamined = options?.maxExamined;
      const includeBodies = options?.includeBodies !== false;
      const summaries: VaultNoteSummary[] = [];
      let examined = 0;
      for (let i = 0; i < notes.allEntities.length; i++) {
        examined++;
        if (maxExamined !== undefined && examined > maxExamined) {
          throw new VaultGraphAnalysisLimitError(
            "entities",
            examined,
            maxExamined,
          );
        }
        const entry = notes.allEntities[i];
        summaries.push(
          toForegroundNoteSummary(entry, isSecret(notes, entry), includeBodies),
        );
      }
      return summaries;
    },
    async readEntityImages(id) {
      if (notes.isGuest || isAiDisabled()) return null;
      const entity = await notes.readFullEntity(id);
      return entity
        ? toEntityImageDiscoverySource(entity, isSecret(notes, entity))
        : null;
    },
    listMaps: async () => (isAiDisabled() ? null : listSharedMaps(notes)),
  };
}

import type { Entity } from "schema";
import {
  buildTermFrequencies,
  tokenizeGuestText,
} from "./context-retrieval-search";
import type { VaultToolDependencies } from "./vault-tool-contract";
import {
  MAX_ENTITY_ALIASES,
  MAX_TOOL_ALIAS_CHARS,
  MAX_TOOL_TITLE_CHARS,
  MAX_TOOL_TYPE_CHARS,
  truncateBounded,
} from "./vault-tool-output";
import {
  isAllowedEntity,
  projectPlayerSafeContent,
} from "./vault-tool-projection";
import {
  createSourceStamp,
  type SourceEntityStamp,
} from "./vault-tool-search-stamps";

export interface IndexedPlayerDoc {
  slot: number;
  id: string;
  entity: Entity;
  stamp: SourceEntityStamp;
  allowed: boolean;
  titleTokens: string[];
  titleTf: Map<string, number>;
  aliasTokens: string[];
  aliasTf: Map<string, number>;
  contentTokens: string[];
  contentTf: Map<string, number>;
  uniqueTokens: Set<string>;
}

export interface IncrementalPlayerSearchState {
  vaultId: string;
  defaultVisibility: "visible" | "hidden";
  maxIndexChars: number;
  excludeKey: string;
  authorizedKey: string;
  temporalKey: string;
  rawCount: number;
  indexedCursor: number;
  refreshCursor: number;
  lastRevision: number | string | undefined;
  dirtySlots: Set<number>;
  idToSlot: Map<string, number>;
  includedCount: number;
  totalContentTokens: number;
  docs: Array<IndexedPlayerDoc | undefined>;
  postings: Map<string, Set<number>>;
  titleAliasVocab: Set<string>;
  df: Map<string, number>;
}

export function removeDocFromIndex(
  state: IncrementalPlayerSearchState,
  doc: IndexedPlayerDoc,
): void {
  if (state.idToSlot.get(doc.id) === doc.slot) {
    state.idToSlot.delete(doc.id);
  }
  if (doc.allowed) {
    state.includedCount = Math.max(0, state.includedCount - 1);
    state.totalContentTokens = Math.max(
      0,
      state.totalContentTokens - doc.contentTokens.length,
    );
  }
  for (const token of doc.uniqueTokens) {
    const posting = state.postings.get(token);
    if (posting) {
      posting.delete(doc.slot);
      if (posting.size === 0) state.postings.delete(token);
    }
    const nextDf = (state.df.get(token) ?? 0) - 1;
    if (nextDf <= 0) {
      state.df.delete(token);
      state.titleAliasVocab.delete(token);
    } else {
      state.df.set(token, nextDf);
    }
  }
}

export function indexSingleDoc(
  state: IncrementalPlayerSearchState,
  slot: number,
  entity: Entity,
  deps: VaultToolDependencies,
): { tokenizedChars: number } {
  const stamp = createSourceStamp(entity);
  state.idToSlot.set(stamp.id, slot);
  if (!isAllowedEntity(entity, deps)) {
    state.docs[slot] = {
      slot,
      id: stamp.id,
      entity: stamp.entity,
      stamp,
      allowed: false,
      titleTokens: [],
      titleTf: new Map(),
      aliasTokens: [],
      aliasTf: new Map(),
      contentTokens: [],
      contentTf: new Map(),
      uniqueTokens: new Set(),
    };
    return { tokenizedChars: 0 };
  }

  const title = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const type = truncateBounded(entity.type, MAX_TOOL_TYPE_CHARS);
  const aliases = (entity.aliases ?? [])
    .slice(0, MAX_ENTITY_ALIASES)
    .map((a) => truncateBounded(a, MAX_TOOL_ALIAS_CHARS));
  const boundedContent = projectPlayerSafeContent(
    entity,
    deps,
    state.maxIndexChars,
    { ellipsis: false, preSanitizeLimit: state.maxIndexChars },
  );

  const titleTokens = tokenizeGuestText(`${title} ${type}`);
  const aliasTokens = tokenizeGuestText(aliases.join(" "));
  const contentTokens = tokenizeGuestText(boundedContent);
  const uniqueTokens = new Set([
    ...titleTokens,
    ...aliasTokens,
    ...contentTokens,
  ]);

  const doc: IndexedPlayerDoc = {
    slot,
    id: entity.id,
    entity,
    stamp,
    allowed: true,
    titleTokens,
    titleTf: buildTermFrequencies(titleTokens),
    aliasTokens,
    aliasTf: buildTermFrequencies(aliasTokens),
    contentTokens,
    contentTf: buildTermFrequencies(contentTokens),
    uniqueTokens,
  };
  state.docs[slot] = doc;
  state.includedCount += 1;
  state.totalContentTokens += contentTokens.length;

  for (const token of titleTokens) state.titleAliasVocab.add(token);
  for (const token of aliasTokens) state.titleAliasVocab.add(token);
  for (const token of uniqueTokens) {
    let posting = state.postings.get(token);
    if (!posting) {
      posting = new Set();
      state.postings.set(token, posting);
    }
    posting.add(slot);
    state.df.set(token, (state.df.get(token) ?? 0) + 1);
  }

  return {
    tokenizedChars:
      title.length +
      type.length +
      aliases.join(" ").length +
      boundedContent.length,
  };
}

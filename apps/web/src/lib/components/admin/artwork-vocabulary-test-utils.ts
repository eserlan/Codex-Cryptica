import {
  BUNDLED_ARTWORK_VOCABULARY,
  artworkWordUsage,
} from "@codex/adventure-artwork-engine/vocabulary";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { vi } from "vitest";
import {
  ArtworkVocabularyService,
  type VocabularyDraft,
  type VocabularyWordRow,
} from "#lib/services/admin/artwork-vocabulary.js";

const fingerprint = (char: string) => char.repeat(64);

/** A draft over the bundled vocabulary. Override any part to set up a case. */
export function makeDraft(
  overrides: Partial<VocabularyDraft> = {},
): VocabularyDraft {
  const usage = artworkWordUsage(seedArtwork as never, []);
  const document = {
    ...BUNDLED_ARTWORK_VOCABULARY,
    schemaVersion: 2 as const,
    retired: [],
    assetTags: [],
  };
  return {
    draftRevision: 3,
    words: [],
    tags: [],
    assets: [],
    entries: document.entries.map((entry) => ({
      ...entry,
      facets: [...entry.facets],
      synonyms: [...entry.synonyms],
      origin: "bundled" as const,
      usage: usage.get(entry.word) ?? 0,
    })),
    retired: [],
    document,
    fingerprint: document.fingerprint,
    issues: [],
    valid: true,
    environments: [
      {
        environment: "staging",
        fingerprint: null,
        release: null,
        bundled: true,
        recent: [],
        healthy: true,
      },
      {
        environment: "prod",
        fingerprint: null,
        release: null,
        bundled: true,
        recent: [],
        healthy: true,
      },
    ],
    releases: [],
    events: [],
    changes: [],
    ...overrides,
  };
}

export const wordRow = (
  patch: Partial<VocabularyWordRow> & { word: string },
): VocabularyWordRow => ({
  facets: ["feature"],
  synonyms: [],
  status: "active",
  renamedTo: null,
  keepOldAsSynonym: true,
  origin: "admin",
  seq: 1,
  revision: 2,
  updatedAt: "2026-12-10T10:00:00.000Z",
  updatedBy: "Mira",
  ...patch,
});

export const fp = fingerprint;

export function makeService() {
  const service = new ArtworkVocabularyService(vi.fn(), "https://w.test");
  return service;
}

/** The draft with one added admin word, in both the document and the list. */
export function withWord(
  draft: VocabularyDraft,
  word: string,
  facet: VocabularyDraft["entries"][number]["facets"][number],
  synonyms: string[] = [],
): VocabularyDraft {
  return {
    ...draft,
    entries: [
      ...draft.entries,
      { word, facets: [facet], synonyms, origin: "admin", usage: 0 },
    ],
    document: {
      ...draft.document,
      entries: [...draft.document.entries, { word, facets: [facet], synonyms }],
    },
  };
}

import type { ArtworkAsset } from "@codex/adventure-artwork-engine";
import { FROZEN_SEED_FINGERPRINT } from "@codex/adventure-artwork-engine/seed";
import {
  compileArtworkVocabulary,
  getBundledArtworkVocabulary,
  parseArtworkVocabulary,
  type ArtworkVocabulary,
  type ArtworkWordRow,
  type ArtworkVocabularyDocumentV2,
  type ArtworkVocabularyFacet,
} from "@codex/adventure-artwork-engine/vocabulary";
import { AdminConsoleError, AdminConsoleService } from "./admin-console";
import type { Audited, CallOptions } from "./admin-console";
import type { TagField } from "./artwork-vocabulary-labels";

/**
 * Client for `/api/admin/artwork/vocabulary/*` (#5884). Every write names the
 * reviewer, a typed name kept for the history. Row edits send the revision the
 * reviewer saw, and publish and rollback send the live fingerprint they saw, so
 * a clash answers 409 instead of overwriting someone else's change.
 */

export type VocabularyEnvironment = "staging" | "prod";

/** A stored word row: the engine's row plus who changed it and when. */
export interface VocabularyWordRow extends ArtworkWordRow {
  renamedTo: string | null;
  keepOldAsSynonym: boolean;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface VocabularyEntryView {
  word: string;
  facets: readonly ArtworkVocabularyFacet[];
  synonyms: readonly string[];
  origin: "bundled" | "admin";
  /** How many catalogue assets carry the word in the draft. */
  usage: number;
}

export type TagValues = Partial<Record<TagField, string[]>>;

export interface VocabularyTagRow {
  assetId: string;
  version: number;
  tags: TagValues;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export type VocabularyAssetSource = "seed" | "studio";

/** A catalogue asset stored in D1 for the draft and next release. */
export interface VocabularyAssetRow {
  assetId: string;
  version: number;
  asset: ArtworkAsset;
  source?: VocabularyAssetSource;
  revision: number;
  updatedAt: string;
  updatedBy: string;
}

export interface VocabularyIssueView {
  code: string;
  message: string;
  target: string;
  severity?: "error" | "warning";
}

export interface EnvironmentState {
  environment: VocabularyEnvironment;
  fingerprint: string | null;
  release: number | null;
  bundled: boolean;
  recent: { fingerprint: string; acceptUntil: string }[];
  healthy: boolean;
}

export interface ReleaseView {
  release: number;
  fingerprint: string;
  wordCount: number;
  overrideCount: number;
  createdAt: string;
  createdBy: string;
}

export interface EventView {
  id: number;
  environment: VocabularyEnvironment;
  action: "publish" | "rollback";
  release: number | null;
  at: string;
  by: string;
}

export interface ChangeView {
  id: number;
  targetKind: "word" | "asset";
  targetId: string;
  action: string;
  at: string;
  by: string;
}

export interface VocabularyDraft {
  draftRevision: number;
  words: VocabularyWordRow[];
  tags: VocabularyTagRow[];
  /** Absent from Workers older than the runtime catalogue. */
  assets?: VocabularyAssetRow[];
  /** True once `seedArtwork` has been imported into D1 (`#5924`). */
  seedImported?: boolean;
  entries: VocabularyEntryView[];
  retired: string[];
  document: ArtworkVocabularyDocumentV2;
  fingerprint: string;
  issues: VocabularyIssueView[];
  valid: boolean;
  environments: EnvironmentState[];
  releases: ReleaseView[];
  events: EventView[];
  /** Every release each environment has served (events are capped). */
  liveReleases?: Record<VocabularyEnvironment, number[]>;
  changes: ChangeView[];
}

export interface PublishResult extends Audited {
  environment: VocabularyEnvironment;
  release: number | null;
  fingerprint: string | null;
  replacedFingerprint?: string | null;
  unchanged?: true;
  historyFailed?: true;
}

export const CONFLICT_MESSAGE =
  "Someone else changed this. Reload the draft and try again.";

const BASE = "/api/admin/artwork/vocabulary";
const enc = encodeURIComponent;

export interface WordInput {
  reviewer: string;
  expectedRevision?: number;
}

export class ArtworkVocabularyService extends AdminConsoleService {
  /** A 409 gets one readable sentence whatever the route said. */
  protected override async call<T>(
    path: string,
    credential: string,
    options?: CallOptions,
  ): Promise<T> {
    try {
      return await super.call<T>(path, credential, options);
    } catch (cause) {
      if (cause instanceof AdminConsoleError && cause.status === 409)
        throw new AdminConsoleError(CONFLICT_MESSAGE, 409, cause.details);
      throw cause;
    }
  }

  draft(token: string) {
    return this.call<VocabularyDraft>(BASE, token);
  }

  snapshot(token: string, fingerprint: string) {
    return this.call<unknown>(`${BASE}/snapshots/${enc(fingerprint)}`, token);
  }

  /** Add a word, or replace its synonyms. `fromCandidate` also marks the candidate added. */
  saveWord(
    token: string,
    word: string,
    input: WordInput & {
      facets?: ArtworkVocabularyFacet[];
      synonyms: string[];
      fromCandidate?: true | string;
    },
  ) {
    return this.call<{ word: string; draftRevision: number } & Audited>(
      `${BASE}/words/${enc(word)}`,
      token,
      { method: "PUT", body: input },
    );
  }

  renameWord(
    token: string,
    word: string,
    input: WordInput & { to: string; keepAsSynonym: boolean },
  ) {
    return this.wordAction(token, word, "rename", input);
  }

  retireWord(
    token: string,
    word: string,
    input: WordInput & { confirmRemoveFrom?: number },
  ) {
    return this.wordAction(token, word, "retire", input);
  }

  reinstateWord(token: string, word: string, input: WordInput) {
    return this.wordAction(token, word, "reinstate", input);
  }

  private wordAction(token: string, word: string, verb: string, body: object) {
    return this.call<{ word: string; draftRevision: number } & Audited>(
      `${BASE}/words/${enc(word)}/${verb}`,
      token,
      { method: "POST", body },
    );
  }

  saveTags(
    token: string,
    assetId: string,
    input: WordInput & { version: number } & TagValues,
  ) {
    return this.call<{ assetId: string; draftRevision: number } & Audited>(
      `${BASE}/tags/${enc(assetId)}`,
      token,
      { method: "PUT", body: input },
    );
  }

  resetTags(token: string, assetId: string, version: number, input: WordInput) {
    return this.call<{ assetId: string; draftRevision: number } & Audited>(
      `${BASE}/tags/${enc(assetId)}?version=${version}`,
      token,
      { method: "DELETE", body: input },
    );
  }

  /** Adds a published studio artwork to the draft. Repeating the same entry is harmless. */
  addAsset(token: string, asset: ArtworkAsset, input: WordInput) {
    return this.call<
      {
        assetId: string;
        draftRevision: number;
        revision?: number;
        unchanged?: true;
      } & Audited
    >(`${BASE}/assets/${enc(asset.id)}`, token, {
      method: "PUT",
      body: { ...input, asset },
    });
  }

  /** Updates an existing catalogue asset in place (optimistically revision-locked). */
  updateAsset(token: string, asset: ArtworkAsset, input: Required<WordInput>) {
    return this.call<
      {
        assetId: string;
        draftRevision: number;
        revision?: number;
        unchanged?: true;
      } & Audited
    >(`${BASE}/assets/${enc(asset.id)}`, token, {
      method: "PUT",
      body: { ...input, asset },
    });
  }

  /** Marks a catalogue asset withdrawn in the draft. */
  withdrawAsset(token: string, assetId: string, input: Required<WordInput>) {
    return this.call<
      { assetId: string; draftRevision: number; revision?: number } & Audited
    >(`${BASE}/assets/${enc(assetId)}/withdraw`, token, {
      method: "POST",
      body: input,
    });
  }

  /** Clears withdrawal on a catalogue asset in the draft. */
  reinstateAsset(token: string, assetId: string, input: Required<WordInput>) {
    return this.call<
      { assetId: string; draftRevision: number; revision?: number } & Audited
    >(`${BASE}/assets/${enc(assetId)}/reinstate`, token, {
      method: "POST",
      body: input,
    });
  }

  /** Takes an artwork out of the draft; releases already published keep it. */
  removeAsset(token: string, assetId: string, input: Required<WordInput>) {
    return this.call<{ assetId: string; draftRevision: number } & Audited>(
      `${BASE}/assets/${enc(assetId)}`,
      token,
      { method: "DELETE", body: input },
    );
  }

  publish(
    token: string,
    input: {
      environment: VocabularyEnvironment;
      /** `"draft"` or a release number. */
      source: "draft" | number;
      expectedPointer: string | null;
      expectedDraftRevision?: number;
      reviewer: string;
    },
  ) {
    return this.call<PublishResult>(`${BASE}/publish`, token, {
      method: "POST",
      body: input,
    });
  }

  rollback(
    token: string,
    input: {
      environment: VocabularyEnvironment;
      release: number | "bundled";
      expectedPointer: string | null;
      reviewer: string;
    },
  ) {
    return this.call<PublishResult>(`${BASE}/rollback`, token, {
      method: "POST",
      body: input,
    });
  }

  /**
   * A vocabulary to match under: bundled for `null`, otherwise the stored
   * snapshot. Throws a readable error when the snapshot cannot be read.
   */
  async vocabularyFor(
    token: string,
    fingerprint: string | null,
  ): Promise<ArtworkVocabulary> {
    if (fingerprint === null) return getBundledArtworkVocabulary();
    const parsed = await parseArtworkVocabulary(
      await this.snapshot(token, fingerprint),
    );
    if (!parsed.ok || parsed.document.fingerprint !== fingerprint)
      throw new AdminConsoleError("A stored release could not be read.");
    return compileArtworkVocabulary(parsed.document);
  }

  /** Historical snapshots by fingerprint; one that cannot be read is skipped. */
  async vocabulariesFor(
    token: string,
    fingerprints: readonly string[],
  ): Promise<Map<string, ArtworkVocabulary>> {
    const found = new Map<string, ArtworkVocabulary>();
    await Promise.all(
      [...new Set(fingerprints)].slice(0, 32).map(async (fingerprint) => {
        try {
          found.set(fingerprint, await this.vocabularyFor(token, fingerprint));
        } catch {
          // Rows under a release we cannot read stay unjudged.
        }
      }),
    );
    return found;
  }
}

/** Fingerprints that demand rows name, newest unique first. */
export function rowVocabularyVersions(rows: readonly unknown[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    const record = row as {
      vocabularyVersion?: unknown;
      catalogueVersion?: unknown;
    };
    if (typeof record?.vocabularyVersion === "string")
      seen.add(record.vocabularyVersion);
    if (
      typeof record?.catalogueVersion === "string" &&
      record.catalogueVersion !== FROZEN_SEED_FINGERPRINT
    ) {
      seen.add(record.catalogueVersion);
    }
  }
  return [...seen];
}

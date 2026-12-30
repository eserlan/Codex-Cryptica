import { type IdGenerator, systemIdGenerator } from "@codex/runtime";
import type { CCImportPackage, ImportWarning, EntityDraft } from "./package";
import { validatePackage } from "./validate";
import {
  mapDraftToType,
  mapDraftToFields,
  DEFAULT_MAPPING_RULES,
  DEFAULT_MAX_ASSET_BYTES,
  DEFAULT_ACCEPTED_VERSIONS,
  type MappingRuleSet,
} from "./mapping";
import { buildEntitySourceRef } from "./source-ref";
import { refsOf } from "./session";
import type {
  CCImportSession,
  PreviewItem,
  PreviewRelationship,
  PreviewAsset,
} from "./session";
import {
  createEmptyReport,
  type ImportReport,
  type CommitFailure,
} from "./report";
import type { VaultWriter, NewEntityInput, AssociatedDraft } from "./ports";
import { buildCifUpdatePatch } from "./cif-update-policy";
import {
  findPrivacyChanges,
  revealsLink,
  syncLinkVisibility,
} from "./privacy-changes";

export type SourceRefBuilder = (system: string, draft: EntityDraft) => string;

/**
 * `"replace-all"` (default) reproduces today's behavior byte-for-byte.
 * `"cif"` applies FR-015/FR-016 field-class rules: scalars/dates replace,
 * labels/aliases union with the existing entity, category never changes
 * (a mismatch is reported as a warning instead), and parent is left to the
 * later resolution pass exactly as it is for creates.
 * An update never reveals an entry or replaces GM Notes unless the session
 * holds a confirmation for that change (#6679).
 */
export type UpdatePolicy = "replace-all" | "cif";

export interface ImportEngineOptions {
  mappingRules?: MappingRuleSet;
  maxAssetBytes?: number;
  acceptedVersions?: string[];
  /** Overrides identity derivation (default: buildEntitySourceRef). CIF uses a kind-independent, injective builder. */
  sourceRefBuilder?: SourceRefBuilder;
  updatePolicy?: UpdatePolicy;
  idGenerator?: IdGenerator;
}

/**
 * The parent is left out: it is resolved to a real entity id once every
 * entity this package could create has been committed, and an unresolved
 * package reference must never be written.
 */
function toNewEntityInput(item: PreviewItem): NewEntityInput {
  const {
    parent: _parent,
    tags: _tags,
    ...input
  } = mapDraftToFields(item.draft, item.resolvedType, item.sourceRef);
  return input;
}

export interface ImportEngineDeps {
  writer: VaultWriter;
}

export class ImportEngine {
  private writer: VaultWriter;
  private options: Required<Omit<ImportEngineOptions, "idGenerator">>;
  private idGenerator: IdGenerator;

  constructor(deps: ImportEngineDeps, options: ImportEngineOptions = {}) {
    this.writer = deps.writer;
    this.idGenerator = options.idGenerator ?? systemIdGenerator;
    this.options = {
      mappingRules: options.mappingRules ?? DEFAULT_MAPPING_RULES,
      maxAssetBytes: options.maxAssetBytes ?? DEFAULT_MAX_ASSET_BYTES,
      acceptedVersions: options.acceptedVersions ?? DEFAULT_ACCEPTED_VERSIONS,
      sourceRefBuilder: options.sourceRefBuilder ?? buildEntitySourceRef,
      updatePolicy: options.updatePolicy ?? "replace-all",
    };
  }

  parsePackage(input: unknown) {
    return validatePackage(input, {
      acceptedVersions: this.options.acceptedVersions,
    });
  }

  async prepare(pkg: CCImportPackage): Promise<CCImportSession> {
    // Single validation call; threads acceptedVersions so per-engine version overrides work.
    const validation = this.parsePackage(pkg);
    if (!validation.ok) {
      throw new Error(
        `Invalid package: ${validation.errors.map((e) => e.message).join("; ")}`,
      );
    }

    const warnings: ImportWarning[] = [
      ...(validation.warnings ?? []),
      ...pkg.warnings,
    ];

    const associatedDrafts = pkg.entityDrafts.map((draft) => ({
      sourceRef: this.options.sourceRefBuilder(pkg.sourceSystem, draft),
      title: draft.title,
    }));

    this.writer.associateDrafts?.(associatedDrafts);

    // Build PreviewItems
    const items: PreviewItem[] = [];
    const existingMatches = await Promise.all(
      pkg.entityDrafts.map((draft) => {
        const sourceRef = this.options.sourceRefBuilder(
          pkg.sourceSystem,
          draft,
        );
        return this.writer.findBySourceRef(sourceRef);
      }),
    );

    const existingFields = await Promise.all(
      existingMatches.map((match) =>
        match && this.writer.getEntityFields
          ? this.writer.getEntityFields(match.id)
          : Promise.resolve(null),
      ),
    );

    for (let i = 0; i < pkg.entityDrafts.length; i++) {
      const draft = pkg.entityDrafts[i];
      const existing = existingMatches[i];
      const { resolvedType, typeFallback } = mapDraftToType(
        draft,
        this.options.mappingRules,
      );
      const sourceRef = this.options.sourceRefBuilder(pkg.sourceSystem, draft);
      items.push({
        draft,
        resolvedType,
        typeFallback,
        sourceRef,
        match: existing ? { entityId: existing.id } : null,
        decision: "include",
        matchDecision: existing ? "skip" : undefined,
        existing: existingFields[i] ?? undefined,
        ...(existing && this._guardsPrivacy
          ? {
              privacyChanges: findPrivacyChanges(
                draft,
                existingFields[i] ?? undefined,
              ),
            }
          : {}),
      });
    }

    // Build PreviewRelationships (pre-resolution pass; full resolution at commit)
    const itemsByRef = new Map(
      items.flatMap((item) => refsOf(item).map((ref) => [ref, item] as const)),
    );
    // A link may also name an entry that is only in the vault.
    const storedId = async (ref: string) =>
      itemsByRef.has(ref)
        ? itemsByRef.get(ref)?.match?.entityId
        : (await this.writer.findBySourceRef(ref))?.id;
    const relationships: PreviewRelationship[] = await Promise.all(
      pkg.relationshipDrafts.map(async (rd) => ({
        draft: rd,
        status: "unresolved" as const,
        ...(rd.visibility === "visible" &&
        (await revealsLink(
          this.writer,
          rd,
          await storedId(rd.fromRef),
          await storedId(rd.toRef),
        ))
          ? { reveals: true }
          : {}),
      })),
    );

    // Asset eligibility pre-check
    const assets: PreviewAsset[] = pkg.assetDrafts.map((ad) => {
      if (!ad.bytes) {
        return { draft: ad, eligible: false, skipReason: "No bytes provided" };
      }
      const size =
        ad.bytes instanceof Blob ? ad.bytes.size : ad.bytes.byteLength;
      if (size > this.options.maxAssetBytes) {
        return {
          draft: ad,
          eligible: false,
          skipReason: `Asset exceeds size limit (${size} bytes)`,
        };
      }
      return { draft: ad, eligible: true };
    });

    return {
      id: this.idGenerator.uuid(),
      sourceSystem: pkg.sourceSystem,
      sourceLabel: pkg.sourceLabel,
      items,
      relationships,
      assets,
      warnings,
    };
  }

  async commit(
    session: CCImportSession,
    onProgress?: (
      stage: "entity" | "connection" | "asset",
      current: number,
      total: number,
    ) => void,
    signal?: AbortSignal,
  ): Promise<ImportReport> {
    const report = createEmptyReport(session.sourceSystem, session.sourceLabel);
    report.warnings = [...session.warnings];

    this.writer.associateDrafts?.(this._associatedDraftsFromSession(session));

    // Carry through type fallback warnings
    for (const item of session.items) {
      if (item.typeFallback) {
        report.typeFallbacks.push({
          sourceRef: item.sourceRef,
          sourceType: item.draft.sourceType,
        });
      }
    }

    // Track source-ref → committed id for connection resolution
    const committedIds = new Map<string, string>();
    const skippedRefs = new Set<string>();
    const failures: CommitFailure[] = [];

    const totalEntities = session.items.filter(
      (item) => item.decision !== "ignore",
    ).length;
    let entityProgress = 0;

    const createSingleEntity = async (item: PreviewItem): Promise<void> => {
      const { id } = await this.writer.createEntity(toNewEntityInput(item));
      report.entitiesCreated++;
      committedIds.set(item.sourceRef, id);
      entityProgress++;
      onProgress?.("entity", entityProgress, totalEntities);
    };

    const creates: Array<{
      item: PreviewItem;
      ref: string;
      input: NewEntityInput;
    }> = [];

    // Phase 1: entities
    for (const item of session.items) {
      if (signal?.aborted) throw new Error("Import aborted");
      const ref =
        item.draft.sourceId ?? item.draft.sourcePath ?? item.sourceRef;

      if (item.decision === "ignore") {
        report.itemsSkipped++;
        for (const ref of refsOf(item)) skippedRefs.add(ref);
        continue;
      }

      if (item.match) {
        const decision = item.matchDecision ?? "skip";
        if (decision === "skip") {
          report.itemsSkipped++;
          // Still register the id so connections to this entity remain resolvable.
          committedIds.set(item.sourceRef, item.match.entityId);
          // But remember the skip: "skip" means "don't modify", so assets
          // placed on this entity must not be attached either.
          for (const ref of refsOf(item)) skippedRefs.add(ref);
          entityProgress++;
          onProgress?.("entity", entityProgress, totalEntities);
          continue;
        }
        if (decision === "update") {
          try {
            const fields = mapDraftToFields(
              item.draft,
              item.resolvedType,
              item.sourceRef,
            );
            const patch = this._guardsPrivacy
              ? buildCifUpdatePatch(
                  item,
                  fields,
                  await this._currentFields(item),
                  report,
                )
              : {
                  type: fields.type,
                  title: fields.title,
                  content: fields.content,
                  lore: fields.lore,
                  labels: fields.labels,
                  aliases: fields.aliases,
                  image: fields.image,
                  thumbnail: fields.thumbnail,
                  metadata: fields.metadata,
                  // parent resolved in the later pass, same as on create (above).
                  startDate: fields.startDate,
                  endDate: fields.endDate,
                };
            await this.writer.updateEntity(item.match.entityId, patch);
            report.entitiesUpdated++;
            committedIds.set(item.sourceRef, item.match.entityId);
            entityProgress++;
            onProgress?.("entity", entityProgress, totalEntities);
          } catch (err) {
            failures.push({ ref, stage: "entity", message: String(err) });
            entityProgress++;
            onProgress?.("entity", entityProgress, totalEntities);
          }
          continue;
        }
        // "create" — fall through to create new
      }

      creates.push({ item, ref, input: toNewEntityInput(item) });
    }

    if (creates.length > 0) {
      if (this.writer.batchCreateEntities) {
        try {
          const results = await this.writer.batchCreateEntities(
            creates.map(({ input }) => input),
          );
          if (results.length !== creates.length) {
            throw new Error(
              `Batch create returned ${results.length} ids for ${creates.length} entities`,
            );
          }

          for (let index = 0; index < creates.length; index += 1) {
            const created = creates[index];
            const result = results[index];
            report.entitiesCreated++;
            committedIds.set(created.item.sourceRef, result.id);
            entityProgress++;
          }
          onProgress?.("entity", entityProgress, totalEntities);
        } catch (err) {
          for (const created of creates) {
            try {
              await createSingleEntity(created.item);
            } catch (singleErr) {
              failures.push({
                ref: created.ref,
                stage: "entity",
                message: String(singleErr ?? err),
              });
              entityProgress++;
              onProgress?.("entity", entityProgress, totalEntities);
            }
          }
        }
      } else {
        for (const created of creates) {
          try {
            await createSingleEntity(created.item);
          } catch (err) {
            failures.push({
              ref: created.ref,
              stage: "entity",
              message: String(err),
            });
            entityProgress++;
            onProgress?.("entity", entityProgress, totalEntities);
          }
        }
      }
    }

    // Phase 1.5: resolve parent references now that every entity this
    // package could create has been committed (or matched), regardless of
    // array order — a child appearing before its parent in the package must
    // still resolve correctly. Never writes a package/source reference as a
    // literal parent value (FR-007).
    for (const item of session.items) {
      if (signal?.aborted) throw new Error("Import aborted");
      const parentRef = item.draft.parentRef;
      if (!parentRef || skippedRefs.has(item.sourceRef)) continue;
      const committedId = committedIds.get(item.sourceRef);
      if (!committedId) continue;

      const resolvedParentId = await this._resolveRef(
        parentRef,
        committedIds,
        session,
      );
      if (!resolvedParentId) {
        report.unresolvedReferences.push({
          fromRef: item.sourceRef,
          toRef: parentRef,
          type: "parent",
          reason: `parent "${parentRef}" could not be resolved`,
        });
        continue;
      }
      if (resolvedParentId === committedId) {
        report.unresolvedReferences.push({
          fromRef: item.sourceRef,
          toRef: parentRef,
          type: "parent",
          reason: "Self-referential parent",
        });
        continue;
      }
      try {
        await this.writer.updateEntity(committedId, {
          parent: resolvedParentId,
        });
      } catch (err) {
        failures.push({
          ref: item.sourceRef,
          stage: "entity",
          message: String(err),
        });
      }
    }

    // Phase 2: connections (after entities so targets exist)
    const totalConnections = session.relationships.length;
    let connectionProgress = 0;

    for (const rel of session.relationships) {
      if (signal?.aborted) throw new Error("Import aborted");
      const fromRef = await this._resolveRef(
        rel.draft.fromRef,
        committedIds,
        session,
      );
      const toRef = await this._resolveRef(
        rel.draft.toRef,
        committedIds,
        session,
      );

      // "Skip" means "don't modify", which covers the entry's own links.
      const isSkipped = skippedRefs.has(rel.draft.fromRef);
      if (isSkipped && !(fromRef && toRef)) {
        report.relationshipsSkipped++;
        connectionProgress++;
        onProgress?.("connection", connectionProgress, totalConnections);
        continue;
      }

      if (!fromRef || !toRef) {
        const reason = !fromRef
          ? `fromRef "${rel.draft.fromRef}" could not be resolved`
          : `toRef "${rel.draft.toRef}" could not be resolved`;
        report.unresolvedReferences.push({
          fromRef: rel.draft.fromRef,
          toRef: rel.draft.toRef,
          type: rel.draft.type,
          reason,
        });
        connectionProgress++;
        onProgress?.("connection", connectionProgress, totalConnections);
        continue;
      }

      if (fromRef === toRef) {
        report.unresolvedReferences.push({
          fromRef: rel.draft.fromRef,
          toRef: rel.draft.toRef,
          type: rel.draft.type,
          reason: "Self-referential relationship",
        });
        connectionProgress++;
        onProgress?.("connection", connectionProgress, totalConnections);
        continue;
      }

      try {
        // fromRef and toRef are already vault entity ids (resolved by _resolveRef).
        const link = {
          target: toRef,
          type: rel.draft.type,
          label: rel.draft.label,
          ...(rel.draft.visibility === "hidden" ? { hidden: true } : {}),
        };
        if (isSkipped && !(await this.writer.findConnection?.(fromRef, link))) {
          report.relationshipsSkipped++;
          continue;
        }
        const result = isSkipped
          ? { created: false }
          : await this.writer.appendConnection(fromRef, link);
        const outcome =
          result.created || isSkipped
            ? "unchanged"
            : await syncLinkVisibility(
                this.writer,
                fromRef,
                link,
                rel.draft.visibility,
                rel.revealConfirmed === true,
              );
        if (outcome === "withheld") {
          report.warnings.push({
            code: "privacy-change-withheld",
            message: `A hidden "${rel.draft.label || rel.draft.type}" link would have become visible to players, so it was left hidden. The change wasn't confirmed in the review.`,
            ref: rel.draft.fromRef,
          });
        }
        if (outcome === "updated") {
          report.relationshipsUpdated++;
        } else if (result.created === false) {
          report.duplicatesSkipped.push({
            fromRef: rel.draft.fromRef,
            toRef: rel.draft.toRef,
            type: rel.draft.type,
          });
        } else {
          report.relationshipsCreated++;
        }
      } catch (err) {
        failures.push({
          ref: rel.draft.fromRef,
          stage: "connection",
          message: String(err),
        });
      } finally {
        connectionProgress++;
        onProgress?.("connection", connectionProgress, totalConnections);
      }
    }

    // Phase 3: assets
    const totalAssets = session.assets.length;
    let assetProgress = 0;

    for (const pa of session.assets) {
      if (signal?.aborted) throw new Error("Import aborted");
      if (!pa.eligible || !pa.draft.bytes) {
        report.assetsSkipped.push({
          id: pa.draft.id,
          reason: pa.skipReason ?? "Not eligible",
        });
        assetProgress++;
        onProgress?.("asset", assetProgress, totalAssets);
        continue;
      }
      if (skippedRefs.has(pa.draft.placementRef)) {
        report.assetsSkipped.push({
          id: pa.draft.id,
          reason: "Its entity was skipped in review",
        });
        assetProgress++;
        onProgress?.("asset", assetProgress, totalAssets);
        continue;
      }
      const placementId = await this._resolveRef(
        pa.draft.placementRef,
        committedIds,
        session,
      );
      if (!placementId) {
        report.assetsSkipped.push({
          id: pa.draft.id,
          reason: "Its entity could not be resolved",
        });
        assetProgress++;
        onProgress?.("asset", assetProgress, totalAssets);
        continue;
      }
      try {
        await this.writer.saveAsset({
          bytes: pa.draft.bytes,
          originalName: pa.draft.originalName,
          mimeType: pa.draft.mimeType,
          entityId: placementId,
          contentHash: pa.draft.contentHash,
        });
        report.assetsImported++;
      } catch (err) {
        failures.push({
          ref: pa.draft.id,
          stage: "asset",
          message: String(err),
        });
      } finally {
        assetProgress++;
        onProgress?.("asset", assetProgress, totalAssets);
      }
    }

    report.failures = failures;
    return report;
  }

  private get _guardsPrivacy(): boolean {
    return this.options.updatePolicy === "cif";
  }

  /**
   * The matched entity as it is now, because the GM may have hidden it or written notes while the review was open.
   */
  private async _currentFields(item: PreviewItem) {
    if (!item.match) return undefined;
    return (
      (await this.writer.getEntityFields?.(item.match.entityId)) ?? undefined
    );
  }

  private _associatedDraftsFromSession(
    session: CCImportSession,
  ): AssociatedDraft[] {
    return session.items.map((item) => ({
      sourceRef: item.sourceRef,
      title: item.draft.title,
    }));
  }

  private async _resolveRef(
    ref: string,
    committedIds: Map<string, string>,
    session: CCImportSession,
  ): Promise<string | null> {
    const committedId = committedIds.get(ref);
    if (committedId) return committedId;

    // Try to find the source item in the session by raw id/path or full source ref.
    for (const item of session.items) {
      if (
        item.sourceRef === ref ||
        item.draft.sourceId === ref ||
        item.draft.sourcePath === ref
      ) {
        // Ignored items can't be relationship endpoints
        if (item.decision === "ignore") return null;
        return committedIds.get(item.sourceRef) ?? null;
      }
    }

    // Not in session: allow exact source-ref matches to already imported vault entities.
    const existing = await this.writer.findBySourceRef(ref);
    return existing?.id ?? null;
  }
}

export function createImportEngine(
  writer: VaultWriter,
  options?: ImportEngineOptions,
): ImportEngine {
  return new ImportEngine({ writer }, options);
}

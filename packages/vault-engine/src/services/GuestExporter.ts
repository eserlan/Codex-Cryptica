import {
  isPlayerSafeEntity,
  isPrivateArtworkSnapshotPath,
  sanitizePlayerSafeEntity,
  type Entity,
  type GuestBundle,
  type GuestRelationship,
  type Map,
  type StatSheet,
} from "schema";
import { type Clock, systemClock } from "../runtime";

/**
 * Turns an entity's stat sheet into the version players may see (#3964).
 * `resolveName` names a linked Item, and only answers for entities that are
 * themselves part of the export.
 */
export type GuestSheetSanitizer = (
  sheet: StatSheet,
  context: { resolveName: (entityId: string) => string | undefined },
) => StatSheet | undefined;

export interface ExporterOptions {
  /**
   * How stat sheets are prepared for players. When omitted, a sheet that
   * holds a merchant stock ledger is withheld entirely rather than copied,
   * so forgetting to pass this can never publish a shop's private stock.
   */
  sanitizeStatSheet?: GuestSheetSanitizer;
  entities: Entity[];
  defaultVisibility: "visible" | "hidden";
  activeTheme?: any;
  publishId: string;
  vaultTitle: string;
  publisherVersion: string;
  maps?: Map[];
  canvases?: any[];
  assetManifest?: Array<{
    assetId: string;
    filename?: string;
    mimeType: string;
    hash: string;
  }>;
  metadata?: { description?: string; coverImage?: string };
}

const GM_ONLY_CANVAS_METADATA_KEYS = [
  "adventureScenario",
  "sourceLore",
  "scenarioGraph",
  "lastHorizonExpandedAt",
] as const;

const GM_ONLY_CANVAS_NODE_DATA_KEYS = [
  "expandedFromPlayContext",
  "hiddenTruth",
  "secret",
  "midpointTurn",
  "escalationBeats",
  "climaxSetPiece",
  "horizon",
  "detailState",
  "act",
  "scenarioNodeId",
] as const;

export class GuestExporter {
  /**
   * The sheet as it is published. Without a sanitiser a merchant ledger is
   * replaced by an empty sheet (fail closed); other sheets are unchanged.
   */
  private static sanitizeSheet(
    sheet: StatSheet,
    included: ReadonlyMap<string, Entity>,
    sanitizer?: GuestSheetSanitizer,
  ): StatSheet | undefined {
    if (sanitizer) {
      return sanitizer(sheet, {
        resolveName: (entityId) => included.get(entityId)?.title,
      });
    }
    return sheet.fields.some((field) => field.stockLedger === true)
      ? { templateId: null, fields: [] }
      : sheet;
  }

  private static collectIncludedEntities(
    entities: readonly Entity[],
    defaultVisibility: "visible" | "hidden",
  ): globalThis.Map<string, Entity> {
    const included = new globalThis.Map<string, Entity>();
    for (const entity of entities) {
      if (!isPlayerSafeEntity(entity, defaultVisibility)) {
        continue;
      }
      included.set(entity.id, entity);
    }
    return included;
  }

  private static toGuestRelationship(
    sourceId: string,
    conn: NonNullable<Entity["connections"]>[number],
  ): GuestRelationship {
    const type = conn.type || "neutral";
    return {
      id: `${sourceId}-${conn.target}-${type}`,
      sourceId,
      targetId: conn.target,
      label: conn.label || conn.type || "",
      description: "",
    };
  }

  private static collectEntityRelationships(
    entity: Entity,
    includedEntityIds: ReadonlySet<string>,
  ): GuestRelationship[] {
    return (entity.connections ?? [])
      .filter(
        (conn) => Boolean(conn.target) && includedEntityIds.has(conn.target),
      )
      .map((conn) => GuestExporter.toGuestRelationship(entity.id, conn));
  }

  private static buildGuestRelationships(
    includedEntitiesMap: ReadonlyMap<string, Entity>,
    includedEntityIds: ReadonlySet<string>,
  ): GuestRelationship[] {
    const relationships: GuestRelationship[] = [];
    for (const entity of includedEntitiesMap.values()) {
      relationships.push(
        ...GuestExporter.collectEntityRelationships(entity, includedEntityIds),
      );
    }
    return relationships;
  }

  private static sanitizeGuestMaps(
    maps: readonly Map[],
    includedEntityIds: ReadonlySet<string>,
  ): Map[] {
    // hexCrawl is GM-only working data (FR-041): notes, AI drafts and explored
    // state never reach guests. Grid geometry is kept, since it is map layout.
    return maps
      .filter(
        (m) =>
          m.playerVisible === true &&
          !isPrivateArtworkSnapshotPath(m.assetPath),
      )
      .map((m) => {
        const pins = (m.pins || []).filter(
          (p) => !p.entityId || includedEntityIds.has(p.entityId),
        );
        const { hexCrawl: _hexCrawl, ...publicMap } = m;
        return { ...publicMap, pins };
      });
  }

  private static sanitizeCanvasNodeData(
    data: unknown,
    includedEntityIds: ReadonlySet<string>,
  ): unknown {
    if (!data || typeof data !== "object" || Array.isArray(data)) return data;
    const sanitized: Record<string, unknown> = {
      ...(data as Record<string, unknown>),
    };
    for (const key of GM_ONLY_CANVAS_NODE_DATA_KEYS) {
      delete sanitized[key];
    }
    if (
      typeof sanitized.entityId === "string" &&
      !includedEntityIds.has(sanitized.entityId)
    ) {
      delete sanitized.entityId;
    }
    return sanitized;
  }

  private static sanitizeCanvasMetadata(
    metadata: unknown,
  ): Record<string, unknown> | undefined {
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      return metadata as Record<string, unknown> | undefined;
    }
    const sanitized: Record<string, unknown> = {
      ...(metadata as Record<string, unknown>),
    };
    for (const key of GM_ONLY_CANVAS_METADATA_KEYS) {
      delete sanitized[key];
    }
    return Object.keys(sanitized).length > 0 ? sanitized : undefined;
  }

  private static sanitizeCanvas(
    canvas: any,
    includedEntityIds: ReadonlySet<string>,
  ): any {
    const nodes = (canvas.nodes || [])
      .filter(
        (n: any) => n.type !== "entity" || includedEntityIds.has(n.entityId),
      )
      .map((n: any) =>
        n.data !== undefined
          ? {
              ...n,
              data: GuestExporter.sanitizeCanvasNodeData(
                n.data,
                includedEntityIds,
              ),
            }
          : n,
      );
    const nodeIds = new Set(nodes.map((n: any) => n.id));
    const edges = (canvas.edges || []).filter(
      (e: any) => nodeIds.has(e.source) && nodeIds.has(e.target),
    );
    const sanitizedMetadata = GuestExporter.sanitizeCanvasMetadata(
      canvas.metadata,
    );
    const nextCanvas = { ...canvas, nodes, edges };
    if (sanitizedMetadata === undefined) {
      delete nextCanvas.metadata;
    } else {
      nextCanvas.metadata = sanitizedMetadata;
    }
    return nextCanvas;
  }

  private static sanitizeGuestCanvases(
    canvases: readonly any[],
    includedEntityIds: ReadonlySet<string>,
  ): any[] {
    return canvases
      .filter((c) => c.playerVisible === true)
      .map((c) => GuestExporter.sanitizeCanvas(c, includedEntityIds));
  }

  private static sanitizeEntity(
    entity: Entity,
    includedEntitiesMap: globalThis.Map<string, Entity>,
    includedEntityIds: Set<string>,
    allKnownEntityIds: Set<string>,
    sanitizeStatSheet?: GuestSheetSanitizer,
  ): Entity {
    const sanitized = sanitizePlayerSafeEntity(
      entity,
      includedEntityIds,
      allKnownEntityIds,
    );
    if (sanitized.statSheet) {
      sanitized.statSheet = this.sanitizeSheet(
        sanitized.statSheet,
        includedEntitiesMap,
        sanitizeStatSheet,
      );
    }
    return sanitized;
  }

  private static sanitizeMetadata(
    metadata: ExporterOptions["metadata"],
  ): ExporterOptions["metadata"] {
    if (metadata && isPrivateArtworkSnapshotPath(metadata.coverImage)) {
      return { ...metadata, coverImage: undefined };
    }
    return metadata;
  }

  /**
   * Compiles a sanitized guest-safe bundle of a campaign.
   * Excludes drafts and entities hidden by VisibilitySettings (Fog of War).
   * Redacts inline links to private/excluded entities.
   * Strips out GM secrets like lore and artDirection.
   */
  // fallow-ignore-next-line complexity -- Adventure artwork orchestration; branches are validation and fallback guards covered by feature tests.
  static export(
    options: ExporterOptions,
    clock: Clock = systemClock,
  ): GuestBundle {
    const {
      entities,
      defaultVisibility,
      activeTheme,
      publishId,
      vaultTitle,
      publisherVersion,
      maps = [],
      canvases = [],
      assetManifest = [],
      metadata,
      sanitizeStatSheet,
    } = options;

    const allKnownEntityIds = new Set(entities.map((e) => e.id));
    const includedEntitiesMap = GuestExporter.collectIncludedEntities(
      entities,
      defaultVisibility,
    );
    const includedEntityIds = new Set(includedEntitiesMap.keys());
    const sanitizedEntities = [...includedEntitiesMap.values()].map((entity) =>
      GuestExporter.sanitizeEntity(
        entity,
        includedEntitiesMap,
        includedEntityIds,
        allKnownEntityIds,
        sanitizeStatSheet,
      ),
    );

    return {
      schemaVersion: 1,
      publishId,
      vaultTitle,
      publishedAt: new Date(clock.now()).toISOString(),
      publisherVersion,
      activeTheme: activeTheme || {},
      metadata: GuestExporter.sanitizeMetadata(metadata),
      entities: sanitizedEntities,
      relationships: GuestExporter.buildGuestRelationships(
        includedEntitiesMap,
        includedEntityIds,
      ),
      maps: GuestExporter.sanitizeGuestMaps(maps, includedEntityIds),
      canvases: GuestExporter.sanitizeGuestCanvases(
        canvases,
        includedEntityIds,
      ),
      assetManifest: assetManifest.filter(
        (item) => !isPrivateArtworkSnapshotPath(item.filename),
      ),
    };
  }
}

import { z } from "zod";
import { findUnsafeKeyError } from "./labels-and-ids";
import type { MaterialisationError, MaterialisationWarning } from "./types";

export interface ShapeNode {
  keys: ReadonlySet<string>;
  children?: Readonly<Record<string, ShapeNode>>;
  arrayItems?: Readonly<Record<string, ShapeNode>>;
  passthroughKeys?: ReadonlySet<string>;
}

function shape(
  keysStr: string,
  extra: Partial<Omit<ShapeNode, "keys">> = {},
): ShapeNode {
  return { keys: new Set(keysStr.split(/\s+/).filter(Boolean)), ...extra };
}

const SOURCE_REF_SHAPE = shape("page pageEnd chapter section anchor textQuote");
const FV_PASSTHROUGH = new Set(["fieldVisibility"]);

const ADVENTURE_JSON_V1_SHAPE = shape(
  "formatVersion id title version description premise source system locations actors factions scenes encounters clues rumours items secrets endings unresolved extensions",
  {
    passthroughKeys: new Set(["extensions"]),
    children: {
      premise: shape("background hook theme tone"),
      source: shape(
        "title authors publisher publishedDate url license documentHash",
      ),
      system: shape("name targetParty", {
        children: { targetParty: shape("sizeMin sizeMax levelMin levelMax") },
      }),
    },
    arrayItems: {
      locations: shape(
        "id name summary description aliases labels parentLocationId connections visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
          arrayItems: {
            connections: shape("targetLocationId description travelConditions"),
          },
        },
      ),
      actors: shape(
        "id name kind summary description role motivation disposition aliases labels factionId locationId visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      factions: shape(
        "id name summary description goals dispositionTowardsParty aliases labels visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      scenes: shape(
        "id title summary locationId readAloud body conditions branches optional visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
          arrayItems: {
            branches: shape("targetSceneId description condition optional"),
          },
        },
      ),
      encounters: shape(
        "id title sceneId locationId description conditions actorIds alternativeSolutions visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
          arrayItems: {
            alternativeSolutions: shape(
              "method description socialBypassOfCombat",
            ),
          },
        },
      ),
      clues: shape(
        "id text reveals leadTargetId placedLocationId placedActorId placedSceneId alternativeSourceId visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      rumours: shape(
        "id text truth sourceActorId sourceLocationId targetEntityId visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      items: shape(
        "id name summary description locationId actorId aliases labels visibility fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      secrets: shape(
        "id text relatedEntityIds visibility epistemicStatus sourceRef",
        {
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      endings: shape(
        "id title description conditions fieldVisibility epistemicStatus sourceRef",
        {
          passthroughKeys: FV_PASSTHROUGH,
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
      unresolved: shape(
        "id code message relatedEntityId context epistemicStatus sourceRef",
        {
          children: { sourceRef: SOURCE_REF_SHAPE },
        },
      ),
    },
  },
);

const LEGACY_SOURCE_PACKAGE_SHAPE = shape(
  "schemaVersion status documentHash sourceIdentity importMethod importVersion sections scenes npcs clues encounters secrets endings ambiguities",
  {
    children: { sourceIdentity: shape("fileName title") },
    arrayItems: {
      sections: shape(
        "sourceId title level body readAloud gmOnly pageNumber pageEnd provenance",
      ),
      scenes: shape(
        "sourceId title conditions optionalBranch branches provenance",
        {
          arrayItems: { branches: shape("targetSourceId description") },
        },
      ),
      npcs: shape("name motivation sourceId provenance"),
      clues: shape("clue primarySourceId alternativeSourceId provenance"),
      encounters: shape(
        "sourceId title description conditions alternativeSolutions provenance",
        {
          arrayItems: {
            alternativeSolutions: shape(
              "method description socialBypassOfCombat",
            ),
          },
        },
      ),
      secrets: shape("id text sourceId gmOnly provenance"),
      endings: shape("id title description sourceId provenance"),
      ambiguities: shape("id code message sourceId context provenance"),
    },
  },
);

export interface ExtractedUnknownFields {
  sanitized: unknown;
  rootUnknown: Record<string, unknown>;
  recordUnknownByBucket: Map<string, Map<string, Record<string, unknown>>>;
  warnings: MaterialisationWarning[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function addUnknownEntry(
  target: Record<string, unknown>,
  warnings: MaterialisationWarning[],
  path: string,
  value: unknown,
  entityId?: string,
): void {
  target[path] = value;
  warnings.push({
    code: "UNKNOWN_FIELD_PRESERVED",
    message: `Preserved unknown field at "${path}" in GM-only lore.`,
    path,
    ...(entityId ? { entityId } : {}),
  });
}

function sanitizePropertyValue(
  value: unknown,
  nodeShape: ShapeNode,
  key: string,
  fullPath: string,
  bucket: Record<string, unknown>,
  warnings: MaterialisationWarning[],
  entityId?: string,
): unknown {
  if (nodeShape.passthroughKeys?.has(key)) return value;
  const childShape = nodeShape.children?.[key];
  if (childShape && isPlainObject(value)) {
    return cloneAndStripObject(
      value,
      childShape,
      fullPath,
      bucket,
      warnings,
      entityId,
    );
  }
  const itemShape = nodeShape.arrayItems?.[key];
  if (itemShape && Array.isArray(value)) {
    return value.map((item, idx) =>
      isPlainObject(item)
        ? cloneAndStripObject(
            item,
            itemShape,
            `${fullPath}[${idx}]`,
            bucket,
            warnings,
            entityId,
          )
        : item,
    );
  }
  return value;
}

function cloneAndStripObject(
  input: Record<string, unknown>,
  nodeShape: ShapeNode,
  pathPrefix: string,
  bucket: Record<string, unknown>,
  warnings: MaterialisationWarning[],
  entityId?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input)) {
    const value = input[key];
    const fullPath = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (!nodeShape.keys.has(key)) {
      addUnknownEntry(bucket, warnings, fullPath, value, entityId);
      continue;
    }
    out[key] = sanitizePropertyValue(
      value,
      nodeShape,
      key,
      fullPath,
      bucket,
      warnings,
      entityId,
    );
  }
  return out;
}

function recordIdentifier(
  item: Record<string, unknown>,
  collection: string,
  idx: number,
): string {
  if (typeof item.id === "string" && item.id.trim()) return item.id;
  if (typeof item.sourceId === "string" && item.sourceId.trim())
    return item.sourceId;
  return `${collection}[${idx}]`;
}

function extractTopLevelCollection(
  collectionName: string,
  items: unknown[],
  itemShape: ShapeNode,
  warnings: MaterialisationWarning[],
): { cleaned: unknown[]; perRecord: Map<string, Record<string, unknown>> } {
  const perRecord = new Map<string, Record<string, unknown>>();
  const cleaned = items.map((item, idx) => {
    if (!isPlainObject(item)) return item;
    const rawId = recordIdentifier(item, collectionName, idx);
    const recordUnknown: Record<string, unknown> = {};
    const stripped = cloneAndStripObject(
      item,
      itemShape,
      `${collectionName}[${idx}]`,
      recordUnknown,
      warnings,
      rawId,
    );
    if (Object.keys(recordUnknown).length > 0)
      perRecord.set(rawId, recordUnknown);
    return stripped;
  });
  return { cleaned, perRecord };
}

export function extractUnknownFieldsForShape(
  rawData: unknown,
  rootShape: ShapeNode,
  allowUnknownFields: boolean,
):
  | { ok: true; extracted: ExtractedUnknownFields }
  | { ok: false; error: MaterialisationError } {
  const unsafeErr = findUnsafeKeyError(rawData);
  if (unsafeErr) return { ok: false, error: unsafeErr };

  if (!allowUnknownFields || !isPlainObject(rawData)) {
    return {
      ok: true,
      extracted: {
        sanitized: rawData,
        rootUnknown: {},
        recordUnknownByBucket: new Map(),
        warnings: [],
      },
    };
  }

  const rootUnknown: Record<string, unknown> = {};
  const recordUnknownByBucket = new Map<
    string,
    Map<string, Record<string, unknown>>
  >();
  const warnings: MaterialisationWarning[] = [];
  const out: Record<string, unknown> = {};

  for (const key of Object.keys(rawData)) {
    const value = rawData[key];
    if (!rootShape.keys.has(key)) {
      addUnknownEntry(rootUnknown, warnings, key, value);
      continue;
    }
    const itemShape = rootShape.arrayItems?.[key];
    if (itemShape && Array.isArray(value)) {
      const { cleaned, perRecord } = extractTopLevelCollection(
        key,
        value,
        itemShape,
        warnings,
      );
      out[key] = cleaned;
      if (perRecord.size > 0) recordUnknownByBucket.set(key, perRecord);
      continue;
    }
    out[key] = sanitizePropertyValue(
      value,
      rootShape,
      key,
      key,
      rootUnknown,
      warnings,
    );
  }

  return {
    ok: true,
    extracted: { sanitized: out, rootUnknown, recordUnknownByBucket, warnings },
  };
}

export function extractAdventureJsonUnknownFields(
  rawData: unknown,
  allowUnknownFields: boolean,
) {
  return extractUnknownFieldsForShape(
    rawData,
    ADVENTURE_JSON_V1_SHAPE,
    allowUnknownFields,
  );
}

export function extractLegacyPackageUnknownFields(
  rawData: unknown,
  allowUnknownFields: boolean,
) {
  return extractUnknownFieldsForShape(
    rawData,
    LEGACY_SOURCE_PACKAGE_SHAPE,
    allowUnknownFields,
  );
}

function unwrapOptional(t: z.ZodTypeAny): z.ZodTypeAny {
  let cur: z.ZodTypeAny = t;
  while (cur instanceof z.ZodOptional) cur = cur.unwrap() as z.ZodTypeAny;
  return cur;
}

export function shapeFromZodObject(
  obj: z.ZodObject<z.ZodRawShape>,
  passthrough: ReadonlySet<string>,
): ShapeNode {
  const shapeObj = obj.shape;
  const keys = new Set(Object.keys(shapeObj));
  const children: Record<string, ShapeNode> = {};
  const arrayItems: Record<string, ShapeNode> = {};
  for (const [k, raw] of Object.entries(shapeObj)) {
    if (passthrough.has(k)) continue;
    const inner = unwrapOptional(raw as z.ZodTypeAny);
    if (inner instanceof z.ZodObject)
      children[k] = shapeFromZodObject(inner, passthrough);
    else if (inner instanceof z.ZodArray) {
      const elem = unwrapOptional(inner.element as z.ZodTypeAny);
      if (elem instanceof z.ZodObject)
        arrayItems[k] = shapeFromZodObject(elem, passthrough);
    }
  }
  return { keys, children, arrayItems, passthroughKeys: passthrough };
}

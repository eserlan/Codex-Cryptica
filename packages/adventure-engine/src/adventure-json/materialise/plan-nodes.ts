import {
  matchEntityTargets,
  type ExistingEntityIndex,
  type MatchEntityContext,
} from "./entity-matcher";
import {
  buildBriefingLoreText,
  buildSceneText,
  isFieldGmOnly,
  splitWorldRecordText,
  type WorldMeta,
} from "./format-markdown";
import {
  buildNameLookup,
  formatTargetParty,
  mdCertainty,
} from "./format-records";
import {
  buildNodeKey,
  escapeEntryText,
  formatFencedCodeBlock,
  formatInlineCode,
  normalizeEntityLabels,
} from "./labels-and-ids";
import {
  formatSourceRefLine,
  mdJoin,
  mdKv,
  mdSec,
  mdUnknown,
  optLine,
} from "./markdown-primitives";
import type {
  EntityMatchDecision,
  MaterialisationDocument,
  MaterialisationError,
  MaterialisedGmBriefing,
  MaterialisedLocation,
  PlannedEntityNode,
  ReusedEntityPlan,
  SourceRole,
} from "./types";

export const MAX_SNAPSHOT_CHARS = 500_000;

export interface NodePlanningContext {
  doc: MaterialisationDocument;
  packageHash: string;
  canonicalSnapshotJson: string;
  adventureLabel: string;
  snapshotMode: "embedded" | "external-ref";
  gmOnlyDefault: boolean;
  prefixSceneOrder: boolean;
  parentId?: string;
  existingIndex: ExistingEntityIndex;
  matchCtx: MatchEntityContext;
}

export interface NodePlanningResult {
  nodes: PlannedEntityNode[];
  reusedEntities: ReusedEntityPlan[];
  reusedByNodeKey: Map<string, ReusedEntityPlan>;
  hiddenByNodeKey: Map<string, boolean>;
  matchDecisions: EntityMatchDecision[];
  ambiguities: EntityMatchDecision[];
}

const esc = escapeEntryText;
const ic = formatInlineCode;
const fcb = formatFencedCodeBlock;
const bnk = buildNodeKey;
const ROOT_KEY = bnk("root", "root");

const hasBriefing = (b: MaterialisedGmBriefing) =>
  [
    b.secrets,
    b.rumours,
    b.unattachedClues,
    b.unattachedEncounters,
    b.unresolved,
  ].some((a) => a.length > 0) ||
  Boolean(
    b.oneShot || (b.unknownFields && Object.keys(b.unknownFields).length),
  );

function sortLocationsParentFirst(locations: readonly MaterialisedLocation[]) {
  const byId = new Map(locations.map((l) => [l.sourceId, l]));
  const seen = new Set<string>();
  const ordered: MaterialisedLocation[] = [];
  const visit = (loc: MaterialisedLocation) => {
    if (seen.has(loc.sourceId)) return;
    seen.add(loc.sourceId);
    if (loc.parentLocationId && byId.has(loc.parentLocationId))
      visit(byId.get(loc.parentLocationId)!);
    ordered.push(loc);
  };
  for (const loc of locations) visit(loc);
  return ordered;
}

type NodeSpec = {
  nodeKey: string;
  sourceId: string;
  role: SourceRole;
  type: PlannedEntityNode["type"];
  kind?: PlannedEntityNode["kind"];
  title: string;
  parentNodeKey?: string;
  parentEntityId?: string;
  isHidden: boolean;
  aliases?: string[];
  extraLabels?: string[];
  order?: number;
  actorIds?: string[];
  encounterIds?: string[];
  buildText: (h: Map<string, boolean>) => { content: string; lore: string };
};

const noteSpec = (
  sourceId: string,
  role: SourceRole,
  kind: PlannedEntityNode["kind"],
  title: string,
  lore: string,
): NodeSpec => ({
  nodeKey: bnk(role, sourceId),
  sourceId,
  role,
  type: "note",
  kind,
  title,
  parentNodeKey: ROOT_KEY,
  isHidden: true,
  buildText: () => ({ content: "", lore }),
});

function buildRootText(ctx: NodePlanningContext, h: Map<string, boolean>) {
  const { doc } = ctx;
  const visScenes = doc.scenes.filter((s) => !h.get(bnk("scene", s.sourceId)));
  const footer = [
    mdKv("Source", doc.source.title),
    mdKv("Licence", doc.source.license),
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    content: mdJoin([
      esc(doc.premise.background),
      mdKv("Hook", doc.premise.hook),
      doc.description ? esc(doc.description) : "",
      mdKv("Theme", doc.premise.theme?.join(", ")),
      mdKv("Tone", doc.premise.tone),
      mdKv("System", doc.system?.name),
      mdSec(
        "Scenes",
        visScenes.map((s) => `- ${esc(s.title)}`),
      ),
      `_${footer}_`,
    ]),
    lore: mdJoin([
      `Package: ${ic(doc.packageId)} v${doc.packageVersion} (${doc.sourceFormat})\nHash: ${ic(ctx.packageHash)}`,
      formatTargetParty(doc.system?.targetParty),
      mdKv(
        "Published",
        [doc.source.publisher, doc.source.publishedDate, doc.source.url]
          .filter(Boolean)
          .join(" · "),
      ),
      optLine(
        doc.scenes.length,
        () =>
          `### Scene Index (GM)\n${doc.scenes.map((s, i) => `${i + 1}. ${esc(s.title)}`).join("\n")}`,
      ),
      optLine(ctx.snapshotMode === "external-ref", () =>
        mdKv(
          "External Snapshot Ref",
          `.codex/adventures/packages/${ctx.packageHash}.json`,
        ),
      ),
      optLine(
        doc.extensions,
        () =>
          `## Extensions\n${fcb(JSON.stringify(doc.extensions, null, 2), "json")}`,
      ),
      mdUnknown(doc.rootUnknownFields),
      optLine(
        ctx.snapshotMode === "embedded",
        () =>
          `## Canonical Source Snapshot\n${fcb(ctx.canonicalSnapshotJson, "json")}`,
      ),
    ]),
  };
}

function buildRootAndMetaSpecs(ctx: NodePlanningContext): NodeSpec[] {
  const { doc } = ctx;
  const specs: NodeSpec[] = [
    {
      nodeKey: ROOT_KEY,
      sourceId: "root",
      role: "root",
      type: "note",
      kind: "adventure",
      title: doc.title,
      parentEntityId: ctx.parentId,
      isHidden: ctx.gmOnlyDefault,
      extraLabels: doc.isOneShot ? ["one-shot"] : [],
      buildText: (h) => buildRootText(ctx, h),
    },
  ];
  if (hasBriefing(doc.gmBriefing)) {
    specs.push(
      noteSpec(
        "gm-briefing",
        "gm-briefing",
        "gm-briefing",
        `${doc.title} — GM Briefing & Cheat Sheet`,
        buildBriefingLoreText(doc.gmBriefing, buildNameLookup(doc)),
      ),
    );
  }
  if (doc.endings.length) {
    const endLore = doc.endings
      .map((e) =>
        mdJoin([
          `### ${esc(e.title ?? e.sourceId)}`,
          mdKv("Condition", e.description),
          mdKv("Consequence", e.consequence),
          mdKv("Conditions", e.conditions?.join("; ")),
          optLine(
            e.requires,
            () => `**Requires:** ${ic(JSON.stringify(e.requires))}`,
          ),
          mdCertainty(e),
          formatSourceRefLine(e.sourceRef),
          mdUnknown(e.unknownFields),
        ]),
      )
      .join("\n\n");
    specs.push(
      noteSpec(
        "endings",
        "ending",
        "ending",
        `${doc.title} — Endings`,
        endLore,
      ),
    );
  }
  return specs;
}

function worldSpec(
  ctx: NodePlanningContext,
  rec: WorldMeta & { sourceId: string; name: string },
  role: SourceRole,
  type: PlannedEntityNode["type"],
  parentNodeKey: string,
  visSpec: string,
  gmSpec = "",
  extraLore: readonly string[] = [],
  extraVis: ReadonlyArray<[string, string | undefined, string?]> = [],
  extra: Partial<Pick<NodeSpec, "actorIds" | "encounterIds">> = {},
): NodeSpec {
  const t = splitWorldRecordText(rec, visSpec, gmSpec, extraLore, extraVis);
  return {
    nodeKey: bnk(role, rec.sourceId),
    sourceId: rec.sourceId,
    role,
    type,
    title: rec.name,
    parentNodeKey,
    // Guest export checks each entry on its own, never through its parent.
    isHidden:
      ctx.gmOnlyDefault ||
      rec.visibility === "gm-only" ||
      isFieldGmOnly(rec, "name"),
    aliases: t.aliases,
    extraLabels: t.extraLabels,
    actorIds: extra.actorIds,
    encounterIds: extra.encounterIds,
    buildText: () => t,
  };
}

function buildWorldSpecs(ctx: NodePlanningContext): NodeSpec[] {
  const { doc } = ctx;
  const actorGm =
    "motivation:Motivation,knows:Knows,reaction:Reaction,backstory:Backstory,tactics:Tactics,stopIf:Stop if,limits:Limits,disposition:Disposition";
  return [
    ...sortLocationsParentFirst(doc.locations).map((l) => {
      const cNote = mdSec(
        "Connections",
        l.connections.map(
          (c) =>
            `- -> ${ic(c.targetLocationId)}${c.description ? `: ${esc(c.description)}` : ""}${c.travelConditions?.length ? ` (${esc(c.travelConditions.join("; "))})` : ""}`,
        ),
      );
      const pKey = l.parentLocationId
        ? bnk("location", l.parentLocationId)
        : ROOT_KEY;
      return worldSpec(
        ctx,
        l,
        "location",
        "location",
        pKey,
        "summary,description",
        "",
        [cNote],
      );
    }),
    ...doc.actors.map((a) =>
      worldSpec(
        ctx,
        a,
        "actor",
        a.kind,
        ROOT_KEY,
        "summary,description,role:Role",
        actorGm,
        [mdKv("Antagonist", a.isAntagonist ? "Yes" : undefined)],
        [["summary", a.cues, "Cues"]],
        {
          actorIds: [a.sourceId],
          encounterIds: doc.scenes.flatMap((s) =>
            s.encounters
              .filter((e) => e.actorIds.includes(a.sourceId))
              .map((e) => e.id),
          ),
        },
      ),
    ),
    ...doc.factions.map((f) =>
      worldSpec(
        ctx,
        f,
        "faction",
        "faction",
        ROOT_KEY,
        "summary,description",
        "",
        [],
        [
          ["goals", f.goals?.join("; "), "Goals"],
          ["dispositionTowardsParty", f.dispositionTowardsParty, "Disposition"],
        ],
      ),
    ),
    ...doc.items.map((i) =>
      worldSpec(
        ctx,
        i,
        "item",
        "item",
        ROOT_KEY,
        "summary,description",
        "locationId:Location (GM),actorId:Held by (GM)",
      ),
    ),
  ];
}

function buildAdventureSource(
  ctx: NodePlanningContext,
  spec: NodeSpec,
): PlannedEntityNode["adventureSource"] {
  const { doc } = ctx;
  const src: PlannedEntityNode["adventureSource"] = {
    packageId: doc.packageId,
    packageVersion: doc.packageVersion,
    packageHash: ctx.packageHash,
    actorIds: spec.actorIds ?? [],
    encounterIds: spec.encounterIds ?? [],
    sourceTitle: doc.source.title,
    sourceId: spec.sourceId,
    sourceFormat: doc.sourceFormat,
    sourceRole: spec.role,
    adventureLabel: ctx.adventureLabel,
  };
  if (doc.source.authors?.length) src.sourceAuthors = [...doc.source.authors];
  if (doc.source.license) src.sourceLicense = doc.source.license;
  if (spec.order !== undefined) src.order = spec.order;
  return src;
}

const nodeLabelList = (adventureLabel: string, spec: NodeSpec) => {
  const raw = [adventureLabel];
  if (spec.isHidden) raw.push("hidden");
  if (spec.extraLabels) raw.push(...spec.extraLabels);
  return normalizeEntityLabels(raw);
};

function materializeSpecNode(
  ctx: NodePlanningContext,
  spec: NodeSpec,
  reusedByNodeKey: Map<string, ReusedEntityPlan>,
  hiddenMap: Map<string, boolean>,
): PlannedEntityNode {
  const text = spec.buildText(hiddenMap);
  const parentKey =
    spec.parentNodeKey && reusedByNodeKey.has(spec.parentNodeKey)
      ? ROOT_KEY
      : spec.parentNodeKey;
  const node: PlannedEntityNode = {
    nodeKey: spec.nodeKey,
    sourceId: spec.sourceId,
    role: spec.role,
    type: spec.type,
    title: spec.title,
    content: text.content,
    lore: text.lore,
    labels: nodeLabelList(ctx.adventureLabel, spec),
    aliases: spec.aliases ?? [],
    visibility: spec.isHidden ? "hidden" : "visible",
    adventureSource: buildAdventureSource(ctx, spec),
  };
  if (spec.kind) node.kind = spec.kind;
  if (parentKey) node.parentNodeKey = parentKey;
  if (spec.parentEntityId) node.parentEntityId = spec.parentEntityId;
  return node;
}

export function planEntityNodes(
  ctx: NodePlanningContext,
):
  | { ok: true; result: NodePlanningResult }
  | { ok: false; errors: MaterialisationError[] } {
  if (
    ctx.snapshotMode === "embedded" &&
    ctx.canonicalSnapshotJson.length > MAX_SNAPSHOT_CHARS
  ) {
    return {
      ok: false,
      errors: [
        {
          code: "PAYLOAD_TOO_LARGE",
          message: `Embedded snapshot (${ctx.canonicalSnapshotJson.length} chars) exceeds MAX_SNAPSHOT_CHARS (${MAX_SNAPSHOT_CHARS}).`,
        },
      ],
    };
  }
  const nameOf = buildNameLookup(ctx.doc);
  const sceneSpecs = ctx.doc.scenes.map<NodeSpec>((s, idx) => ({
    nodeKey: bnk("scene", s.sourceId),
    sourceId: s.sourceId,
    role: "scene",
    type: "note",
    kind: "scene",
    title: ctx.prefixSceneOrder
      ? `${String(idx + 1).padStart(2, "0")} — ${s.title}`
      : s.title,
    parentNodeKey: ROOT_KEY,
    isHidden:
      s.visibility === "gm-only" ||
      isFieldGmOnly(s, "title") ||
      ctx.gmOnlyDefault,
    order: s.order,
    actorIds: s.actorIds,
    encounterIds: s.encounters.map((e) => e.id),
    buildText: () => buildSceneText(s, nameOf),
  }));
  const specs = [
    ...buildRootAndMetaSpecs(ctx),
    ...sceneSpecs,
    ...buildWorldSpecs(ctx),
  ];
  const hiddenByNodeKey = new Map(specs.map((sp) => [sp.nodeKey, sp.isHidden]));
  const targets = specs.map((sp) => ({ ...sp, entityType: sp.type }));
  const matched = matchEntityTargets(
    targets,
    ctx.existingIndex,
    ctx.matchCtx,
    ctx.adventureLabel,
  );
  if (matched.errors.length) return { ok: false, errors: matched.errors };
  const nodes = specs
    .filter((sp) => !matched.reusedByNodeKey.has(sp.nodeKey))
    .map((sp) =>
      materializeSpecNode(ctx, sp, matched.reusedByNodeKey, hiddenByNodeKey),
    );
  return {
    ok: true,
    result: {
      nodes,
      reusedEntities: matched.reusedEntities,
      reusedByNodeKey: matched.reusedByNodeKey,
      hiddenByNodeKey,
      matchDecisions: matched.matchDecisions,
      ambiguities: matched.matchDecisions.filter(
        (d) =>
          d.status === "ambiguous-title" || d.status === "ambiguous-duplicate",
      ),
    },
  };
}

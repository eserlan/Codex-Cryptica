/**
 * Multi-entity Vault Save draft builder for the Point Crawl Generator
 * (#2479, 177-point-crawl-generator).
 *
 * Produces an array of `PointCrawlBatchSaveDraft` items suitable for both:
 * 1. Direct in-app campaign saving (`point-crawl-vault-save.ts`)
 * 2. Public `/generators/point-crawl` handoff via `__codex_pending_import`
 *
 * Ordering:
 * - First `0..N-1` entries: one `Location` entity per selected `PointCrawlNode`,
 *   with `## Routes & Exits` in `lore` and `route` relationships (using
 *   `formatRouteConnectionLabel(route)`) to other selected locations.
 * - Final entry (`[N]`): the master overview `Note` entity (`kind: "point-crawl"`)
 *   with `contains` relationships to all selected locations and optional
 *   `mapImageDataUrl` so `SeoImportService` automatically selects the overview
 *   note upon completion.
 */

import {
  formatRouteConnectionLabel,
  renderPointCrawlGmSheet,
  renderPointCrawlMarkdown,
  renderPointCrawlRouteSummary,
  pointCrawlNodeRoleLabel,
  type PointCrawlNetwork,
  type PointCrawlNode,
  type PointCrawlRoute,
} from "./point-crawl-state";
import { emphasisePointCrawlCues } from "./point-crawl-emphasis";

export interface PointCrawlBatchSaveRelationship {
  title: string;
  type: string;
  label: string;
}

export interface PointCrawlBatchSaveDraft {
  type: "location" | "note";
  kind?: string;
  title: string;
  summary: string;
  content: string;
  lore: string;
  labels: string[];
  status: "active" | "draft";
  relationships: PointCrawlBatchSaveRelationship[];
  mapImageDataUrl?: string;
  /** Original node ID when `type === "location"`, for in-app ID mapping. */
  sourceNodeId?: string;
}

export interface BuildPointCrawlSaveDraftsOptions {
  /** Node IDs to include as Location entities. Omit to save all nodes. */
  selectedNodeIds?: Iterable<string>;
  /** Optional PNG data URL of the point crawl graph to attach to the master Note. */
  mapImageDataUrl?: string;
  /** Entity status to assign (defaults to "active"). */
  status?: "active" | "draft";
  /**
   * The text the page shows (#5773). When it differs from the generated
   * crawl, an accepted refinement is on the page, so the overview note saves
   * that text; the location entries stay as generated.
   */
  shown?: ShownPointCrawlText;
}

export interface ShownPointCrawlText {
  title: string;
  summary?: string;
  content: string;
  lore?: string;
  labels?: readonly string[];
}

function pointCrawlLabels(crawl: PointCrawlNetwork): string[] {
  return [
    "point-crawl",
    "point-crawl-generator",
    crawl.scale.toLowerCase().replace(/\s+/g, "-"),
    "imported-draft",
  ];
}

/** Whether the page shows anything other than the generated crawl. */
function isRefined(crawl: PointCrawlNetwork, shown: ShownPointCrawlText) {
  const sorted = (labels: readonly string[]) =>
    JSON.stringify([...labels].sort());
  return (
    shown.title !== crawl.title ||
    (shown.summary ?? crawl.premise) !== crawl.premise ||
    shown.content !== renderPointCrawlMarkdown(crawl) ||
    (shown.lore ?? "").trim() !== renderPointCrawlGmSheet(crawl).trim() ||
    (shown.labels !== undefined &&
      sorted(shown.labels) !== sorted(pointCrawlLabels(crawl)))
  );
}

/** The overview note's text: generated, or the refined text the page shows. */
function overviewText(
  crawl: PointCrawlNetwork,
  filtered: PointCrawlNetwork,
  shown: ShownPointCrawlText | undefined,
) {
  const generated = {
    title: crawl.title,
    summary: crawl.premise,
    content: renderPointCrawlMarkdown(filtered),
    lore: renderPointCrawlGmSheet(filtered),
    labels: pointCrawlLabels(crawl),
  };
  if (!shown || !isRefined(crawl, shown)) return generated;
  return {
    title: shown.title,
    summary: shown.summary ?? crawl.premise,
    content: shown.content,
    // An emptied GM sheet keeps the generated one, so GM material isn't lost.
    lore: shown.lore?.trim() || generated.lore,
    labels: [...new Set([...generated.labels, ...(shown.labels ?? [])])],
  };
}

function buildLocationContent(node: PointCrawlNode): string {
  const roleLabel = pointCrawlNodeRoleLabel(node);
  return [
    `## Overview (${roleLabel})`,
    emphasisePointCrawlCues(node.summary),
    "",
    "## Sights & Atmosphere",
    emphasisePointCrawlCues(node.sensoryDescription),
    "",
    "## Why Visit",
    emphasisePointCrawlCues(node.whyVisit),
  ]
    .join("\n")
    .trim();
}

function buildLocationLore(
  node: PointCrawlNode,
  incidentRoutes: PointCrawlRoute[],
  nodesById: ReadonlyMap<string, PointCrawlNode>,
): string {
  const lines: string[] = [
    "## Encounter & Complication",
    emphasisePointCrawlCues(node.encounterOrHazard),
    "",
    "## Clues & Rewards",
    emphasisePointCrawlCues(node.clueOrReward),
    "",
    "## Routes & Exits",
  ];

  if (incidentRoutes.length === 0) {
    lines.push("- No connected routes recorded in this save subset.");
  } else {
    for (const route of incidentRoutes) {
      lines.push(
        `\n${renderPointCrawlRouteSummary(route, nodesById, node.id)}`,
      );
    }
  }

  return lines.join("\n").trim();
}

/** The crawl cut down to the selected locations and the routes between them. */
function filterPointCrawl(
  crawl: PointCrawlNetwork,
  selectedSet: ReadonlySet<string>,
  selectedNodes: PointCrawlNode[],
  activeRoutes: PointCrawlRoute[],
): PointCrawlNetwork {
  return {
    ...crawl,
    pointCount: selectedNodes.length,
    nodes: selectedNodes,
    routes: activeRoutes,
    adventurePlan: crawl.adventurePlan
      ? {
          ...crawl.adventurePlan,
          discoveries: crawl.adventurePlan.discoveries
            .filter((entry) => selectedSet.has(entry.nodeId))
            .map((entry) => ({
              ...entry,
              enablesOutcomeIds: entry.enablesOutcomeIds.filter((id) =>
                crawl.adventurePlan!.outcomes.some(
                  (outcome) => outcome.id === id,
                ),
              ),
            })),
          outcomes: crawl.adventurePlan.outcomes.map((outcome) => ({
            ...outcome,
            requirementDiscoveryIds: outcome.requirementDiscoveryIds.filter(
              (id) =>
                crawl.adventurePlan!.discoveries.some(
                  (entry) => entry.id === id && selectedSet.has(entry.nodeId),
                ),
            ),
            requirementRouteIds: outcome.requirementRouteIds.filter((id) =>
              activeRoutes.some((route) => route.id === id),
            ),
          })),
          detourPayoffs: crawl.adventurePlan.detourPayoffs.filter((entry) =>
            selectedSet.has(entry.nodeId),
          ),
          ...(crawl.adventurePlan.clock &&
          crawl.adventurePlan.clock.startsAt !== "crawl-start" &&
          !selectedSet.has(crawl.adventurePlan.clock.startsAt.nodeId)
            ? { clock: undefined }
            : {}),
        }
      : undefined,
  };
}

export function buildPointCrawlSaveDrafts(
  crawl: PointCrawlNetwork,
  options: BuildPointCrawlSaveDraftsOptions = {},
): PointCrawlBatchSaveDraft[] {
  const status = options.status ?? "active";
  const selectedSet = options.selectedNodeIds
    ? new Set(options.selectedNodeIds)
    : new Set(crawl.nodes.map((n) => n.id));

  const selectedNodes = crawl.nodes.filter((n) => selectedSet.has(n.id));
  const nodesById = new Map(crawl.nodes.map((n) => [n.id, n]));

  // Only routes where BOTH endpoints are in the selected subset
  const activeRoutes = crawl.routes.filter(
    (r) => selectedSet.has(r.fromNodeId) && selectedSet.has(r.toNodeId),
  );

  // Deduplicate titles if two nodes somehow share a name
  const usedTitles = new Set<string>();
  const uniqueTitleByNodeId = new Map<string, string>();
  for (const node of crawl.nodes) {
    let candidate = node.name.trim() || node.id;
    if (usedTitles.has(candidate.toLowerCase())) {
      candidate = `${candidate} (${node.id})`;
    }
    usedTitles.add(candidate.toLowerCase());
    uniqueTitleByNodeId.set(node.id, candidate);
  }

  const locationDrafts: PointCrawlBatchSaveDraft[] = selectedNodes.map(
    (node) => {
      const outgoingOrBidirectional = activeRoutes.filter(
        (r) =>
          r.fromNodeId === node.id ||
          (r.direction === "bidirectional" && r.toNodeId === node.id),
      );

      // Build `route` relationships originating from `fromNodeId === node.id`
      // so each route creates one clean relationship edge in the Vault graph
      const routeRelationships: PointCrawlBatchSaveRelationship[] = activeRoutes
        .filter((r) => r.fromNodeId === node.id)
        .map((route) => ({
          title:
            uniqueTitleByNodeId.get(route.toNodeId) ??
            nodesById.get(route.toNodeId)?.name ??
            route.toNodeId,
          type: "route",
          label: formatRouteConnectionLabel(route),
        }));

      const title = uniqueTitleByNodeId.get(node.id) ?? node.name;
      return {
        type: "location",
        title,
        summary: node.summary,
        content: buildLocationContent(node),
        lore: buildLocationLore(node, outgoingOrBidirectional, nodesById),
        labels: [
          "point-crawl",
          "point-crawl-location",
          `role:${node.structuralRole ?? node.role}`,
          ...(node.traits ?? []).map((trait) => `trait:${trait}`),
          ...(crawl.scale
            ? [crawl.scale.toLowerCase().replace(/\s+/g, "-")]
            : []),
        ],
        status,
        relationships: routeRelationships,
        sourceNodeId: node.id,
      };
    },
  );

  const filteredCrawl = filterPointCrawl(
    crawl,
    selectedSet,
    selectedNodes,
    activeRoutes,
  );
  const overview = overviewText(crawl, filteredCrawl, options.shown);
  let masterTitle = overview.title.trim() || "Point Crawl Network";
  if (usedTitles.has(masterTitle.toLowerCase())) {
    masterTitle = `${masterTitle} (Point Crawl Overview)`;
  }

  const masterNoteDraft: PointCrawlBatchSaveDraft = {
    type: "note",
    kind: "point-crawl",
    title: masterTitle,
    summary: overview.summary,
    content: overview.content,
    lore: overview.lore,
    labels: overview.labels,
    status,
    relationships: locationDrafts.map((loc, idx) => ({
      title: loc.title,
      type: "contains",
      label: `${selectedNodes[idx] ? pointCrawlNodeRoleLabel(selectedNodes[idx]) : "Location"} (#${idx + 1})`,
    })),
    ...(options.mapImageDataUrl
      ? { mapImageDataUrl: options.mapImageDataUrl }
      : {}),
  };

  return [...locationDrafts, masterNoteDraft];
}

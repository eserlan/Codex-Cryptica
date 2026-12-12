import {
  atomicWriteSource,
  STABLE_JSON_SOURCE,
} from "./staged-script-source.js";
import { RECONCILE_SHAPE_SOURCE } from "./staged-reconcile-shape.js";
import { RECONCILE_SECTIONS_SOURCE } from "./staged-reconcile-sections.js";
import { RECONCILE_SHARED_IDS_SOURCE } from "./staged-reconcile-shared-ids.js";
import { RECONCILE_COVERAGE_SOURCE } from "./staged-reconcile-coverage.js";
import { RECONCILE_PROGRESS_SOURCE } from "./staged-reconcile-progress.js";
import type { ReconcileManifestsResult } from "./checkpoint-manifest.js";

/**
 * Pure JavaScript, no dependencies, matching STAGED_ASSEMBLE_FUNCTION and
 * STAGED_CHECK_FUNCTION. Reconciles partial Stage 1a checkpoint manifests into
 * one valid adventure-checkpoint/v1 manifest without silently guessing.
 */
export const STAGED_RECONCILE_FUNCTION = `${STABLE_JSON_SOURCE}

function reconcileManifests(parts) {
  const collections = new Set(["locations", "actors", "factions", "scenes", "encounters", "clues", "rumours", "items", "secrets", "endings", "unresolved"]);
  const allowedTopKeys = new Set(["kind", "manifestVersion", "status", "metadata", "source", "sections", "sharedIds", "completed", "pending", "gaps"]);
  const requiredMeta = ["formatVersion", "id", "title", "version", "premise", "source"];
  const allowedMeta = new Set(requiredMeta.concat(["description", "system", "extensions"]));
  const allowedSourceKeys = new Set(["fileName", "pageCount", "unreadable"]);
  const allowedSectionKeys = new Set(["key", "title", "pages", "anchor", "idPrefix", "chunkFile", "owns", "expectedCounts"]);
  const allowedPageRangeKeys = new Set(["from", "to"]);
  const allowedOwnsKeys = new Set(["id", "collection", "page", "anchor"]);
  const allowedSharedKeys = new Set(["id", "collection", "owner"]);
  const allowedUnreadableRangeKeys = new Set(["from", "to", "note"]);
  const allowedUnreadableAnchorKeys = new Set(["anchor", "note"]);
  const allowedCompletedKeys = new Set(["section", "file", "counts"]);
  const allowedPendingKeys = new Set(["id", "referencedBy", "expectedIn"]);
  const allowedGapKeys = new Set(["section", "pages", "anchor", "note"]);
  const arrayFields = ["sections", "sharedIds", "completed", "pending", "gaps"];
  const errors = [];
  const add = (message) => errors.push(message);
  const quoted = (value) => JSON.stringify(String(value));
  const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const formatRange = (from, to) => (to > from ? from + "-" + to : String(from));
  const checkAllowedKeys = (obj, allowed, context) => {
    for (const key of Object.keys(obj)) {
      if (!allowed.has(key)) add(context + ": unsupported field " + quoted(key));
    }
  };
  const fail = () => ({ ok: false, manifest: null, errors });

  if (!Array.isArray(parts) || parts.length === 0) {
    add("no part manifests supplied; provide at least one checkpoint manifest");
    return fail();
  }

${RECONCILE_SHAPE_SOURCE}

  if (!validatePartShapes()) return fail();

  const first = parts[0];
  const firstMetaJson = stableJson(first.metadata);
  const firstFileName = first.source.fileName;
  const firstPageCount = first.source.pageCount;
  const isPaginated = typeof firstPageCount === "number";

  function validatePartAgreement() {
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const label = "part " + (i + 1);
      if (stableJson(part.metadata) !== firstMetaJson) add(label + ": metadata differs from part 1");
      if (part.source.fileName !== firstFileName) {
        add(label + ": source.fileName " + quoted(part.source.fileName) + " differs from part 1 (" + quoted(firstFileName) + ")");
      }
      if (part.source.pageCount !== firstPageCount) {
        add(label + ": source.pageCount " + quoted(part.source.pageCount) + " differs from part 1 (" + quoted(firstPageCount) + ")");
      }
    }
  }
  validatePartAgreement();

${RECONCILE_SECTIONS_SOURCE}

  const { sectionKeys, ownedIds, allSections } = collectSections();

${RECONCILE_SHARED_IDS_SOURCE}

  const mergedSharedIds = mergeSharedIds();

${RECONCILE_COVERAGE_SOURCE}

  validateCoverage();

${RECONCILE_PROGRESS_SOURCE}

  validateProgress();

  if (errors.length > 0) return fail();

  const dedupe = (lists) => {
    const seen = new Set();
    const out = [];
    for (const list of lists) {
      for (const item of list) {
        const key = stableJson(item);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(clone(item));
        }
      }
    }
    return out;
  };

  const mergedSections = (
    isPaginated
      ? allSections.slice().sort((a, b) => a.section.pages.from - b.section.pages.from || a.section.pages.to - b.section.pages.to || a.partIndex - b.partIndex)
      : allSections
  ).map((entry) => clone(entry.section));

  const mergedUnreadable = dedupe(parts.map((part) => part.source.unreadable));
  if (isPaginated) {
    mergedUnreadable.sort((a, b) => (a.from ?? 0) - (b.from ?? 0) || (a.to ?? 0) - (b.to ?? 0));
  }

  return {
    ok: true,
    manifest: {
      kind: "codex-cryptica.adventure-checkpoint",
      manifestVersion: 1,
      status: "partial",
      metadata: clone(first.metadata),
      source: {
        fileName: firstFileName,
        pageCount: firstPageCount,
        unreadable: mergedUnreadable,
      },
      sections: mergedSections,
      sharedIds: mergedSharedIds,
      completed: dedupe(parts.map((part) => part.completed)),
      pending: dedupe(parts.map((part) => part.pending)),
      gaps: dedupe(parts.map((part) => part.gaps)),
    },
    errors: [],
  };
}`;

export const STAGED_RECONCILE_SCRIPT = `// reconcile.js: node reconcile.js part-01.json part-02.json [part-03.json ...]
// Writes manifest.json only after every part inventory and consistency check succeeds.
${STAGED_RECONCILE_FUNCTION}

const fs = require("fs");
const path = require("path");
const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: node reconcile.js part-01.json [part-02.json ...]");
  process.exit(1);
}
const parts = files.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
const { ok, manifest, errors } = reconcileManifests(parts);
if (!ok) {
  console.error(errors.join("\\n"));
  process.exit(1);
}
${atomicWriteSource("manifest.json", "manifest", `  console.log("Wrote " + output + " (" + manifest.sections.length + " section(s) from " + parts.length + " part(s)).");`)}`;

type ReconcileFn = (parts: readonly unknown[]) => ReconcileManifestsResult;

let cachedReconcile: ReconcileFn | undefined;

/**
 * Reconcile multiple partial Stage 1a checkpoint manifests into a single
 * checkpoint manifest using the exact dependency-free function in
 * `STAGED_RECONCILE_FUNCTION`.
 */
export function reconcileManifests(
  parts: readonly unknown[],
): ReconcileManifestsResult {
  if (!cachedReconcile) {
    cachedReconcile = new Function(
      `${STAGED_RECONCILE_FUNCTION}; return reconcileManifests;`,
    )() as ReconcileFn;
  }
  return cachedReconcile(parts);
}

import type { ReconcileManifestsResult } from "./checkpoint-manifest.js";

/**
 * Pure JavaScript, no dependencies, matching STAGED_ASSEMBLE_FUNCTION and
 * STAGED_CHECK_FUNCTION. Reconciles partial Stage 1a checkpoint manifests into
 * one valid adventure-checkpoint/v1 manifest without silently guessing.
 */
export const STAGED_RECONCILE_FUNCTION = `function stableJson(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry !== null && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
      : entry,
  );
}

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

  let coreShapeValid = true;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const label = "part " + (i + 1);
    if (!isObject(part)) {
      add(label + ": must be a JSON object");
      coreShapeValid = false;
      continue;
    }
    if (part.kind !== "codex-cryptica.adventure-checkpoint" || part.manifestVersion !== 1) {
      add(label + ': invalid manifest; expected kind "codex-cryptica.adventure-checkpoint" and manifestVersion 1');
      coreShapeValid = false;
      continue;
    }
    checkAllowedKeys(part, allowedTopKeys, label);
    if (part.status !== "partial") {
      add(label + ': status must be "partial" for Stage 1a part manifests (got ' + quoted(part.status) + ")");
    }
    if (!isObject(part.metadata)) {
      add(label + ": metadata must be an object");
      coreShapeValid = false;
    } else {
      for (const key of requiredMeta) {
        if (part.metadata[key] === undefined) add(label + ": metadata is missing " + key);
      }
      checkAllowedKeys(part.metadata, allowedMeta, label + " metadata");
      if (part.metadata.formatVersion !== undefined && typeof part.metadata.formatVersion !== "string") {
        add(label + ": metadata.formatVersion must be a string");
      }
      if (part.metadata.id !== undefined && typeof part.metadata.id !== "string") {
        add(label + ": metadata.id must be a string");
      }
      if (part.metadata.title !== undefined && typeof part.metadata.title !== "string") {
        add(label + ": metadata.title must be a string");
      }
      if (part.metadata.version !== undefined && typeof part.metadata.version !== "string") {
        add(label + ": metadata.version must be a string");
      }
      if (part.metadata.premise !== undefined && !isObject(part.metadata.premise)) {
        add(label + ": metadata.premise must be an object");
      }
      if (part.metadata.source !== undefined && !isObject(part.metadata.source)) {
        add(label + ": metadata.source must be an object");
      }
      if (part.metadata.description !== undefined && typeof part.metadata.description !== "string") {
        add(label + ": metadata.description must be a string");
      }
      if (part.metadata.extensions !== undefined && !isObject(part.metadata.extensions)) {
        add(label + ": metadata.extensions must be an object");
      }
    }
    if (!isObject(part.source)) {
      add(label + ": source must be an object");
      coreShapeValid = false;
    } else {
      checkAllowedKeys(part.source, allowedSourceKeys, label + " source");
      if (typeof part.source.fileName !== "string") add(label + ": source.fileName must be a string");
      if (part.source.pageCount !== null && (!Number.isInteger(part.source.pageCount) || part.source.pageCount < 1)) {
        add(label + ": source.pageCount must be a positive integer or null");
        coreShapeValid = false;
      }
      if (!Array.isArray(part.source.unreadable)) {
        add(label + ": source.unreadable must be an array");
        coreShapeValid = false;
      }
    }
    for (const field of arrayFields) {
      if (!Array.isArray(part[field])) {
        add(label + ": " + field + " must be an array");
        coreShapeValid = false;
      }
    }
  }

  if (!coreShapeValid) return fail();

  const first = parts[0];
  const firstMetaJson = stableJson(first.metadata);
  const firstFileName = first.source.fileName;
  const firstPageCount = first.source.pageCount;
  const isPaginated = typeof firstPageCount === "number";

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

  const sectionKeys = new Map();
  const chunkFiles = new Map();
  const ownedIds = new Map();
  const allSections = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const label = "part " + (i + 1);
    for (let sIdx = 0; sIdx < part.sections.length; sIdx++) {
      const section = part.sections[sIdx];
      if (!isObject(section)) {
        add(label + " section " + (sIdx + 1) + ": must be an object");
        continue;
      }
      const sLabel = typeof section.key === "string" && section.key.length > 0 ? quoted(section.key) : String(sIdx + 1);
      checkAllowedKeys(section, allowedSectionKeys, label + " section " + sLabel);
      if (typeof section.key !== "string" || section.key.length === 0) {
        add(label + " section " + (sIdx + 1) + ": missing non-empty key");
      } else if (sectionKeys.has(section.key)) {
        add("duplicate section key " + quoted(section.key) + " in " + label + " (already in part " + (sectionKeys.get(section.key) + 1) + ")");
      } else {
        sectionKeys.set(section.key, i);
      }

      if (typeof section.title !== "string") add(label + " section " + sLabel + ": title must be a string");
      if (typeof section.idPrefix !== "string") add(label + " section " + sLabel + ": idPrefix must be a string");
      if (typeof section.chunkFile !== "string" || section.chunkFile.length === 0) {
        add(label + " section " + sLabel + ": missing non-empty chunkFile");
      } else if (chunkFiles.has(section.chunkFile)) {
        add("duplicate chunkFile " + quoted(section.chunkFile) + " in " + label + " (already in part " + (chunkFiles.get(section.chunkFile) + 1) + ")");
      } else {
        chunkFiles.set(section.chunkFile, i);
      }

      const hasPages = section.pages !== undefined;
      const hasAnchor = section.anchor !== undefined;
      if (hasPages && hasAnchor) {
        add(label + " section " + sLabel + ": must have pages or anchor, not both");
      } else if (isPaginated) {
        if (!hasPages) {
          add(label + " section " + sLabel + ": missing pages for a paginated source");
        } else if (!isObject(section.pages)) {
          add(label + " section " + sLabel + ": pages must have integer from and to");
        } else {
          checkAllowedKeys(section.pages, allowedPageRangeKeys, label + " section " + sLabel + " pages");
          if (!Number.isInteger(section.pages.from) || !Number.isInteger(section.pages.to)) {
            add(label + " section " + sLabel + ": pages must have integer from and to");
          }
        }
      } else if (!hasAnchor || typeof section.anchor !== "string" || section.anchor.length === 0) {
        add(label + " section " + sLabel + ": unpaginated section requires a non-empty anchor");
      }

      const actualCounts = {};
      if (!Array.isArray(section.owns)) {
        add(label + " section " + sLabel + ": owns must be an array");
      } else {
        for (let oIdx = 0; oIdx < section.owns.length; oIdx++) {
          const entry = section.owns[oIdx];
          if (!isObject(entry)) {
            add(label + " section " + sLabel + " owns[" + oIdx + "]: must be an object");
            continue;
          }
          const entryLabel = label + " section " + sLabel + " owned id " + quoted(entry.id || oIdx);
          checkAllowedKeys(entry, allowedOwnsKeys, entryLabel);
          if (typeof entry.id !== "string" || entry.id.length === 0) {
            add(label + " section " + sLabel + " owns[" + oIdx + "]: missing non-empty id");
          } else if (ownedIds.has(entry.id)) {
            const prev = ownedIds.get(entry.id);
            add("duplicate owned id " + quoted(entry.id) + " in " + label + " section " + sLabel + " (already owned by section " + quoted(prev.sectionKey) + " in part " + (prev.partIndex + 1) + ")");
          } else if (typeof section.key === "string" && section.key.length > 0) {
            ownedIds.set(entry.id, { sectionKey: section.key, partIndex: i, collection: entry.collection });
          }

          if (typeof entry.collection !== "string" || !collections.has(entry.collection)) {
            add(entryLabel + ": invalid collection " + quoted(entry.collection));
          } else {
            actualCounts[entry.collection] = (actualCounts[entry.collection] || 0) + 1;
          }

          const hasPage = entry.page !== undefined;
          const hasEntryAnchor = entry.anchor !== undefined;
          if (hasPage && hasEntryAnchor) {
            add(entryLabel + ": must have page or anchor, not both");
          } else if (isPaginated) {
            if (isObject(section.pages) && Number.isInteger(section.pages.from) && Number.isInteger(section.pages.to)) {
              if (!Number.isInteger(entry.page) || entry.page < section.pages.from || entry.page > section.pages.to) {
                add("owned id " + quoted(entry.id) + " in section " + sLabel + " has page " + quoted(entry.page) + " outside section range " + section.pages.from + "-" + section.pages.to);
              }
            } else if (!Number.isInteger(entry.page) || entry.page < 1) {
              add(entryLabel + ": page must be a positive integer");
            }
          } else if (!hasEntryAnchor || typeof entry.anchor !== "string" || entry.anchor.length === 0) {
            add("owned id " + quoted(entry.id || oIdx) + " in unpaginated section " + sLabel + " requires a non-empty anchor");
          }
        }
      }

      if (!isObject(section.expectedCounts)) {
        add(label + " section " + sLabel + ": expectedCounts must be an object");
      } else {
        for (const [col, count] of Object.entries(section.expectedCounts)) {
          if (!collections.has(col) || !Number.isInteger(count) || count < 0) {
            add(label + " section " + sLabel + ": invalid expectedCounts entry " + quoted(col));
          }
        }
        if (Array.isArray(section.owns)) {
          for (const col of collections) {
            const actual = actualCounts[col] || 0;
            const expected = section.expectedCounts[col] === undefined ? 0 : section.expectedCounts[col];
            if (Number.isInteger(expected) && expected >= 0 && actual !== expected) {
              add(label + " section " + sLabel + ": expectedCounts." + col + " is " + expected + ", but owns has " + actual + " " + col + " entry(s)");
            }
          }
        }
      }

      allSections.push({ section, partIndex: i });
    }
  }

  const sharedById = new Map();
  const mergedSharedIds = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const label = "part " + (i + 1);
    for (let idx = 0; idx < part.sharedIds.length; idx++) {
      const shared = part.sharedIds[idx];
      if (!isObject(shared)) {
        add(label + " sharedIds[" + idx + "]: must be an object");
        continue;
      }
      checkAllowedKeys(shared, allowedSharedKeys, label + " sharedIds[" + idx + "]");
      if (typeof shared.id !== "string" || shared.id.length === 0) {
        add(label + " sharedIds[" + idx + "]: missing non-empty id");
        continue;
      }
      if (typeof shared.collection !== "string" || !collections.has(shared.collection)) {
        add(label + " shared id " + quoted(shared.id) + ": invalid collection " + quoted(shared.collection));
      }
      if (typeof shared.owner !== "string" || shared.owner.length === 0) {
        add(label + " shared id " + quoted(shared.id) + ": missing non-empty owner");
        continue;
      }
      const prev = sharedById.get(shared.id);
      if (prev) {
        if (prev.entry.owner !== shared.owner) {
          add("conflicting sharedIds entry for " + quoted(shared.id) + " in " + label + ": owner " + quoted(shared.owner) + " conflicts with owner " + quoted(prev.entry.owner) + " in part " + (prev.partIndex + 1));
        } else if (prev.entry.collection !== shared.collection) {
          add("conflicting sharedIds entry for " + quoted(shared.id) + " in " + label + ": collection " + quoted(shared.collection) + " conflicts with collection " + quoted(prev.entry.collection) + " in part " + (prev.partIndex + 1));
        }
        continue;
      }
      sharedById.set(shared.id, { entry: shared, partIndex: i });
      mergedSharedIds.push(clone(shared));
    }
  }
  for (const { entry: shared } of sharedById.values()) {
    if (!sectionKeys.has(shared.owner)) {
      add("shared id " + quoted(shared.id) + " references unknown owner section " + quoted(shared.owner));
      continue;
    }
    const owned = ownedIds.get(shared.id);
    if (!owned || owned.sectionKey !== shared.owner) {
      add("shared id " + quoted(shared.id) + " names owner " + quoted(shared.owner) + ", which does not own it (owned by " + quoted(owned ? owned.sectionKey : "nobody") + ")");
    } else if (owned.collection !== shared.collection) {
      add("shared id " + quoted(shared.id) + " has collection " + quoted(shared.collection) + ", but owner section " + quoted(shared.owner) + " owns it in " + quoted(owned.collection));
    }
  }

  const seenUnreadable = new Set();
  const validCoverageRanges = [];
  for (let i = 0; i < parts.length; i++) {
    const label = "part " + (i + 1);
    const unreadable = parts[i].source.unreadable;
    for (let idx = 0; idx < unreadable.length; idx++) {
      const range = unreadable[idx];
      if (!isObject(range)) {
        add(label + " unreadable[" + idx + "]: must be an object");
        continue;
      }
      if (range.note !== undefined && typeof range.note !== "string") {
        add(label + " unreadable[" + idx + "]: note must be a string");
      }
      const hasRange = range.from !== undefined || range.to !== undefined;
      const hasAnchor = range.anchor !== undefined;
      if (hasRange && hasAnchor) {
        add(label + " unreadable[" + idx + "]: must have from/to or anchor, not both");
      } else if (hasRange) {
        checkAllowedKeys(range, allowedUnreadableRangeKeys, label + " unreadable[" + idx + "]");
        if (!isPaginated) {
          add(label + " unreadable[" + idx + "]: page range is invalid on an unpaginated source");
        } else if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 1 || range.to < range.from || range.to > firstPageCount) {
          add(label + " unreadable range " + (idx + 1) + " (" + range.from + "-" + range.to + ") is outside 1.." + firstPageCount + " or reversed");
        } else {
          const rangeKey = stableJson(range);
          if (!seenUnreadable.has(rangeKey)) {
            seenUnreadable.add(rangeKey);
            validCoverageRanges.push({
              from: range.from,
              to: range.to,
              kind: "unreadable",
              partIndex: i,
              label: "unreadable range (part " + (i + 1) + ", pages " + formatRange(range.from, range.to) + ")",
            });
          }
        }
      } else {
        checkAllowedKeys(range, allowedUnreadableAnchorKeys, label + " unreadable[" + idx + "]");
        if (typeof range.anchor !== "string" || range.anchor.length === 0) {
          add(label + " unreadable[" + idx + "]: must have from/to or a non-empty anchor");
        }
      }
    }
  }

  if (isPaginated) {
    const pageCount = firstPageCount;
    for (const { section, partIndex } of allSections) {
      if (!isObject(section.pages) || !Number.isInteger(section.pages.from) || !Number.isInteger(section.pages.to)) continue;
      const { from, to } = section.pages;
      if (from < 1 || to < from || to > pageCount) {
        add("section " + quoted(section.key) + " in part " + (partIndex + 1) + " has page range " + from + "-" + to + " outside 1.." + pageCount + " or reversed");
      } else {
        validCoverageRanges.push({
          from,
          to,
          kind: "section",
          partIndex,
          label: "section " + quoted(section.key) + " (part " + (partIndex + 1) + ", pages " + formatRange(from, to) + ")",
        });
      }
    }

    validCoverageRanges.sort((a, b) => a.from - b.from || a.to - b.to || (a.kind === b.kind ? a.partIndex - b.partIndex : a.kind === "section" ? -1 : 1));
    if (validCoverageRanges.length > 1) {
      let maxPrev = validCoverageRanges[0];
      for (let i = 1; i < validCoverageRanges.length; i++) {
        const curr = validCoverageRanges[i];
        if (curr.from <= maxPrev.to) {
          add("overlapping page range: " + maxPrev.label + " overlaps " + curr.label);
        }
        if (curr.to > maxPrev.to) maxPrev = curr;
      }
    }

    let nextPage = 1;
    for (const range of validCoverageRanges) {
      if (range.from > nextPage) {
        add("uncovered page gap: pages " + formatRange(nextPage, range.from - 1) + " are not covered by any section or source.unreadable");
      }
      nextPage = Math.max(nextPage, range.to + 1);
    }
    if (nextPage <= pageCount) {
      add("uncovered page gap: pages " + formatRange(nextPage, pageCount) + " are not covered by any section or source.unreadable");
    }
  }

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const label = "part " + (i + 1);
    for (let idx = 0; idx < part.completed.length; idx++) {
      const item = part.completed[idx];
      if (!isObject(item) || typeof item.section !== "string" || item.section.length === 0 || typeof item.file !== "string" || item.file.length === 0 || !isObject(item.counts)) {
        add(label + " completed[" + idx + "]: must have section, file and counts");
      } else {
        checkAllowedKeys(item, allowedCompletedKeys, label + " completed[" + idx + "]");
        for (const [col, count] of Object.entries(item.counts)) {
          if (!collections.has(col) || !Number.isInteger(count) || count < 0) {
            add(label + " completed[" + idx + "]: invalid counts entry " + quoted(col));
          }
        }
      }
    }
    for (let idx = 0; idx < part.pending.length; idx++) {
      const item = part.pending[idx];
      if (!isObject(item) || typeof item.id !== "string" || item.id.length === 0 || typeof item.referencedBy !== "string" || item.referencedBy.length === 0 || typeof item.expectedIn !== "string" || item.expectedIn.length === 0) {
        add(label + " pending[" + idx + "]: must have id, referencedBy and expectedIn");
      } else {
        checkAllowedKeys(item, allowedPendingKeys, label + " pending[" + idx + "]");
      }
    }
    for (let idx = 0; idx < part.gaps.length; idx++) {
      const item = part.gaps[idx];
      if (!isObject(item) || typeof item.note !== "string") {
        add(label + " gaps[" + idx + "]: must have a note string");
      } else {
        checkAllowedKeys(item, allowedGapKeys, label + " gaps[" + idx + "]");
        if (item.section !== undefined && (typeof item.section !== "string" || item.section.length === 0)) {
          add(label + " gaps[" + idx + "]: section must be a non-empty string");
        }
        if (item.anchor !== undefined && (typeof item.anchor !== "string" || item.anchor.length === 0)) {
          add(label + " gaps[" + idx + "]: anchor must be a non-empty string");
        }
        if (item.pages !== undefined) {
          if (!isObject(item.pages)) {
            add(label + " gaps[" + idx + "]: pages must have integer from and to");
          } else {
            checkAllowedKeys(item.pages, allowedPageRangeKeys, label + " gaps[" + idx + "] pages");
            if (!Number.isInteger(item.pages.from) || !Number.isInteger(item.pages.to) || item.pages.from < 1 || item.pages.to < item.pages.from || (isPaginated && item.pages.to > firstPageCount)) {
              add(label + " gaps[" + idx + "]: invalid page range");
            }
          }
        }
      }
    }
  }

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
const output = path.resolve("manifest.json");
const temporary = path.join(path.dirname(output), "." + path.basename(output) + "." + process.pid + "." + Date.now() + ".tmp");
try {
  fs.writeFileSync(temporary, JSON.stringify(manifest, null, 2) + "\\n", { flag: "wx" });
  fs.renameSync(temporary, output);
  console.log("Wrote " + output + " (" + manifest.sections.length + " section(s) from " + parts.length + " part(s)).");
} catch (error) {
  try { fs.unlinkSync(temporary); } catch { /* Nothing to clean up. */ }
  throw error;
}`;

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

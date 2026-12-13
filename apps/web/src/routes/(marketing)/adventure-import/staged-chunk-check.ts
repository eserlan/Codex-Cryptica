import { STABLE_JSON_SOURCE } from "./staged-script-source.js";
/**
 * Pure JavaScript, no dependencies, like the assemble function. It checks the
 * real chunk files against the checkpoint manifest and never trusts a delta.
 */
export const STAGED_CHECK_FUNCTION = `${STABLE_JSON_SOURCE}

function checkStagedChunks(manifest, chunks) {
  const names = ["locations", "actors", "factions", "scenes", "encounters", "clues", "rumours", "items", "secrets", "endings", "unresolved"];
  const required = ["formatVersion", "id", "title", "version", "premise", "source"];
  const optional = ["description", "system", "extensions"];
  const problems = [];
  const add = (kind, message) => problems.push({ kind, message });
  const quoted = (value) => JSON.stringify(String(value));
  const result = () => ({ ok: problems.length === 0, problems });
  if (!manifest || manifest.kind !== "codex-cryptica.adventure-checkpoint" || manifest.manifestVersion !== 1) {
    add("invalid-manifest", 'The manifest needs kind "codex-cryptica.adventure-checkpoint" and manifestVersion 1.');
    return result();
  }
  const metadata = manifest.metadata || {};
  const sections = manifest.sections || [];
  for (const key of required) {
    if (metadata[key] === undefined) add("metadata-missing", "manifest metadata is missing " + key);
  }

  checkOwnership();

  const byFile = indexChunks();

  const defined = new Set();
  for (const section of sections) {
    const json = byFile.get(section.chunkFile);
    if (!json) {
      add("missing-chunk", quoted(section.key) + ": " + quoted(section.chunkFile) + " was not supplied");
      continue;
    }
    checkChunkMetadata(section, json);
    checkChunkEntries(section, json);

    checkOwnedPages(section);
  }

  checkPageCoverage();

  for (const entry of manifest.pending || []) {
    if (!defined.has(entry.id)) add("pending-reference", "pending id " + quoted(entry.id) + " (from " + quoted(entry.referencedBy) + ", expected in " + quoted(entry.expectedIn) + ") is not defined by any supplied chunk");
  }
  function checkOwnership() {
    const owner = new Map();
    for (const section of sections) {
      for (const entry of section.owns || []) {
        if (owner.has(entry.id) && owner.get(entry.id) !== section.key) {
          add("duplicate-owner", "id " + quoted(entry.id) + " is owned by both " + quoted(owner.get(entry.id)) + " and " + quoted(section.key));
        } else {
          owner.set(entry.id, section.key);
        }
      }
    }
    for (const shared of manifest.sharedIds || []) {
      if (owner.get(shared.id) !== shared.owner) {
        add("duplicate-owner", "shared id " + quoted(shared.id) + " says owner " + quoted(shared.owner) + " but sections own it as " + quoted(owner.get(shared.id) || "nobody"));
      }
    }
  }

  function indexChunks() {
    const known = new Set(sections.map((section) => section.chunkFile));
    const byFile = new Map();
    for (const chunk of chunks) {
      if (!known.has(chunk.file)) add("unknown-chunk", quoted(chunk.file) + " matches no section in the manifest");
      else byFile.set(chunk.file, chunk.json);
      if (chunk.json && ("kind" in chunk.json || "manifestVersion" in chunk.json)) {
        add("manifest-in-chunk", quoted(chunk.file) + " has a kind or manifestVersion property; it looks like a manifest");
      }
    }
    return byFile;
  }

  function checkChunkMetadata(section, json) {
    for (const key of required.concat(optional)) {
      if (metadata[key] === undefined) {
        if (optional.includes(key) && json[key] !== undefined) {
          add("metadata-mismatch", quoted(section.chunkFile) + ": " + key + " is not in the manifest metadata");
        }
      } else if (json[key] === undefined) {
        add("metadata-missing", quoted(section.chunkFile) + ": " + key + " is missing");
      } else if (stableJson(json[key]) !== stableJson(metadata[key])) {
        add("metadata-mismatch", quoted(section.chunkFile) + ": " + key + " differs from the manifest");
      }
    }
  }

  function checkChunkEntries(section, json) {
    const owned = new Set((section.owns || []).map((entry) => entry.id));
    const present = new Set();
    for (const name of names) {
      if (name === "unresolved") continue;
      const entries = json[name] || [];
      for (const entry of entries) {
        present.add(entry.id);
        defined.add(entry.id);
        if (!owned.has(entry.id)) add("unowned-definition", quoted(section.chunkFile) + " defines " + quoted(entry.id) + ", which " + quoted(section.key) + " does not own");
      }
      const expected = (section.expectedCounts || {})[name] || 0;
      if (entries.length !== expected) {
        add("count-mismatch", quoted(section.chunkFile) + ": " + name + " has " + entries.length + ", expected " + expected);
      }
    }
    for (const id of owned) {
      if (!present.has(id)) add("missing-id", quoted(section.chunkFile) + " is missing owned id " + quoted(id));
    }
  }

  function checkOwnedPages(section) {
    if (typeof (manifest.source || {}).pageCount === "number") {
      const sectionRange = section.pages;
      if (!sectionRange) {
        add("missing-section-pages", "section " + quoted(section.key) + " has no page range for a paginated source");
      }
      for (const entry of section.owns || []) {
        if (!sectionRange || !Number.isInteger(entry.page) || entry.page < sectionRange.from || entry.page > sectionRange.to) {
          add("owned-page-out-of-section", "owned id " + quoted(entry.id) + " has page " + quoted(entry.page) + " outside " + quoted(section.key) + "'s section range");
        }
      }
    }
  }

  function checkPageCoverage() {
    if (typeof (manifest.source || {}).pageCount === "number") {
      const pageCount = manifest.source.pageCount;
      const ranges = [];
      const addRange = (range, label) => {
        if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 1 || range.to < range.from || range.to > pageCount) {
          add("invalid-page-range", label + " has a range outside 1..pageCount (" + pageCount + ") or with reversed endpoints");
          return;
        }
        ranges.push({ from: range.from, to: range.to });
      };
      for (const section of sections) if (section.pages) addRange(section.pages, "section " + quoted(section.key));
      for (const [index, range] of (manifest.source.unreadable || []).entries()) {
        if (range.from !== undefined) addRange(range, "unreadable range " + (index + 1));
      }
      ranges.sort((a, b) => a.from - b.from || a.to - b.to);
      let nextPage = 1;
      for (const range of ranges) {
        if (range.from > nextPage) {
          const end = range.from - 1;
          add("uncovered-range", "pages " + nextPage + (end > nextPage ? "-" + end : "") + " are in no section and not listed as unreadable");
        }
        nextPage = Math.max(nextPage, range.to + 1);
      }
      if (nextPage <= pageCount) {
        add("uncovered-range", "pages " + nextPage + (pageCount > nextPage ? "-" + pageCount : "") + " are in no section and not listed as unreadable");
      }
    }
  }

  return result();
}`;

export const STAGED_CHECK_SCRIPT = `// check.js: node check.js manifest.json chunk-01.json chunk-02.json
// Reads the files and reports problems. It writes no files.
${STAGED_CHECK_FUNCTION}

const fs = require("fs");
const path = require("path");
const [manifestFile, ...chunkFiles] = process.argv.slice(2);
if (!manifestFile) {
  console.error("Usage: node check.js manifest.json chunk-01.json [chunk-02.json ...]");
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const chunks = chunkFiles.map((file) => ({ file: path.basename(file), json: JSON.parse(fs.readFileSync(file, "utf8")) }));
const { ok, problems } = checkStagedChunks(manifest, chunks);
for (const problem of problems) console.error(problem.kind + ": " + problem.message);
if (!ok) process.exit(1);
console.log("Checkpoint check passed: " + chunks.length + " chunk file(s).");`;

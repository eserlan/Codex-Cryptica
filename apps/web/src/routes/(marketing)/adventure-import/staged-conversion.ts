/**
 * Staged conversion for long adventures (#4896).
 *
 * Conversion uses the user's chosen assistant (hosted or local). Codex
 * Cryptica does not handle the source during conversion and adds no schema
 * requirement: each stage follows the canonical Adventure JSON v1 rules.
 */

import { CANONICAL_ORIGIN } from "./canonical-origin.js";

export const STAGED_ANCHOR = "long-adventures";

export const AUTOMATIC_STAGING_RULES = `Automatic staging when the full conversion will not fit:
1. Inventory mode: before generating JSON, inspect the source and make a numbered inventory of all visible sections and their source ranges. For paginated sources, record physical page ranges and flag unreadable or unseen pages separately. For sources without pagination, use headings, anchors or another stable source range; never invent page numbers. Split dense sections into small, non-overlapping chunks. If a page or source range has two sections, say which part each chunk owns. List every expected source-supported entry by collection with its name and planned ID, and mark the section that defines it. Write the exact top-level metadata values in the checkpoint, including the player-safe premise. Reuse them unchanged in every chunk. Assign one ID and defining chunk per shared entity.
2. Convert mode: convert in source order. Each chunk is a separate JSON object with the same top-level metadata and all 11 arrays. Name files chunk-01.json, chunk-02.json, and so on. Define each entry only in its owning chunk. References to other known chunk IDs may remain pending until assembly. Before marking a chunk complete, compare its actual JSON IDs and per-collection counts with the expected IDs and counts for that section in the inventory; list every missing or unexpected ID and any count mismatch, and do not mark the chunk complete while any discrepancy remains unexplained. Record every completed chunk and any omitted material. Never present an unfinished chunk as complete. If a chunk is too large, split it and retry from the start.
3. If you can create files and keep working within the available limits, save the inventory and proceed with the chunks now. Otherwise return the inventory and checkpoint as plain text, with the next chunk's name and source range and the exact instruction "Continue with chunk 01" (use the actual next number). On continuation, use the existing checkpoint and convert only the requested chunk. Deliver one chunk as raw JSON if you cannot create files. Keep progress notes in separate messages or files, never in the JSON. Ask only for a source range or checkpoint you no longer have.
4. Deliver mode. Assemble only after every planned chunk is present, each section's expected IDs and per-collection counts have been compared with its actual chunk JSON, coverage has been checked against the source, and shared metadata and IDs agree. Resolve references against the combined package. If you can run the v1 schema and semantic validator, validate before calling the file ready. Otherwise label the result unvalidated and ask the user to check it in Codex Cryptica. If you cannot assemble reliably, list the saved chunks and point to the assembler at ${CANONICAL_ORIGIN}/adventure-import#${STAGED_ANCHOR}. Never label an inventory, partial chunk set, or truncated reply as the final adventure.`;

export const STAGED_INVENTORY_PROMPT = `Stage 1 of 3: inventory only. Do not convert anything yet. This is Inventory mode.

Read the adventure I attached and list its parts so I can convert it in separate passes. Reply with one checkpoint manifest, as JSON only, in the format at https://codexcryptica.com/schemas/adventure-checkpoint/v1.json. It is a separate checkpoint file, not Adventure JSON. Set "kind" to "codex-cryptica.adventure-checkpoint", "manifestVersion" to 1 and "status" to "partial". Fill in:
1. "metadata": the exact top-level values every chunk will repeat, taken from the source: "formatVersion", "id", "title", "version", "premise" (player-safe background and hook) and "source". Add "description", "system" or "extensions" only when the source supports them.
2. "source": the file name and "pageCount", the total page count you can actually see (null if the source is not paginated; do not invent page numbers). List pages you cannot read or that look scanned, blank or garbled in "unreadable" (or by anchor for unpaginated sources). If printed page numbers differ from file positions, use the position in the file from now on.
3. "sections", in source order. For each: a "key" such as "s01", a short "title", "pages" ({ "from", "to" }) for paginated sources or an "anchor" (heading or source range) otherwise, an "idPrefix" such as "town-", a "chunkFile" such as "chunk-01.json", "owns" and "expectedCounts" (the number of owned entries per collection). Keep each part small enough to convert in one reply (about 10 pages or a similarly small text section); split big chapters. Sections must not overlap: if a page or source range is shared, say which section owns each part of it.
4. In each section's "owns", every expected source-supported entry as { "id", "collection", "page" } (or "anchor" for unpaginated sources) with a short planned id. Every owned id must carry its page or anchor. Include distinct clues, rumours, encounters, items and endings, not only sections or recurring entities. Each entry has one defining section. Do not add entries unsupported by the source.
5. "sharedIds": the main recurring characters, factions and places that appear in more than one section, each with the single id you will use everywhere and the one section ("owner") that describes it in detail and so defines it. Other sections only refer to it.
6. Leave "completed", "pending" and "gaps" as empty arrays.

Do not summarise the story, do not write any Adventure JSON, and do not claim a part is covered unless you can see its source material. If you cannot read the source at all, say so in one sentence instead of guessing from the title.`;

/** Stage 1a prompt for very long sources that must be inventoried in parts (#5043). */
export const STAGED_PART_INVENTORY_PROMPT = `Stage 1a of 3 (very long source): inventory one part only. Do not convert anything yet. This is Inventory mode.

This book is too long to inventory in a single pass. Inventory only the part I give you below and reply with one partial checkpoint manifest, as JSON only, matching ${CANONICAL_ORIGIN}/schemas/adventure-checkpoint/v1.json. It is a separate checkpoint file, not Adventure JSON.

Part range to inventory: [PASTE PAGE RANGE OR CHAPTER/HEADING RANGE, SUCH AS pages 1-80]
Starting section key and chunk file: [E.G. s01 / chunk-01.json for Part 1, or the next unused key/number for Part 2+]
Part 1 metadata (leave blank for Part 1; for Part 2+, paste Part 1's exact "metadata" object): [OPTIONAL PART 1 METADATA JSON]

Set "kind" to "codex-cryptica.adventure-checkpoint", "manifestVersion" to 1 and "status" to "partial". Fill in:
1. "metadata": for Part 1, extract the exact top-level values from the source ("formatVersion", "id", "title", "version", "premise" with player-safe background and hook, and "source", plus "description", "system" or "extensions" only if supported). Part 1 locks this metadata for the entire book. For Part 2 and later parts, copy Part 1's "metadata" object unchanged; never rephrase or reconstruct it.
2. "source": the whole book's "fileName" and "pageCount" (total pages in the full source, or null if unpaginated; never invent page numbers). Repeat the exact same "fileName" and "pageCount" in every part. In "unreadable", list only unreadable, scanned, blank or garbled pages or anchors inside this part's range. Use the page position in the file, not any number printed on the page.
3. "sections": only the sections within this part's range, in source order. Give every section a unique, non-overlapping "key" (continuing from earlier parts, e.g. s01..s08 in Part 1, s09..s16 in Part 2), a distinct "idPrefix" (e.g. "ch1-", "ch2-"), a unique "chunkFile" (e.g. "chunk-01.json"), "pages" ({ "from", "to" }) or "anchor", "owns" and "expectedCounts". Keep each section small enough to convert in one reply (about 10 pages or a small text section); split dense chapters. Sections must never overlap within or across parts.
4. In each section's "owns", list every expected source-supported entry in this part as { "id", "collection", "page" } (or "anchor" for unpaginated sources), keeping every entry's page inside its section range. Each entry has one defining section; never add unsupported entries.
5. "sharedIds": list recurring characters, factions and places appearing in this part that also span other parts, each with { "id", "collection", "owner" }. If a section in this part defines it in detail, set "owner" to that section's key and include it in that section's "owns". If another part defines it and you know that section key, use that canonical "id" and "owner" and omit it from this part's "owns". If you do not yet know the defining section key in another part, record a note in "gaps" for Stage 1b instead of guessing or creating a duplicate owned entry.
6. Leave "completed" and "pending" as empty arrays, and leave "gaps" empty unless recording cross-part notes or missing source text for Stage 1b.

Do not summarise the story, do not write any Adventure JSON, and do not claim pages outside this part are covered. If you cannot read this part's source at all, say so in one sentence instead of guessing from the title.`;

/** Stage 1b prompt for reconciling multiple partial checkpoint manifests (#5043). */
export const STAGED_RECONCILE_INVENTORY_PROMPT = `Stage 1b of 3 (very long source): reconcile part inventories into one checkpoint manifest. Do not convert anything yet. This is Inventory mode.

Below are my partial Stage 1a checkpoint manifests for one adventure. Merge and reconcile them into one single checkpoint manifest, as JSON only, matching ${CANONICAL_ORIGIN}/schemas/adventure-checkpoint/v1.json ("kind": "codex-cryptica.adventure-checkpoint", "manifestVersion": 1, "status": "partial"). Do not write any Adventure JSON.

[PASTE ALL PART MANIFEST JSONS HERE]

Check and reconcile the parts using these rules:
1. Verify that every part has "status": "partial" and identical "metadata", "source.fileName" and "source.pageCount". If any part disagrees or has a different status, stop and report the problem instead of guessing which one is right. Combine and deduplicate "source.unreadable" entries.
2. Order all "sections" in source order (by starting page for paginated sources, or original part order for unpaginated sources). Verify that section "key" values, "idPrefix" values and "chunkFile" names are unique and continuous without overlaps, and that every section's "expectedCounts" matches the collection counts in its "owns" array. Only renumber colliding keys or chunk files if parts overlapped in naming, updating matching "owner" references at the same time.
3. Unify "sharedIds": ensure every recurring character, faction or place has one canonical "id" and one defining "owner" section. Keep that "id" in its "owner" section's "owns" (and "expectedCounts") only, and remove any duplicate ownership from other sections. Every entry in "sharedIds" must name an existing "owner" section key that owns that "id".
4. Check coverage without inventing content: for paginated sources, verify that "sections" and "source.unreadable" cover 1..source.pageCount with no overlaps (between sections or between sections and "source.unreadable") and no silent gaps. If any pages overlap or are missing, or if any part left cross-part questions in "gaps", report the conflict or record the unresolved gap in "gaps". Never invent sections, entries, page numbers or owners to fill a gap.
5. Output "status": "partial", leave "completed" and "pending" as empty arrays unless carrying forward verified entries, and keep unresolved cross-part notes in "gaps".

After fixing any conflicts, run the deterministic check and merge script on your part files: node reconcile.js part-01.json part-02.json ...`;

const STAGED_COMPLETION_DELTA_INSTRUCTIONS = `Then, as a separate message, send a completion delta as JSON:
{
  "section": "[SECTION KEY]",
  "file": "[CHUNK FILE]",
  "counts": { "<collection>": <number of entries> },
  "pending": [{ "id": "<referenced id>", "referencedBy": "<id containing the reference>", "expectedIn": "<owning section key>" }],
  "gaps": [{ "section": "<section key>", "anchor": "<source range>", "note": "<what is missing>" }],
  "status": "complete" or "failed"
}
The counts are the entries actually in the chunk. In "pending", list every id referenced by this chunk but defined in a different section, using the manifest's owning section for "expectedIn". Do not list ids defined in this chunk. Each pending item must include "id", "referencedBy" and "expectedIn". Report unreadable, omitted or unclear source material in "gaps", using "pages" instead of "anchor" for a paginated source, and set status to "failed" if the section is incomplete. The delta is never a regenerated manifest: do not repeat the manifest's metadata, sections or sharedIds.`;

export const STAGED_CHUNK_PROMPT = `Stage 2 of 3: convert one section (Convert mode). Everything you need is in this message, in this order: the complete Adventure JSON v1 conversion prompt (ending with its end-marker line), then the checkpoint manifest JSON, then one section key.

Follow all of the conversion prompt's rules, with these changes for this pass only.

[PASTE THE COMPLETE CONVERSION PROMPT HERE]

[PASTE THE MANIFEST JSON HERE]

Section key: [PASTE ONE SECTION KEY, SUCH AS s02]

- The source adventure is attached; convert only from it, and say so if it is missing.
- Convert only the manifest section with that key, using its pages or anchor. Produce a complete Adventure JSON v1 document that contains only entries from this section, and keep all 11 collection arrays (use [] when empty).
- Copy "metadata" from the manifest unchanged into the top level of the document. Never reconstruct or rephrase it. If the manifest metadata has "extensions", copy them unchanged too.
- Define only the ids listed in this section's "owns". Use the manifest's ids for every reference, including references to ids another section owns. Never invent an entry that belongs to another section, and never invent anything to connect this section to others.
- Add a "sourceRef" to every entry where the source location is known. For paginated sources, add "sourceRef" with the page number (and pageEnd when needed), using the page position in the file, not any number printed on the page. For unpaginated sources, use the supported section or anchor reference; never invent a page number.
- Record anything unreadable, omitted or unclear in "unresolved".
- This pass overrides any automatic staging rule in the conversion prompt. If this section does not fit in one reply, do not start a new inventory: report "failed" in the completion delta below.
- Deliver the chunk as a file named after the manifest's "chunkFile", such as "chunk-02.json". If you cannot create files, make the entire reply the JSON document only: no Markdown fences or commentary.
${STAGED_COMPLETION_DELTA_INSTRUCTIONS}`;

/** Stage 2 instructions for a chat that already has the prompt, manifest and source. */
export const STAGED_SAME_CHAT_PROMPT = `Stage 2 of 3: convert one section in this chat. This is Convert mode.

Before converting, check that this chat contains the complete canonical Adventure JSON v1 conversion prompt (ending with its standalone end-marker line), the checkpoint manifest from Stage 1, and the source pages or text for this section. If any is missing, do not convert; list what is missing and ask me to provide it. "Continue" alone does not count as having that context.

Convert only the manifest section with this key: [PASTE ONE SECTION KEY, SUCH AS s02]. Follow the complete conversion prompt and the Stage 2 rules below. The source adventure is attached; say so if it is missing. Copy the manifest metadata unchanged, define only ids listed in that section's "owns", and keep all 11 collection arrays. Add sourceRef wherever known. Record unreadable, omitted or unclear material in "unresolved". If the section will not fit in one reply, do not start another inventory: report "failed" in the completion delta. Deliver the chunk as the manifest's chunkFile, as JSON only, never putting the delta in the chunk file.

${STAGED_COMPLETION_DELTA_INSTRUCTIONS}`;

/** A complete handoff for a new chat; no earlier conversation is assumed. */
export const STAGED_NEW_CHAT_PROMPT = `Stage 2 of 3: convert one section in a new chat. This is Convert mode. This chat has no earlier context. I will provide these four things in order:
1. The complete Adventure JSON v1 conversion prompt (or ${CANONICAL_ORIGIN}/adventure-import/prompt.txt if you can open it). It must end with its standalone end-marker line.
2. The checkpoint manifest JSON from Stage 1. It is a separate checkpoint file, not Adventure JSON.
3. The source pages or text for this one section.
4. This Stage 2 prompt with the section key below filled in.

Section key: [PASTE ONE SECTION KEY, SUCH AS s02]

Before converting, check that all four items are present and that the complete conversion prompt has its end-marker line. If anything is missing, do not convert; list what is missing and ask me to provide it. "Continue" alone does not count as having that context.

Follow all rules in the complete conversion prompt. Convert only the manifest section with the key above. Copy its metadata unchanged, define only ids listed in that section's "owns", and keep all 11 collection arrays. Add sourceRef wherever known. Record unreadable, omitted or unclear material in "unresolved". If the section will not fit in one reply, do not start another inventory: report "failed" in the completion delta. Deliver the chunk as the manifest's chunkFile, as JSON only, never putting the delta in the chunk file.

${STAGED_COMPLETION_DELTA_INSTRUCTIONS}`;

export const STAGED_COVERAGE_INTRO =
  "Paste the checkpoint manifest with every completion delta merged in, then every chunk JSON file. A completion delta (or a pass saying it is done) does not prove an entry was included: only the chunk JSON does. The check works from the real chunk files. This finds missing sections, ids that were referred to but never defined, and duplicate ids for the same character. For the exact check, run the check script below.";

export const STAGED_COVERAGE_PROMPT = `Stage 3 of 3: check coverage. Do not convert anything new. This is Verify mode.

Below are my checkpoint manifest, with every completion delta merged in, and the JSON file for every chunk. Compare the manifest with the actual JSON in each chunk file. Do not rely on completion deltas or any record of what a pass says it did: they are not proof that an entry exists. For the exact, repeatable check, run the check script on this page: node check.js manifest.json chunk-01.json chunk-02.json (adding all your chunk files). Reply with:
1. A table with one row per manifest section: "converted", "partly converted" (name missing owned ids) or "not converted". Mark a section converted only when every id in its "owns" appears in its chunk JSON and its per-collection counts match "expectedCounts".
2. Every owned id missing from the chunk JSON, every id a chunk defines that its section does not own, and any collection count mismatch.
3. Every id in "pending" that no chunk defines, and which section it is expected in.
4. Any recurring character, faction or place that was given more than one id.
5. Any page range or unpaginated source range that no section covers and that is not listed as unreadable.
6. Any chunk whose top-level metadata differs from the manifest's "metadata".

Do not assume a section is done because it is listed. If a chunk file is missing or vague, mark that section "not converted". Do not write Adventure JSON.

[PASTE THE MANIFEST, THEN EACH CHUNK JSON FILE]`;

/**
 * Pure JavaScript, no dependencies. Shown on the guide and run in tests, so
 * what users copy is what is verified. It merges chunk documents without
 * inventing anything: a conflicting duplicate id is reported, never resolved.
 */
export const STAGED_ASSEMBLE_FUNCTION = `function stableJson(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry !== null && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
      : entry,
  );
}

function assemble(chunks, labels) {
  const names = ["locations", "actors", "factions", "scenes", "encounters", "clues", "rumours", "items", "secrets", "endings", "unresolved"];
  const metadataKeys = ["formatVersion", "id", "title", "version", "description", "premise", "source", "system", "extensions"];
  const first = chunks[0];
  const out = {};
  for (const key of metadataKeys) {
    if (first[key] !== undefined) out[key] = first[key];
  }
  for (const name of names) out[name] = [];
  const errors = [];
  const notices = [];
  const seen = new Map();
  const where = (index) => "chunk " + (index + 1) + (labels && labels[index] ? " (" + labels[index] + ")" : "");
  chunks.forEach((chunk, index) => {
    for (const key of metadataKeys) {
      if (stableJson(chunk[key]) !== stableJson(first[key])) {
        errors.push(where(index) + ": " + key + " differs from " + where(0));
      }
    }
    for (const name of names) {
      for (const entry of chunk[name] || []) {
        const before = seen.get(entry.id);
        const id = JSON.stringify(entry.id);
        if (!before) {
          seen.set(entry.id, { entry, name, index });
          out[name].push(entry);
        } else if (before.name !== name) {
          errors.push(where(index) + ": " + name + " id " + id + " is already used by " + before.name + " in " + where(before.index) + "; each id must be unique across all collections");
        } else if (stableJson(before.entry) !== stableJson(entry)) {
          errors.push(where(index) + ": " + name + " id " + id + " is defined differently from " + where(before.index) + "; the same id must not have two different definitions");
        } else {
          notices.push(where(index) + ": " + name + " id " + id + " is identical to the one in " + where(before.index) + "; merged into one entry");
        }
      }
    }
  });
  return { adventure: out, errors, notices };
}`;

export const STAGED_ASSEMBLE_SCRIPT = `// assemble.js: node assemble.js chunk-01.json chunk-02.json
// Writes adventure.json only after every input and consistency check succeeds.
${STAGED_ASSEMBLE_FUNCTION}

const fs = require("fs");
const path = require("path");
const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: node assemble.js chunk-01.json [chunk-02.json ...]");
  process.exit(1);
}
const chunks = files.map((file) => JSON.parse(fs.readFileSync(file, "utf8")));
const { adventure, errors, notices } = assemble(chunks, files.map((f) => path.basename(f)));
if (errors.length > 0) {
  console.error(errors.join("\\n"));
  process.exit(1);
}
const output = path.resolve("adventure.json");
const temporary = path.join(path.dirname(output), "." + path.basename(output) + "." + process.pid + "." + Date.now() + ".tmp");
try {
  fs.writeFileSync(temporary, JSON.stringify(adventure, null, 2) + "\\n", { flag: "wx" });
  fs.renameSync(temporary, output);
  for (const notice of notices) console.log("Notice: " + notice);
  console.log("Wrote " + output);
  console.log("Source completeness was not verified. Run check.js with your manifest (Stage 3), and use the import review in Codex Cryptica, which validates references and the schema.");
} catch (error) {
  try { fs.unlinkSync(temporary); } catch { /* Nothing to clean up. */ }
  throw error;
}`;

/**
 * Pure JavaScript, no dependencies, like the assemble function. It checks the
 * real chunk files against the checkpoint manifest and never trusts a delta.
 */
export const STAGED_CHECK_FUNCTION = `function stableJson(value) {
  return JSON.stringify(value, (_key, entry) =>
    entry !== null && typeof entry === "object" && !Array.isArray(entry)
      ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
      : entry,
  );
}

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

  const known = new Set(sections.map((section) => section.chunkFile));
  const byFile = new Map();
  for (const chunk of chunks) {
    if (!known.has(chunk.file)) add("unknown-chunk", quoted(chunk.file) + " matches no section in the manifest");
    else byFile.set(chunk.file, chunk.json);
    if (chunk.json && ("kind" in chunk.json || "manifestVersion" in chunk.json)) {
      add("manifest-in-chunk", quoted(chunk.file) + " has a kind or manifestVersion property; it looks like a manifest");
    }
  }

  const defined = new Set();
  for (const section of sections) {
    const json = byFile.get(section.chunkFile);
    if (!json) {
      add("missing-chunk", quoted(section.key) + ": " + quoted(section.chunkFile) + " was not supplied");
      continue;
    }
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

  for (const entry of manifest.pending || []) {
    if (!defined.has(entry.id)) add("pending-reference", "pending id " + quoted(entry.id) + " (from " + quoted(entry.referencedBy) + ", expected in " + quoted(entry.expectedIn) + ") is not defined by any supplied chunk");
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

export interface CheckpointPageRange {
  from: number;
  to: number;
}

export interface CheckpointOwnedEntry {
  id: string;
  collection: string;
  page?: number;
  anchor?: string;
}

export interface CheckpointSection {
  key: string;
  title: string;
  pages?: CheckpointPageRange;
  anchor?: string;
  idPrefix: string;
  chunkFile: string;
  owns: CheckpointOwnedEntry[];
  expectedCounts: Record<string, number>;
}

export interface CheckpointSharedId {
  id: string;
  collection: string;
  owner: string;
}

export interface CheckpointManifest {
  kind: "codex-cryptica.adventure-checkpoint";
  manifestVersion: 1;
  status: "partial" | "failed" | "complete";
  metadata: Record<string, unknown>;
  source: {
    fileName: string;
    pageCount: number | null;
    unreadable: Array<Record<string, unknown>>;
  };
  sections: CheckpointSection[];
  sharedIds: CheckpointSharedId[];
  completed: Array<Record<string, unknown>>;
  pending: Array<Record<string, unknown>>;
  gaps: Array<Record<string, unknown>>;
}

export type ReconcileManifestsResult =
  | { ok: true; manifest: CheckpointManifest; errors: [] }
  | { ok: false; manifest: null; errors: string[] };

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

export const STAGED_MANIFEST_EXAMPLE = `{
  "kind": "codex-cryptica.adventure-checkpoint",
  "manifestVersion": 1,
  "status": "partial",
  "metadata": {
    "formatVersion": "adventure-json/v1",
    "id": "long-sample",
    "title": "Long Sample",
    "version": "1.0.0",
    "premise": {
      "background": "A border town and a ridge tower.",
      "hook": "Find out why the beacon went dark."
    },
    "source": {
      "title": "Long Sample",
      "license": "CC0-1.0"
    }
  },
  "source": {
    "fileName": "long-sample.pdf",
    "pageCount": 80,
    "unreadable": []
  },
  "sections": [
    {
      "key": "s01",
      "title": "The Town",
      "pages": {
        "from": 1,
        "to": 40
      },
      "idPrefix": "town-",
      "chunkFile": "chunk-01.json",
      "owns": [
        {
          "id": "town-loc-square",
          "collection": "locations",
          "page": 3
        },
        {
          "id": "town-actor-reeve",
          "collection": "actors",
          "page": 5
        },
        {
          "id": "town-scene-meeting",
          "collection": "scenes",
          "page": 4
        }
      ],
      "expectedCounts": {
        "locations": 1,
        "actors": 1,
        "scenes": 1
      }
    },
    {
      "key": "s02",
      "title": "The Ridge",
      "pages": {
        "from": 41,
        "to": 80
      },
      "idPrefix": "ridge-",
      "chunkFile": "chunk-02.json",
      "owns": [
        {
          "id": "ridge-loc-tower",
          "collection": "locations",
          "page": 45
        },
        {
          "id": "ridge-clue-oil",
          "collection": "clues",
          "page": 50
        }
      ],
      "expectedCounts": {
        "locations": 1,
        "clues": 1
      }
    }
  ],
  "sharedIds": [],
  "completed": [
    {
      "section": "s01",
      "file": "chunk-01.json",
      "counts": {
        "locations": 1,
        "actors": 1,
        "scenes": 1
      }
    }
  ],
  "pending": [
    {
      "id": "ridge-loc-tower",
      "referencedBy": "town-actor-reeve",
      "expectedIn": "s02"
    }
  ],
  "gaps": []
}`;

export interface StagedFailureMode {
  problem: string;
  signs: string;
  fix: string;
}

/** The three distinct ways a long conversion goes wrong, and what to do. */
export const STAGED_FAILURE_MODES: StagedFailureMode[] = [
  {
    problem: "The assistant cannot read the document",
    signs:
      "It answers from the title, cannot quote a line you name from page 10, ignores a link you gave it, or pages look scanned or garbled.",
    fix: "Ask it to quote the first line of a page you pick. If it cannot, give it the text instead: paste each section, or use an OCR'd copy. Do not continue with a source it cannot read.",
  },
  {
    problem: "The input is too large",
    signs:
      "Later chapters are missing or thinly covered, or it says it is summarising.",
    fix: "Use smaller sections in Stage 1 (about 10 pages), and start a fresh chat for each pass and paste the full conversion prompt, the manifest and the section key, so earlier text does not crowd out the section.",
  },
  {
    problem: "The output is too large",
    signs:
      "The JSON stops mid-way, has no closing brace, or the assistant replies that it shortened the result.",
    fix: "Convert smaller sections, one file per section. Never ask it to continue a cut-off JSON reply: redo that section in two.",
  },
];

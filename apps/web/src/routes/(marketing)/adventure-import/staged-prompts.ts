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

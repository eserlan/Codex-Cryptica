import type { SystemInfo } from "../schema";
import {
  formatSourceRefLine,
  mdJoin,
  mdKv,
  mdSec,
  mdUnknown,
} from "./markdown-primitives";
import { escapeEntryText, formatInlineCode } from "./labels-and-ids";
import type {
  MaterialisableOneShotInput,
  MaterialisationDocument,
  MaterialisedClue,
  MaterialisedGmBriefing,
} from "./types";

const esc = escapeEntryText;
const ic = formatInlineCode;

/** Turns a source ID into the name a GM knows it by, or returns the ID. */
export type NameOf = (id: string) => string;

export function buildNameLookup(doc: MaterialisationDocument): NameOf {
  const names = new Map<string, string>();
  const add = (id: string, name: string | undefined) => {
    if (name && !names.has(id)) names.set(id, name);
  };
  for (const list of [doc.locations, doc.actors, doc.factions, doc.items])
    for (const rec of list) add(rec.sourceId, rec.name);
  for (const sc of doc.scenes) {
    add(sc.sourceId, sc.title);
    for (const enc of sc.encounters) add(enc.id, enc.title);
  }
  for (const enc of doc.gmBriefing.unattachedEncounters) add(enc.id, enc.title);
  for (const end of doc.endings) add(end.sourceId, end.title);
  for (const t of doc.gmBriefing.oneShot?.theories ?? []) add(t.id, t.name);
  for (const d of doc.gmBriefing.oneShot?.decisions ?? [])
    add(d.id, d.question);
  return (id) => names.get(id) ?? id;
}

type Whereabouts = NonNullable<
  MaterialisableOneShotInput["scenes"][number]["whereabouts"]
>;

/** Who or what is where, one line each, such as "Mara: hiding, the old mill". */
export const formatWhereabouts = (
  heading: string,
  list: Whereabouts | undefined,
  nameOf: NameOf,
): string =>
  mdSec(
    heading,
    (list ?? []).map(
      (w) =>
        `- **${esc(nameOf(w.who))}:** ${esc(w.state)}${w.where ? `, ${esc(w.where)}` : ""}${w.how ? ` (${esc(w.how)})` : ""}`,
    ),
  );

/** What has to have been decided for an ending, in the GM's own questions. */
export const formatRequires = (
  requires: Readonly<Record<string, boolean>> | undefined,
  nameOf: NameOf,
): string =>
  mdSec(
    "Requires",
    Object.entries(requires ?? {}).map(
      ([id, yes]) => `- ${esc(nameOf(id))} ${yes ? "Yes" : "No"}`,
    ),
  ).replace(/^### /, "#### ");

/** Explicit facts are the norm, so only the uncertain ones are marked. */
export const mdCertainty = (rec: { epistemicStatus?: string }): string =>
  rec.epistemicStatus && rec.epistemicStatus !== "explicit"
    ? mdKv("Certainty", rec.epistemicStatus)
    : "";

const nameList = (ids: ReadonlyArray<string | undefined>, nameOf: NameOf) =>
  ids
    .filter((id): id is string => Boolean(id))
    .map(nameOf)
    .join(", ");

/** A list item with its details indented beneath it. */
const mdItem = (head: string, details: readonly string[]) =>
  [head, ...details.filter(Boolean).map((d) => `  - ${d}`)].join("\n");

/**
 * `sceneId` limits the "how to find it" lines to that scene, so a clue routed
 * through many scenes does not repeat every route in each of them.
 */
export function formatCluesSection(
  clues: readonly MaterialisedClue[],
  sceneId?: string,
): string {
  return mdSec(
    "Clues (GM only)",
    clues.map((c) =>
      mdItem(
        `- **${esc(c.label ?? c.id)}**${c.reveals ? ` (reveals: ${esc(c.reveals)})` : ""}: ${esc(c.text)}`,
        [
          ...(c.routes ?? [])
            .filter((r) => r.method && (!sceneId || r.sceneId === sceneId))
            .map((r) => mdKv("How to find it", r.method)),
          mdCertainty(c),
          formatSourceRefLine(c.sourceRef),
        ],
      ),
    ),
  );
}

/** Which theories each clue points to. Listed once, not in every scene. */
export function formatEvidence(
  clues: MaterialisableOneShotInput["clues"],
  nameOf: NameOf,
): string {
  const lines = clues.flatMap((c) => {
    const parts = [
      c.essential ? "essential" : "",
      c.supports?.length ? `supports ${nameList(c.supports, nameOf)}` : "",
      c.contradicts?.length
        ? `rules out ${nameList(c.contradicts, nameOf)}`
        : "",
    ].filter(Boolean);
    return parts.length
      ? [`- **${esc(c.label ?? c.id)}:** ${esc(parts.join("; "))}`]
      : [];
  });
  return mdSec("Evidence", lines);
}

export function formatGmRecords(
  b: MaterialisedGmBriefing,
  nameOf: NameOf,
): string {
  return mdJoin([
    mdSec(
      "Secrets",
      b.secrets.map((s) =>
        mdItem(`- **${ic(s.id)}:** ${esc(s.text)}`, [
          mdKv("About", nameList(s.relatedEntityIds ?? [], nameOf)),
          mdCertainty(s),
          formatSourceRefLine(s.sourceRef),
        ]),
      ),
    ),
    mdSec(
      "Rumours",
      b.rumours.map((r) =>
        mdItem(`- **${ic(r.id)}** (${r.truth}): ${esc(r.text)}`, [
          mdKv(
            "Heard from",
            nameList([r.sourceActorId, r.sourceLocationId], nameOf),
          ),
          mdKv("About", nameList([r.targetEntityId], nameOf)),
          mdCertainty(r),
          formatSourceRefLine(r.sourceRef),
        ]),
      ),
    ),
    formatCluesSection(b.unattachedClues),
  ]);
}

export function formatUnresolved(
  b: MaterialisedGmBriefing,
  nameOf: NameOf,
): string {
  return mdJoin([
    mdSec(
      "Unresolved",
      b.unresolved.map((u) =>
        mdItem(`- **${ic(u.code)}:** ${esc(u.message)}`, [
          mdKv("About", nameList([u.relatedEntityId], nameOf)),
          mdKv("Context", u.context),
          mdCertainty(u),
          formatSourceRefLine(u.sourceRef),
        ]),
      ),
    ),
    mdUnknown(b.unknownFields),
  ]);
}

const range = (min: number | undefined, max: number | undefined) =>
  min === undefined || max === undefined || min === max
    ? String(min ?? max ?? "")
    : `${min}-${max}`;

export function formatTargetParty(party: SystemInfo["targetParty"]): string {
  if (!party) return "";
  const size = range(party.sizeMin, party.sizeMax);
  const level = range(party.levelMin, party.levelMax);
  return mdKv(
    "Party",
    [
      size && `${size} ${size === "1" ? "player" : "players"}`,
      level && `${level.includes("-") ? "levels" : "level"} ${level}`,
    ]
      .filter(Boolean)
      .join(", "),
  );
}

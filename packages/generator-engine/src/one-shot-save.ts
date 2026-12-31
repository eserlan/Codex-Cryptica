/**
 * One-Shot Adventure Builder (#6791) — pure save plan.
 *
 * Decides what adventure note, entity links, and optional new entities would be
 * written to the campaign vault. Never mutates vault state and never fuzzy-merges
 * existing records: only exact case-insensitive title/alias matches are linked.
 */

import { renderGmSheet, renderOneShotMarkdown } from "./one-shot-render";
import type { OneShotAdventure, OneShotNpc } from "./one-shot-types";
import {
  buildOneShotEntityIndex,
  MAX_MENTION_WORDS,
  normalizeOneShotKey,
  POSSESSIVE_SUFFIX_RE,
  tokenizeMentionWords,
  type OneShotEntityIndex,
} from "./one-shot-save-index";

export { buildOneShotEntityIndex, MAX_MENTION_WORDS, type OneShotEntityIndex };

export interface OneShotExistingEntityRef {
  id: string;
  title: string;
  type: string;
  aliases?: readonly string[];
  visibility?: "visible" | "hidden";
}

export interface OneShotEntityDraft {
  type: "note" | "character" | "location";
  kind?: string;
  title: string;
  content: string;
  lore?: string;
  labels: string[];
  visibility: "visible" | "hidden";
  /** Existing entity id with the same title/alias when creating a new record. */
  collision?: string;
}

export type OneShotMatchAction = "link" | "create" | "skip";

export interface OneShotMatchedEntityItem {
  kind: "match";
  itemId: string;
  entityId: string;
  entityTitle: string;
  entityType: string;
  /** Aliases of the matched existing entry, used to block duplicate rename titles. */
  entityAliases?: readonly string[];
  action: OneShotMatchAction;
  relationLabel: string;
  /** Draft used if the user switches action from "link" to "create". */
  createDraft?: OneShotEntityDraft;
}

export interface OneShotCreateEntityItem {
  kind: "create";
  itemId: string;
  entityType: "character" | "location";
  draft: OneShotEntityDraft;
  relationLabel: string;
  ticked: boolean;
  collision?: string;
}

export type OneShotPlanItem =
  | OneShotMatchedEntityItem
  | OneShotCreateEntityItem;

export interface OneShotNotePlan {
  type: "note";
  kind: "one-shot";
  title: string;
  content: string;
  lore: string;
  labels: string[];
  gmOnly: boolean;
  visibility: "visible" | "hidden";
  collision?: string;
}

export interface OneShotSavePlan {
  note: OneShotNotePlan;
  source?: {
    entityId: string;
    entityType: string;
    labelOptions: string[];
    label: string;
    ticked: boolean;
  };
  npcs: OneShotPlanItem[];
  locations: OneShotPlanItem[];
  mentions: OneShotMatchedEntityItem[];
}

export interface BuildOneShotSavePlanOptions {
  existingEntities: readonly OneShotExistingEntityRef[];
  /** Optional prebuilt index from `buildOneShotEntityIndex(existingEntities)`. */
  entityIndex?: OneShotEntityIndex;
  source?: {
    entityId: string;
    entityType: string;
  };
  gmOnlyDefault?: boolean;
}

const SOURCE_LABEL_OPTIONS = [
  "related",
  "set in",
  "involves",
  "triggered by",
  "features",
];

const BASE_NOTE_LABELS = ["one-shot", "adventure", "one-shot-generator"];
const NPC_PREFERRED_TYPES = ["character", "creature", "npc"];
const LOCATION_PREFERRED_TYPES = ["location"];

function findNoteCollision(
  title: string,
  index: OneShotEntityIndex,
): string | undefined {
  const key = normalizeOneShotKey(title);
  if (!key) return undefined;
  return index.byTypeAndName.get("note")?.get(key)?.id;
}

function findExactMatch(
  name: string,
  index: OneShotEntityIndex,
  preferredTypes: readonly string[],
): OneShotExistingEntityRef | null {
  const key = normalizeOneShotKey(name);
  if (!key) return null;
  for (const preferredType of preferredTypes) {
    const match = index.byTypeAndName.get(preferredType)?.get(key);
    if (match) return match;
  }
  return null;
}

function buildNpcLabels(
  isAntagonist: boolean,
  visibility: "visible" | "hidden",
): string[] {
  const labels = ["one-shot-npc"];
  if (isAntagonist) labels.push("antagonist");
  if (visibility === "hidden") labels.push("hidden");
  return labels;
}

function buildNpcLore(npc: OneShotNpc): string {
  const entries: Array<[string, string | undefined]> = [
    ["Motivation", npc.motivation],
    ["Knows", npc.knows],
    ["Reaction", npc.reaction],
    ["Backstory", npc.backstory],
    ["Tactics", npc.tactics],
    ["Stop if", npc.stopIf],
    ["Limits", npc.limits],
  ];
  return entries
    .filter((pair): pair is [string, string] => Boolean(pair[1]))
    .map(([label, value]) => `**${label}:** ${value}`)
    .join("\n\n");
}

function buildNpcDraft(
  npc: OneShotNpc,
  isAntagonist: boolean,
  gmOnly: boolean,
  collision?: string,
): OneShotEntityDraft {
  const visibility: "visible" | "hidden" =
    gmOnly && isAntagonist ? "hidden" : "visible";
  const content = [npc.role, npc.cues ? `Cues: ${npc.cues}` : ""]
    .filter(Boolean)
    .join("\n\n")
    .trim();

  return {
    type: "character",
    title: npc.name,
    content,
    lore: buildNpcLore(npc),
    labels: buildNpcLabels(isAntagonist, visibility),
    visibility,
    ...(collision ? { collision } : {}),
  };
}

function buildLocationDraft(
  locationTitle: string,
  adventureTitle: string,
  collision?: string,
): OneShotEntityDraft {
  return {
    type: "location",
    title: locationTitle,
    content: `Scene location featured in ${adventureTitle}.`,
    lore: "",
    labels: ["one-shot-location"],
    visibility: "visible",
    ...(collision ? { collision } : {}),
  };
}

function collectUniqueLocations(adventure: OneShotAdventure): string[] {
  const seen = new Set<string>();
  const locations: string[] = [];
  for (const scene of adventure.scenes) {
    const trimmed = scene.location.trim();
    const key = normalizeOneShotKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    locations.push(trimmed);
  }
  return locations;
}

function collectSceneProse(
  scene: OneShotAdventure["scenes"][number],
): string[] {
  return [
    scene.title,
    scene.purpose,
    scene.situation,
    scene.location,
    ...scene.approaches,
    ...scene.outcomes,
    scene.challenge.description,
    scene.challenge.success ?? "",
    scene.challenge.opposition ?? "",
    scene.challenge.failForward,
    ...(scene.challenge.otherApproaches ?? []),
  ];
}

function collectNpcProse(npc: OneShotNpc): string[] {
  return [
    npc.name,
    npc.role,
    npc.motivation,
    npc.knows,
    npc.reaction,
    npc.cues,
    npc.backstory ?? "",
    npc.tactics ?? "",
    npc.stopIf ?? "",
    npc.limits ?? "",
  ];
}

function collectAdventureProse(adventure: OneShotAdventure): string {
  const { briefing, opening, solution } = adventure;
  const parts: Array<string | undefined> = [
    adventure.title,
    briefing.premise,
    briefing.hook,
    briefing.objective,
    briefing.secret,
    briefing.trigger,
    briefing.stakes,
    briefing.prep,
    briefing.environment,
    opening.situation,
    opening.readAloud,
    opening.firstDecision,
    ...opening.involvement,
    solution?.summary,
    ...(solution?.steps ?? []),
    ...(solution?.alternatives ?? []),
    ...(solution?.mistakes ?? []),
    adventure.epilogueHook,
    ...adventure.scenes.flatMap(collectSceneProse),
    ...adventure.npcs.flatMap(collectNpcProse),
    ...adventure.clues.flatMap((clue) => [clue.label, clue.text]),
    ...adventure.endings.flatMap((ending) => [
      ending.title,
      ending.condition,
      ending.consequence,
    ]),
  ];
  return parts.filter(Boolean).join("\n");
}

function relationLabelForType(entityType: string): string {
  const normalized = normalizeOneShotKey(entityType);
  if (normalized === "faction") return "involves";
  if (normalized === "location") return "set in";
  return "features";
}

function toMatchedItem(
  itemId: string,
  match: OneShotExistingEntityRef,
  relationLabel: string,
  createDraft: OneShotEntityDraft,
): OneShotMatchedEntityItem {
  return {
    kind: "match",
    itemId,
    entityId: match.id,
    entityTitle: match.title,
    entityType: match.type,
    ...(match.aliases?.length ? { entityAliases: [...match.aliases] } : {}),
    action: "link",
    relationLabel,
    createDraft,
  };
}

function buildNpcItems(
  adventure: OneShotAdventure,
  index: OneShotEntityIndex,
  gmOnly: boolean,
  matchedEntityIds: Set<string>,
): OneShotPlanItem[] {
  return adventure.npcs.map((npc) => {
    const isAntagonist = adventure.antagonistId === npc.id;
    const match = findExactMatch(npc.name, index, NPC_PREFERRED_TYPES);
    const draft = buildNpcDraft(npc, isAntagonist, gmOnly, match?.id);
    if (match) {
      matchedEntityIds.add(match.id);
      return toMatchedItem(npc.id, match, "features", draft);
    }
    return {
      kind: "create",
      itemId: npc.id,
      entityType: "character",
      draft,
      relationLabel: "features",
      ticked: false,
    };
  });
}

function buildLocationItems(
  adventure: OneShotAdventure,
  index: OneShotEntityIndex,
  matchedEntityIds: Set<string>,
): OneShotPlanItem[] {
  return collectUniqueLocations(adventure).map((locationTitle) => {
    const itemId = `loc:${normalizeOneShotKey(locationTitle)}`;
    const match = findExactMatch(
      locationTitle,
      index,
      LOCATION_PREFERRED_TYPES,
    );
    const draft = buildLocationDraft(locationTitle, adventure.title, match?.id);
    if (match) {
      matchedEntityIds.add(match.id);
      return toMatchedItem(itemId, match, "set in", draft);
    }
    return {
      kind: "create",
      itemId,
      entityType: "location",
      draft,
      relationLabel: "set in",
      ticked: false,
    };
  });
}

function lookupMentionPhrase(
  phrase: string,
  index: OneShotEntityIndex,
  excludedIds: ReadonlySet<string>,
  seenIds: Set<string>,
  mentions: OneShotMatchedEntityItem[],
): void {
  const entities = index.mentionByNormalizedTerm.get(phrase);
  if (!entities) return;
  for (const entity of entities) {
    if (excludedIds.has(entity.id) || seenIds.has(entity.id)) {
      continue;
    }
    seenIds.add(entity.id);
    mentions.push({
      kind: "match",
      itemId: `mention-${entity.id}`,
      entityId: entity.id,
      entityTitle: entity.title,
      entityType: entity.type,
      action: "link",
      relationLabel: relationLabelForType(entity.type),
    });
  }
}

function collectMentionsAt(
  tokens: readonly string[],
  startIndex: number,
  maxLen: number,
  index: OneShotEntityIndex,
  excludedIds: ReadonlySet<string>,
  seenIds: Set<string>,
  mentions: OneShotMatchedEntityItem[],
): void {
  let phrase = "";
  const limit = Math.min(maxLen, tokens.length - startIndex);
  for (let len = 1; len <= limit; len++) {
    const token = tokens[startIndex + len - 1]!;
    const prefix = len === 1 ? "" : `${phrase} `;
    phrase = `${prefix}${token}`;
    lookupMentionPhrase(phrase, index, excludedIds, seenIds, mentions);
    if (POSSESSIVE_SUFFIX_RE.test(token)) {
      const strippedToken = token.replace(POSSESSIVE_SUFFIX_RE, "");
      lookupMentionPhrase(
        `${prefix}${strippedToken}`,
        index,
        excludedIds,
        seenIds,
        mentions,
      );
    }
  }
}

function buildMentionItems(
  adventure: OneShotAdventure,
  index: OneShotEntityIndex,
  excludedIds: ReadonlySet<string>,
): OneShotMatchedEntityItem[] {
  const maxLen = Math.min(index.maxMentionWords, MAX_MENTION_WORDS);
  if (maxLen === 0 || index.mentionByNormalizedTerm.size === 0) return [];

  const tokens = tokenizeMentionWords(collectAdventureProse(adventure));
  const seenIds = new Set<string>();
  const mentions: OneShotMatchedEntityItem[] = [];
  for (let i = 0; i < tokens.length; i++) {
    collectMentionsAt(tokens, i, maxLen, index, excludedIds, seenIds, mentions);
  }
  return mentions;
}

/**
 * Build a deterministic, reviewable vault save plan for a reviewed one-shot.
 * Keeps player-safe premise in `note.content` and full adventure + GM cheat
 * sheet in `note.lore`, defaulting to `visibility: "hidden"`.
 */
export function buildOneShotSavePlan(
  adventure: OneShotAdventure,
  options: BuildOneShotSavePlanOptions,
): OneShotSavePlan {
  const gmOnly = options.gmOnlyDefault ?? true;
  const index =
    options.entityIndex ?? buildOneShotEntityIndex(options.existingEntities);
  const noteCollision = findNoteCollision(adventure.title, index);
  const note: OneShotNotePlan = {
    type: "note",
    kind: "one-shot",
    title: adventure.title,
    content: adventure.briefing.premise.trim(),
    lore: [renderOneShotMarkdown(adventure), renderGmSheet(adventure)]
      .filter(Boolean)
      .join("\n\n"),
    labels: gmOnly ? [...BASE_NOTE_LABELS, "hidden"] : [...BASE_NOTE_LABELS],
    gmOnly,
    visibility: gmOnly ? "hidden" : "visible",
    ...(noteCollision ? { collision: noteCollision } : {}),
  };

  const excludedFromMentions = new Set<string>();
  if (options.source?.entityId) {
    excludedFromMentions.add(options.source.entityId);
  }

  const npcs = buildNpcItems(adventure, index, gmOnly, excludedFromMentions);
  const locations = buildLocationItems(adventure, index, excludedFromMentions);
  const mentions = buildMentionItems(adventure, index, excludedFromMentions);

  const plan: OneShotSavePlan = { note, npcs, locations, mentions };
  if (options.source) {
    plan.source = {
      entityId: options.source.entityId,
      entityType: options.source.entityType,
      labelOptions: [...SOURCE_LABEL_OPTIONS],
      label: "related",
      ticked: true,
    };
  }
  return plan;
}

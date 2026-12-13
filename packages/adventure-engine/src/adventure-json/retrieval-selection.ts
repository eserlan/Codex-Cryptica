import {
  addExcerpts,
  createExcerptAdmission,
  type ExcerptAdmission,
} from "./retrieval-budget";
import { isRecordFieldGmOnly } from "./reference-contract";
import { recordExcerpts, type ExcerptRecord } from "./retrieval-excerpts";
import { adventureJsonHiddenRecordIds } from "./retrieval-privacy";
import {
  actorLines,
  clueLines,
  encounterLines,
  itemLines,
  locationLines,
  premiseLines,
  rumourLines,
  sceneLines,
  secretLines,
  systemLines,
} from "./retrieval-record-lines";
import { buildText, type Line } from "./retrieval-text";
import type {
  AdventureJsonExcerptKind,
  AdventureJsonRetrievalFocus,
} from "./retrieval-types";
import type {
  AdventureJsonEncounter,
  AdventureJsonScene,
  AdventureJsonV1,
} from "./schema";

interface Selection extends ExcerptAdmission {
  pkg: AdventureJsonV1;
  scene: AdventureJsonScene;
  locationId: string | undefined;
  /** True when the focus location was resolved solely via a GM-only scene.locationId. */
  locationViaGmOnlyLink: boolean;
  /** Ids of every package record that is not player-visible. */
  hiddenIds: Set<string>;
  actorIds: Set<string>;
  /** Actors linked through at least one player-visible path. */
  visibleActorIds: Set<string>;
}

function addRecord(
  sel: Selection,
  kind: AdventureJsonExcerptKind,
  record: ExcerptRecord,
  lines: Iterable<Line>,
  selectable = true,
  focusScene = false,
): void {
  if (sel.stopped) return;
  addExcerpts(
    sel,
    recordExcerpts(sel.hiddenIds, kind, record, lines, sel.maxCharacters),
    selectable,
    focusScene,
  );
}

function recordWithLinkVisibility<T extends ExcerptRecord>(
  record: T,
  viaVisibleLink: boolean,
): T {
  return viaVisibleLink || record.visibility === "gm-only"
    ? record
    : { ...record, visibility: "gm-only" as const };
}

/** Visits matching records in source order and returns only admitted records. */
function addMatchingRecords<T extends ExcerptRecord>(
  sel: Selection,
  kind: AdventureJsonExcerptKind,
  records: T[],
  matches: (record: T) => boolean,
  lines: (record: T) => Iterable<Line>,
  selectable = true,
  hasVisibleLink: (record: T) => boolean = () => true,
): T[] {
  const admitted: T[] = [];
  for (const record of records) {
    if (sel.stopped) break;
    if (!matches(record)) continue;
    const before = sel.excerpts.length;
    addRecord(
      sel,
      kind,
      recordWithLinkVisibility(record, hasVisibleLink(record)),
      lines(record),
      selectable,
    );
    if (sel.excerpts.length > before) admitted.push(record);
  }
  return admitted;
}

function addOverview(
  sel: Selection,
  kind: "premise" | "system",
  lines: Line[],
): void {
  addExcerpts(
    sel,
    {
      id: kind,
      kind,
      visibility: "player-visible",
      epistemicStatus: "explicit",
      text: buildText(lines, sel.maxCharacters),
    },
    false,
  );
}

function addPremiseAndSystem(sel: Selection): void {
  if (sel.stopped) return;
  const { premise, system } = sel.pkg;
  addOverview(sel, "premise", premiseLines(premise));
  if (!system || sel.stopped) return;
  addOverview(sel, "system", systemLines(system));
}

function atLocation(sel: Selection, locationId: string | undefined): boolean {
  return sel.locationId !== undefined && locationId === sel.locationId;
}

function atVisibleLocation(
  sel: Selection,
  record: Parameters<typeof isRecordFieldGmOnly>[0],
  locationId: string | undefined,
  field: string,
): boolean {
  return (
    !sel.locationViaGmOnlyLink &&
    atLocation(sel, locationId) &&
    !isRecordFieldGmOnly(record, field)
  );
}

function atActor(sel: Selection, actorId: string | undefined): boolean {
  return actorId !== undefined && sel.actorIds.has(actorId);
}

function atVisibleActor(
  sel: Selection,
  record: Parameters<typeof isRecordFieldGmOnly>[0],
  actorId: string | undefined,
  field: string,
): boolean {
  return (
    actorId !== undefined &&
    sel.visibleActorIds.has(actorId) &&
    !isRecordFieldGmOnly(record, field)
  );
}

function encounterHasVisibleLink(
  sel: Selection,
  encounter: AdventureJsonEncounter,
): boolean {
  const viaScene =
    encounter.sceneId === sel.scene.id &&
    !isRecordFieldGmOnly(encounter, "sceneId");
  const viaLocation = atVisibleLocation(
    sel,
    encounter,
    encounter.locationId,
    "locationId",
  );
  return viaScene || viaLocation;
}

function addEncounters(sel: Selection): AdventureJsonEncounter[] {
  return addMatchingRecords(
    sel,
    "encounter",
    sel.pkg.encounters,
    (encounter) =>
      encounter.sceneId === sel.scene.id ||
      atLocation(sel, encounter.locationId),
    encounterLines,
    true,
    (encounter) => encounterHasVisibleLink(sel, encounter),
  );
}

function visibleEncounterActorIds(
  sel: Selection,
  encounters: AdventureJsonEncounter[],
): Set<string> {
  return new Set(
    encounters
      .filter(
        (encounter) =>
          encounter.visibility === "player-visible" &&
          encounterHasVisibleLink(sel, encounter) &&
          !isRecordFieldGmOnly(encounter, "actorIds"),
      )
      .flatMap((encounter) => encounter.actorIds ?? []),
  );
}

function admitActor(
  sel: Selection,
  actor: AdventureJsonV1["actors"][number],
  viaVisibleLink: boolean,
): void {
  sel.actorIds.add(actor.id);
  if (viaVisibleLink && actor.visibility === "player-visible") {
    sel.visibleActorIds.add(actor.id);
  }
  addRecord(
    sel,
    "actor",
    recordWithLinkVisibility(actor, viaVisibleLink),
    actorLines(actor),
  );
}

function addActors(
  sel: Selection,
  focusActorIds: string[] | undefined,
  encounters: AdventureJsonEncounter[],
): void {
  const focusSet = new Set(focusActorIds ?? []);
  const encounterAll = new Set(
    encounters.flatMap((encounter) => encounter.actorIds ?? []),
  );
  const encounterVisible = visibleEncounterActorIds(sel, encounters);

  for (const actor of sel.pkg.actors) {
    if (sel.stopped) break;
    const inFocus = focusSet.has(actor.id);
    if (
      !inFocus &&
      !encounterAll.has(actor.id) &&
      !atLocation(sel, actor.locationId)
    ) {
      continue;
    }
    const viaVisibleLink =
      inFocus ||
      encounterVisible.has(actor.id) ||
      atVisibleLocation(sel, actor, actor.locationId, "locationId");
    admitActor(sel, actor, viaVisibleLink);
  }
}

function addClues(sel: Selection): void {
  addMatchingRecords(
    sel,
    "clue",
    sel.pkg.clues,
    (clue) =>
      clue.placedSceneId === sel.scene.id ||
      atLocation(sel, clue.placedLocationId) ||
      atActor(sel, clue.placedActorId),
    clueLines,
    true,
    (clue) =>
      (clue.placedSceneId === sel.scene.id &&
        !isRecordFieldGmOnly(clue, "placedSceneId")) ||
      atVisibleLocation(sel, clue, clue.placedLocationId, "placedLocationId") ||
      atVisibleActor(sel, clue, clue.placedActorId, "placedActorId"),
  );
}

function addItems(sel: Selection): void {
  addMatchingRecords(
    sel,
    "item",
    sel.pkg.items,
    (item) => atLocation(sel, item.locationId) || atActor(sel, item.actorId),
    itemLines,
    true,
    (item) =>
      atVisibleLocation(sel, item, item.locationId, "locationId") ||
      atVisibleActor(sel, item, item.actorId, "actorId"),
  );
}

function addRumours(sel: Selection): void {
  const anchors = new Set<string>([sel.scene.id, ...sel.actorIds]);
  if (sel.locationId !== undefined) anchors.add(sel.locationId);
  addMatchingRecords(
    sel,
    "rumour",
    sel.pkg.rumours,
    (rumour) =>
      [
        rumour.sourceActorId,
        rumour.sourceLocationId,
        rumour.targetEntityId,
      ].some((id) => id !== undefined && anchors.has(id)),
    rumourLines,
    true,
    (rumour) =>
      atVisibleActor(sel, rumour, rumour.sourceActorId, "sourceActorId") ||
      atVisibleLocation(
        sel,
        rumour,
        rumour.sourceLocationId,
        "sourceLocationId",
      ) ||
      (rumour.targetEntityId !== undefined &&
        !isRecordFieldGmOnly(rumour, "targetEntityId") &&
        (rumour.targetEntityId === sel.scene.id ||
          atVisibleLocation(
            sel,
            rumour,
            rumour.targetEntityId,
            "targetEntityId",
          ) ||
          atVisibleActor(
            sel,
            rumour,
            rumour.targetEntityId,
            "targetEntityId",
          ))),
  );
}

function addSecrets(sel: Selection): void {
  addMatchingRecords(
    sel,
    "secret",
    sel.pkg.secrets,
    (secret) =>
      (secret.relatedEntityIds ?? []).some((id) => sel.selectedIds.has(id)),
    secretLines,
    false,
  );
}

export function selectExcerpts(
  pkg: AdventureJsonV1,
  focus: AdventureJsonRetrievalFocus,
  sceneId: string,
  maxCharacters: number,
): ExcerptAdmission {
  // Matching requires one in-memory pass over each package tier. Admission
  // happens as records are visited so excerpts and serialized prefixes never
  // accumulate beyond the output budget.
  const scene = pkg.scenes.find((scene) => scene.id === sceneId)!;
  const explicitLocation = focus.locationId
    ? pkg.locations.find((location) => location.id === focus.locationId)
    : undefined;
  const location =
    explicitLocation ??
    pkg.locations.find((location) => location.id === scene.locationId);
  const locationViaGmOnlyLink =
    !explicitLocation &&
    Boolean(location) &&
    isRecordFieldGmOnly(scene, "locationId");
  const sel: Selection = {
    pkg,
    scene,
    locationId: location?.id,
    locationViaGmOnlyLink,
    ...createExcerptAdmission(maxCharacters),
    hiddenIds: new Set(adventureJsonHiddenRecordIds(pkg)),
    actorIds: new Set(),
    visibleActorIds: new Set(),
  };

  addRecord(sel, "scene", scene, sceneLines(scene), true, true);
  addPremiseAndSystem(sel);
  if (location) {
    addRecord(
      sel,
      "location",
      recordWithLinkVisibility(location, !locationViaGmOnlyLink),
      locationLines(location),
    );
  }
  const encounters = addEncounters(sel);
  addActors(sel, focus.actorIds, encounters);
  addClues(sel);
  addItems(sel);
  addRumours(sel);
  addSecrets(sel);
  return sel;
}

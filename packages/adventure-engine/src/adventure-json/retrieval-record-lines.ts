import { isRecordFieldGmOnly } from "./reference-contract";
import { referenceLine, referenceLines, type Line } from "./retrieval-text";
import type {
  AdventureJsonActor,
  AdventureJsonClue,
  AdventureJsonEncounter,
  AdventureJsonItem,
  AdventureJsonLocation,
  AdventureJsonRumour,
  AdventureJsonScene,
  AdventureJsonSecret,
  AdventureJsonV1,
  SystemInfo,
} from "./schema";

const fieldSecret = (
  record: Parameters<typeof isRecordFieldGmOnly>[0],
  field: string,
): true | undefined => (isRecordFieldGmOnly(record, field) ? true : undefined);

export function* sceneLines(scene: AdventureJsonScene): Iterable<Line> {
  const secretTitle = fieldSecret(scene, "title");
  const secretSummary = fieldSecret(scene, "summary");
  const secretLocation = fieldSecret(scene, "locationId");
  const secretReadAloud = fieldSecret(scene, "readAloud");
  const secretBody = fieldSecret(scene, "body");
  const secretConditions = fieldSecret(scene, "conditions");
  const secretBranches = fieldSecret(scene, "branches");

  yield ["Title", scene.title, secretTitle];
  yield ["Summary", scene.summary, secretSummary];
  yield referenceLine("Location", scene.locationId, secretLocation);
  yield [
    "Read aloud",
    typeof scene.readAloud === "string" ? [scene.readAloud] : scene.readAloud,
    secretReadAloud,
  ];
  yield ["Body", scene.body, secretBody];
  yield ["Conditions", scene.conditions, secretConditions];
  for (const branch of scene.branches ?? []) {
    yield referenceLine("Branch target", branch.targetSceneId, secretBranches);
    yield [
      "Branch",
      [branch.description, ...(branch.condition ? [branch.condition] : [])],
      secretBranches,
    ];
  }
}

export function premiseLines(premise: AdventureJsonV1["premise"]): Line[] {
  return [
    ["Background", premise.background],
    ["Hook", premise.hook],
    ["Theme", premise.theme],
    ["Tone", premise.tone],
  ];
}

function range(min?: number, max?: number): string | undefined {
  if (min === undefined && max === undefined) return undefined;
  return `${min ?? "?"}-${max ?? "?"}`;
}

export function systemLines(system: SystemInfo): Line[] {
  const target = system.targetParty;
  return [
    ["Name", system.name],
    ["Party size", range(target?.sizeMin, target?.sizeMax)],
    ["Party level", range(target?.levelMin, target?.levelMax)],
  ];
}

export function* locationLines(
  location: AdventureJsonLocation,
): Iterable<Line> {
  const secretConnections = fieldSecret(location, "connections");

  yield ["Name", location.name, fieldSecret(location, "name")];
  yield ["Summary", location.summary, fieldSecret(location, "summary")];
  yield [
    "Description",
    location.description,
    fieldSecret(location, "description"),
  ];
  yield referenceLine(
    "Parent location",
    location.parentLocationId,
    fieldSecret(location, "parentLocationId"),
  );
  for (const connection of location.connections ?? []) {
    yield referenceLine(
      "Connection target",
      connection.targetLocationId,
      secretConnections,
    );
    yield [
      "Connection",
      [connection.description, ...(connection.travelConditions ?? [])].filter(
        (value): value is string => value !== undefined,
      ),
      secretConnections,
    ];
  }
}

export function* encounterLines(
  encounter: AdventureJsonEncounter,
): Iterable<Line> {
  const secretSolutions = fieldSecret(encounter, "alternativeSolutions");

  yield ["Title", encounter.title, fieldSecret(encounter, "title")];
  yield referenceLine(
    "Scene",
    encounter.sceneId,
    fieldSecret(encounter, "sceneId"),
  );
  yield referenceLine(
    "Location",
    encounter.locationId,
    fieldSecret(encounter, "locationId"),
  );
  yield [
    "Description",
    encounter.description,
    fieldSecret(encounter, "description"),
  ];
  yield [
    "Conditions",
    encounter.conditions,
    fieldSecret(encounter, "conditions"),
  ];
  yield referenceLines(
    "Actors",
    encounter.actorIds,
    fieldSecret(encounter, "actorIds"),
  );
  for (const solution of encounter.alternativeSolutions) {
    yield [
      "Alternative solution",
      [solution.method, solution.description],
      secretSolutions,
    ];
  }
}

export function actorLines(actor: AdventureJsonActor): Line[] {
  return [
    ["Name", actor.name, fieldSecret(actor, "name")],
    ["Summary", actor.summary, fieldSecret(actor, "summary")],
    ["Description", actor.description, fieldSecret(actor, "description")],
    ["Role", actor.role, fieldSecret(actor, "role")],
    ["Motivation", actor.motivation, fieldSecret(actor, "motivation")],
    ["Disposition", actor.disposition, fieldSecret(actor, "disposition")],
    referenceLine("Faction", actor.factionId, fieldSecret(actor, "factionId")),
    referenceLine(
      "Location",
      actor.locationId,
      fieldSecret(actor, "locationId"),
    ),
  ];
}

export function clueLines(clue: AdventureJsonClue): Line[] {
  return [
    ["Text", clue.text, fieldSecret(clue, "text")],
    ["Reveals", clue.reveals, true],
    referenceLine(
      "Lead target",
      clue.leadTargetId,
      fieldSecret(clue, "leadTargetId"),
    ),
    referenceLine(
      "Placed scene",
      clue.placedSceneId,
      fieldSecret(clue, "placedSceneId"),
    ),
    referenceLine(
      "Placed location",
      clue.placedLocationId,
      fieldSecret(clue, "placedLocationId"),
    ),
    referenceLine(
      "Placed actor",
      clue.placedActorId,
      fieldSecret(clue, "placedActorId"),
    ),
    referenceLine(
      "Alternative source",
      clue.alternativeSourceId,
      fieldSecret(clue, "alternativeSourceId"),
    ),
  ];
}

export function itemLines(item: AdventureJsonItem): Line[] {
  return [
    ["Name", item.name, fieldSecret(item, "name")],
    ["Summary", item.summary, fieldSecret(item, "summary")],
    ["Description", item.description, fieldSecret(item, "description")],
    referenceLine("Location", item.locationId, fieldSecret(item, "locationId")),
    referenceLine("Actor", item.actorId, fieldSecret(item, "actorId")),
  ];
}

export function rumourLines(rumour: AdventureJsonRumour): Line[] {
  return [
    ["Text", rumour.text, fieldSecret(rumour, "text")],
    ["Truth", rumour.truth, true],
    referenceLine(
      "Source actor",
      rumour.sourceActorId,
      fieldSecret(rumour, "sourceActorId"),
    ),
    referenceLine(
      "Source location",
      rumour.sourceLocationId,
      fieldSecret(rumour, "sourceLocationId"),
    ),
    referenceLine(
      "Target",
      rumour.targetEntityId,
      fieldSecret(rumour, "targetEntityId"),
    ),
  ];
}

export function secretLines(secret: AdventureJsonSecret): Line[] {
  return [
    ["Text", secret.text],
    referenceLines("Related", secret.relatedEntityIds),
  ];
}

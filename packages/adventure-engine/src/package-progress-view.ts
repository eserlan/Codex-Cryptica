import { isRecordFieldGmOnly, type AdventureJsonV1 } from "./adventure-json";
import type {
  PackageProgress,
  PackageProgressEvent,
  PackageProgressRecord,
  PackageProgressStatus,
  PackageRecordKind,
} from "./types";

export interface PlayerProgressScene {
  id: string;
  title: string;
  summary: string;
}

export interface PlayerPackageProgress {
  currentScene?: PlayerProgressScene;
  visitedScenes: PlayerProgressScene[];
  foundClues: { id: string; text: string }[];
}

export interface PackageAuditEvent {
  id: string;
  turnId: string;
  from: PackageProgressStatus;
  to: PackageProgressStatus;
  certainty: "claimed" | "confirmed";
  note: string;
  supersedes?: string;
  supersededBy?: string;
}

export interface PackageAuditEntry {
  recordId: string;
  kind: PackageRecordKind;
  label: string;
  visibility: "player-visible" | "gm-only" | "unknown";
  status: PackageProgressStatus;
  events: PackageAuditEvent[];
}

const SEEN: readonly PackageProgressStatus[] = [
  "active",
  "resolved",
  "altered",
];

/** Ids of confirmed, active-or-later events that no later event supersedes, in ledger order. */
function countingRecordIds(events: readonly PackageProgressEvent[]): string[] {
  const superseded = new Set(
    events.flatMap((event) => (event.supersedes ? [event.supersedes] : [])),
  );
  const ids: string[] = [];
  const included = new Set<string>();
  for (const event of events) {
    if (
      event.certainty === "confirmed" &&
      !superseded.has(event.id) &&
      SEEN.includes(event.to) &&
      !included.has(event.recordId)
    ) {
      ids.push(event.recordId);
      included.add(event.recordId);
    }
  }
  return ids;
}

type PackageRecordDetails = Pick<PackageAuditEntry, "label" | "visibility">;
interface PackageRecordIndex {
  byKind: Map<PackageRecordKind, Map<string, PackageRecordDetails>>;
  playerScenes: Map<string, PlayerProgressScene>;
  playerClues: Map<string, string>;
}

const packageRecordIndexes = new WeakMap<AdventureJsonV1, PackageRecordIndex>();

function toPlayerScene(
  scene: AdventureJsonV1["scenes"][number],
): PlayerProgressScene | undefined {
  if (scene.visibility !== "player-visible") return undefined;
  const title = isRecordFieldGmOnly(scene, "title") ? "" : scene.title;
  const summary = isRecordFieldGmOnly(scene, "summary") ? "" : scene.summary;
  return title || summary ? { id: scene.id, title, summary } : undefined;
}

function toPlayerClueText(
  clue: AdventureJsonV1["clues"][number],
): string | undefined {
  if (clue.visibility !== "player-visible") return undefined;
  return isRecordFieldGmOnly(clue, "text") ? undefined : clue.text;
}

function addAuditRecord(
  records: Map<string, PackageRecordDetails>,
  id: string,
  label: string | undefined,
  visibility: PackageRecordDetails["visibility"],
): void {
  if (!records.has(id)) records.set(id, { label: label || id, visibility });
}

function indexPlayerScenes(
  scenes: AdventureJsonV1["scenes"],
  audit: Map<string, PackageRecordDetails>,
): Map<string, PlayerProgressScene> {
  const playerScenes = new Map<string, PlayerProgressScene>();
  for (const scene of scenes) {
    addAuditRecord(audit, scene.id, scene.title, scene.visibility);
    if (playerScenes.has(scene.id)) continue;
    const projected = toPlayerScene(scene);
    if (projected) playerScenes.set(scene.id, projected);
  }
  return playerScenes;
}

function indexPlayerClues(
  clues: AdventureJsonV1["clues"],
  audit: Map<string, PackageRecordDetails>,
): Map<string, string> {
  const playerClues = new Map<string, string>();
  for (const clue of clues) {
    addAuditRecord(audit, clue.id, clue.text, clue.visibility);
    if (playerClues.has(clue.id)) continue;
    const text = toPlayerClueText(clue);
    if (text !== undefined) playerClues.set(clue.id, text);
  }
  return playerClues;
}

function indexPackageRecords(pkg: AdventureJsonV1): PackageRecordIndex {
  const cached = packageRecordIndexes.get(pkg);
  if (cached) return cached;
  const byKind = new Map<PackageRecordKind, Map<string, PackageRecordDetails>>([
    ["scene", new Map()],
    ["encounter", new Map()],
    ["clue", new Map()],
    ["secret", new Map()],
  ]);
  const playerScenes = indexPlayerScenes(pkg.scenes, byKind.get("scene")!);
  for (const encounter of pkg.encounters) {
    addAuditRecord(
      byKind.get("encounter")!,
      encounter.id,
      encounter.title,
      encounter.visibility,
    );
  }
  const playerClues = indexPlayerClues(pkg.clues, byKind.get("clue")!);
  for (const secret of pkg.secrets) {
    addAuditRecord(
      byKind.get("secret")!,
      secret.id,
      secret.text,
      secret.visibility,
    );
  }
  const result = { byKind, playerScenes, playerClues };
  packageRecordIndexes.set(pkg, result);
  return result;
}

/** What a player may see: confirmed, player-visible scenes and clues only. */
export function projectPlayerPackageProgress(
  pkg: AdventureJsonV1,
  progress: PackageProgress | undefined,
): PlayerPackageProgress {
  const counted = countingRecordIds(progress?.events ?? []);
  const packageIndex = indexPackageRecords(pkg);
  const records = packageIndex.byKind;
  const scenes = records.get("scene")!;
  const clues = records.get("clue")!;
  const visited: PlayerProgressScene[] = [];
  const foundClues: PlayerPackageProgress["foundClues"] = [];
  for (const id of counted) {
    if (scenes.has(id)) {
      const playerScene = packageIndex.playerScenes.get(id);
      if (playerScene) visited.push(playerScene);
      continue;
    }
    if (clues.has(id)) {
      const playerText = packageIndex.playerClues.get(id);
      if (playerText !== undefined) {
        foundClues.push({ id, text: playerText });
      }
    }
  }
  const currentScene = visited.find((scene) => scene.id === progress?.sceneId);
  return {
    ...(currentScene ? { currentScene } : {}),
    visitedScenes: visited.filter((scene) => scene !== currentScene),
    foundClues,
  };
}

interface PackageAuditLedgerIndex {
  recordIds: string[];
  eventsByRecord: Map<string, PackageProgressEvent[]>;
  kinds: Map<string, PackageRecordKind>;
  statuses: Map<string, PackageProgressStatus>;
  supersededBy: Map<string, string>;
}

function indexAuditEvents(events: readonly PackageProgressEvent[]) {
  const supersededBy = new Map<string, string>();
  const eventsByRecord = new Map<string, PackageProgressEvent[]>();
  const kinds = new Map<string, PackageRecordKind>();
  for (const event of events) {
    if (event.supersedes) supersededBy.set(event.supersedes, event.id);
    const group = eventsByRecord.get(event.recordId);
    if (group) group.push(event);
    else eventsByRecord.set(event.recordId, [event]);
    if (!kinds.has(event.recordId)) kinds.set(event.recordId, event.kind);
  }

  return { supersededBy, eventsByRecord, kinds };
}

function indexAuditRecords(
  records: readonly PackageProgressRecord[],
  eventsByRecord: ReadonlyMap<string, PackageProgressEvent[]>,
  kinds: Map<string, PackageRecordKind>,
) {
  const statuses = new Map<string, PackageProgressStatus>();
  const recordIds = [...eventsByRecord.keys()];
  const included = new Set(recordIds);
  for (const record of records) {
    if (!statuses.has(record.id)) statuses.set(record.id, record.status);
    if (!kinds.has(record.id)) kinds.set(record.id, record.kind);
    if (!included.has(record.id)) {
      recordIds.push(record.id);
      included.add(record.id);
    }
  }
  return { recordIds, statuses };
}

function indexAuditLedger(
  progress: PackageProgress | undefined,
): PackageAuditLedgerIndex {
  const eventIndex = indexAuditEvents(progress?.events ?? []);
  const recordIndex = indexAuditRecords(
    progress?.records ?? [],
    eventIndex.eventsByRecord,
    eventIndex.kinds,
  );
  return { ...eventIndex, ...recordIndex };
}

function projectAuditEvent(
  event: PackageProgressEvent,
  supersededBy: ReadonlyMap<string, string>,
): PackageAuditEvent {
  return {
    id: event.id,
    turnId: event.turnId,
    from: event.from,
    to: event.to,
    certainty: event.certainty,
    note: event.note,
    ...(event.supersedes ? { supersedes: event.supersedes } : {}),
    ...(supersededBy.has(event.id)
      ? { supersededBy: supersededBy.get(event.id) }
      : {}),
  };
}

/** Every touched record with its full event history, claims and superseded events included. */
export function projectPackageProgressAudit(
  pkg: AdventureJsonV1,
  progress: PackageProgress | undefined,
): PackageAuditEntry[] {
  const packageRecords = indexPackageRecords(pkg).byKind;
  const ledger = indexAuditLedger(progress);
  return ledger.recordIds.map((recordId) => {
    const kind = ledger.kinds.get(recordId)!;
    const details = packageRecords.get(kind)?.get(recordId) ?? {
      label: recordId,
      visibility: "unknown" as const,
    };
    return {
      recordId,
      kind,
      ...details,
      status: ledger.statuses.get(recordId) ?? "unvisited",
      events: (ledger.eventsByRecord.get(recordId) ?? []).map((event) =>
        projectAuditEvent(event, ledger.supersededBy),
      ),
    };
  });
}

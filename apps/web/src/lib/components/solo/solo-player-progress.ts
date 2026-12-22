import {
  projectPlayerPackageProgress,
  selectPendingAdventureCompletion,
  selectAdventureContinuationCandidates,
  type AdventureJsonV1,
  type AdventureSession,
  type PlayerCharacter,
  type buildAdventureRecap,
} from "@codex/adventure-engine";
import type {
  SoloPlayerDiscovery,
  SoloPlayerLead,
  SoloPlayerCompletion,
  SoloPlayerCharacterView,
} from "./solo-player-types.js";
import type { TextGuard } from "./solo-player-text.js";

export function projectDiscoveries(
  sourcePackage: AdventureJsonV1 | null | undefined,
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerDiscovery[] {
  if (!sourcePackage) return [];
  const progress = projectPlayerPackageProgress(
    sourcePackage,
    session.packageProgress,
  );
  const out: SoloPlayerDiscovery[] = [];
  const scenes = [
    ...(progress.currentScene ? [progress.currentScene] : []),
    ...progress.visitedScenes,
  ];
  for (const scene of scenes) {
    const title = guard.safeText(scene.title) ?? undefined;
    const text = guard.safeText(scene.summary) ?? title;
    if (text) out.push({ id: scene.id, kind: "scene", text, title });
  }
  for (const clue of progress.foundClues) {
    const text = guard.safeText(clue.text);
    if (text) out.push({ id: clue.id, kind: "clue", text });
  }
  return out;
}

function projectSingleLead(
  raw: {
    id: string;
    source: "scenario" | "emergent";
    title: string;
    goal?: string;
    status: string;
    focused: boolean;
    note?: string;
  },
  guard: TextGuard,
): SoloPlayerLead | null {
  const title = guard.safeText(raw.title);
  if (!title) return null;
  const goal = guard.safeText(raw.goal) ?? undefined;
  const note = guard.safeText(raw.note) ?? undefined;
  return {
    id: raw.id,
    source: raw.source,
    title,
    ...(goal ? { goal } : {}),
    status: raw.status,
    focused: raw.focused,
    ...(note ? { note } : {}),
  };
}

export function projectLeads(
  recap: ReturnType<typeof buildAdventureRecap>,
  guard: TextGuard,
): SoloPlayerLead[] {
  const rawLeads = [
    ...(recap.knownLeads ?? []).map((lead) => ({
      id: lead.id,
      source: "scenario" as const,
      title: lead.lead,
      goal: lead.goal,
      status: lead.status,
      focused: lead.focused,
      note: lead.lastUpdate,
    })),
    ...(recap.emergentLeads ?? []).map((lead) => ({
      id: lead.id,
      source: "emergent" as const,
      title: lead.title,
      goal: lead.goal,
      status: lead.status,
      focused: lead.focused,
      note: lead.openQuestion,
    })),
  ];
  return rawLeads
    .map((lead) => projectSingleLead(lead, guard))
    .filter((lead): lead is SoloPlayerLead => lead !== null);
}

export function projectCompletion(
  session: AdventureSession,
  guard: TextGuard,
): SoloPlayerCompletion | null {
  const hasOocFinishIntent = Boolean(
    session.oocExchanges?.some(
      (exchange) =>
        exchange.status === "answered" &&
        exchange.lifecycleIntent === "finish-arc",
    ),
  );
  const pending = selectPendingAdventureCompletion(session, {
    includeUnacknowledged: hasOocFinishIntent,
  });
  if (!pending) return null;
  const heading = guard.safeText(pending.heading);
  const epilogue = guard.safeText(pending.epilogue);
  if (!heading || !epilogue) return null;
  const worldImpacts = pending.worldImpacts
    .map((item) => guard.safeText(item))
    .filter((item): item is string => item !== null);
  const unresolvedConsequences = pending.unresolvedConsequences
    .map((item) => guard.safeText(item))
    .filter((item): item is string => item !== null);
  const continuations = selectAdventureContinuationCandidates(session, {
    sourceOutcomeId: pending.eventId,
  })
    .candidates.map((candidate) => {
      const playerSafeTitle = guard.safeText(candidate.playerSafeTitle);
      const playerSafePremise = guard.safeText(candidate.playerSafePremise);
      const uncertainty = guard.safeText(candidate.uncertainty);
      if (!playerSafeTitle || !playerSafePremise || !uncertainty) return null;
      return {
        id: candidate.id,
        anchorType: candidate.anchorType,
        playerSafeTitle,
        playerSafePremise,
        uncertainty,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
  return {
    eventId: pending.eventId,
    result: pending.result,
    heading,
    epilogue,
    worldImpacts,
    unresolvedConsequences,
    continuations,
  };
}

export function projectPlayerCharacter(
  character: PlayerCharacter,
  guard: TextGuard,
): SoloPlayerCharacterView {
  const name = guard.safeText(character.name) ?? "Adventurer";
  if (character.kind === "canonical") {
    return {
      kind: "canonical",
      name,
      sourceRecordId: character.recordId,
    };
  }
  const description = guard.safeText(character.description) ?? undefined;
  return {
    kind: "provisional",
    name,
    ...(description ? { description } : {}),
  };
}

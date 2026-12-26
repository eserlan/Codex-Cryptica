import {
  buildAdventureRecap,
  createSubstringMatcher,
  formatWorldElapsedMinutes,
  projectPlayScenarioMap,
  projectPlayerClock,
} from "@codex/adventure-engine";
import { derivePinnedPackageMeta } from "#lib/components/oracle/adventure/adventure-package-meta.js";
import type {
  DeriveSoloPlayerViewInput,
  SoloPlayerView,
} from "./solo-player-types.js";
import { createTokenMatcher } from "./solo-player-text.js";
import { resolveSessionProjection } from "./solo-player-session-projection.js";
import { projectOocExchanges } from "./solo-player-conversation.js";
import {
  buildCommittedCorpus,
  projectProvisionalFacts,
  projectKnownPeople,
  collectAllowedPlaceIds,
  projectKnownPlaces,
  projectStateFacts,
  collectBlockedTerms,
} from "./solo-player-knowledge.js";
import {
  projectDiscoveries,
  projectLeads,
  projectCompletion,
  projectPlayerCharacter,
} from "./solo-player-progress.js";
import { projectArtworkByTurn } from "./solo-player-artwork.js";
export type * from "./solo-player-types.js";

const DEFAULT_HEADER_TITLE = "Solo adventure";

/**
 * Single fail-closed player-visibility projection shared across solo surfaces.
 * Never reads `hiddenState`, `worldTime.events`, `causalCommitments`,
 * `turn.hiddenPatch`, `turn.generation`, `turn.dropped`, `contextDiagnostics`,
 * `retrievalFailure`, or raw `ooc.errorMessage`.
 */
export function deriveSoloPlayerView(
  input: DeriveSoloPlayerViewInput,
): SoloPlayerView {
  const { session, sourcePackage = null, artworkReveals = null } = input;
  const { guard, transcript, turnCorpusLower } = resolveSessionProjection(
    session,
    sourcePackage,
  );
  const recap = buildAdventureRecap(session);

  const provisionalFacts = projectProvisionalFacts(session, guard);
  const visibleFactIds = new Set(provisionalFacts.map((fact) => fact.id));
  const corpusLower = buildCommittedCorpus(
    turnCorpusLower,
    session,
    provisionalFacts,
    guard,
  );
  const mentionsInCorpus = createTokenMatcher(corpusLower);
  const knownPeople = projectKnownPeople(
    session,
    visibleFactIds,
    recap.activeCharacters,
    mentionsInCorpus,
    guard,
  );
  const allowedPlaceIds = collectAllowedPlaceIds(session, mentionsInCorpus);
  const knownPlaces = projectKnownPlaces(
    session,
    allowedPlaceIds,
    mentionsInCorpus,
    guard,
  );
  const blockedTerms = collectBlockedTerms(
    session,
    allowedPlaceIds,
    mentionsInCorpus,
  );
  const matchesBlockedTerm = createSubstringMatcher(blockedTerms);

  const headerTitle = guard.safeText(session.title) ?? DEFAULT_HEADER_TITLE;
  const location = guard.safeText(
    recap.location?.text ?? session.visibleState.location?.text,
  );
  const situation = guard.safeText(recap.situation?.text);
  const elapsedMinutes =
    typeof session.worldTime?.elapsedMinutes === "number"
      ? session.worldTime.elapsedMinutes
      : null;
  const { isUnexpandedHorizon } = derivePinnedPackageMeta(sourcePackage);

  return {
    headerTitle,
    pageTitle: `${headerTitle} | Codex Cryptica`,
    accessibleName: location ? `${headerTitle} — ${location}` : headerTitle,
    status: session.status,
    location,
    situation,
    elapsedMinutes,
    elapsedLabel:
      elapsedMinutes !== null
        ? formatWorldElapsedMinutes(elapsedMinutes)
        : null,
    clock: projectPlayerClock(session, sourcePackage),
    isUnexpandedHorizon,
    playerCharacter: projectPlayerCharacter(session.playerCharacter, guard),
    transcript,
    oocExchanges: projectOocExchanges(session, guard),
    knownPeople,
    knownPlaces,
    knownFacts: projectStateFacts(session.visibleState.knownFacts, guard),
    factsHere: projectStateFacts(recap.knownFacts, guard),
    activeCharactersHere: projectStateFacts(recap.activeCharacters, guard),
    objectives: projectStateFacts(recap.objectives, guard),
    provisionalFacts,
    discoveries: projectDiscoveries(sourcePackage, session, guard),
    leads: projectLeads(recap, guard),
    scenarioMap: sourcePackage
      ? projectPlayScenarioMap(sourcePackage, session, {
          revealAllGmSpoilers: false,
        })
      : null,
    artworkByTurn: projectArtworkByTurn(
      session,
      artworkReveals,
      knownPeople,
      knownPlaces,
      matchesBlockedTerm,
      guard,
    ),
    completion: projectCompletion(session, guard, sourcePackage),
  };
}

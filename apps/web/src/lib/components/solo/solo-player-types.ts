import type {
  AdventureJsonV1,
  AdventureSession,
  PlayScenarioMapProjection,
  PlayerCharacter,
  PlayerClockProjection,
  ProvisionalFact,
} from "@codex/adventure-engine";
import type { TurnArtworkReveal } from "#lib/services/adventure/artwork/turn-artwork-reveals.js";
import type { NpcPortraitSelection } from "#lib/services/adventure/artwork/npc-portrait-selection.js";

export interface SoloPlayerDiscovery {
  id: string;
  kind: "clue" | "scene";
  text: string;
  title?: string;
}

export interface SoloPlayerFact {
  id: string;
  kind: ProvisionalFact["kind"];
  name: string;
  summary: string;
  introducedOnTurnId?: string;
  provenance?: "play" | "ooc";
}

export interface SoloPlayerPerson {
  id: string;
  name: string;
  aliases: string[];
  linkedFactIds: string[];
  sourceRecordId?: string;
  presentHere: boolean;
}

export interface SoloPlayerPlace {
  id: string;
  name: string;
  relation?: string;
  aliases: string[];
  isCurrent: boolean;
  sourceRecordId?: string;
}

export interface SoloPlayerLead {
  id: string;
  source: "scenario" | "emergent";
  title: string;
  goal?: string;
  status: string;
  focused: boolean;
  note?: string;
}

export interface SoloPlayerTurn {
  sequence: number;
  playerAction: string;
  narration: string;
  committedAt: string;
  timeAdvance?: { minutes: number; cause: string };
  suggestedActions: string[];
}

export interface SoloPlayerOocExchange {
  id: string;
  question: string;
  answer?: string;
  status: "pending" | "answered" | "failed";
  afterTurnCount: number;
  conflictNotice?: string;
  errorMessage?: string;
}

export type SoloPlayerArtworkSelection =
  | NonNullable<TurnArtworkReveal["location"]>["selection"]
  | NpcPortraitSelection;

export interface SoloPlayerArtworkItem {
  id: string;
  kind: "location" | "npc" | "monster";
  name: string;
  alt: string;
  title: string;
  selection: SoloPlayerArtworkSelection;
}

export interface SoloPlayerTurnArtwork {
  location?: SoloPlayerArtworkItem;
  npcs: SoloPlayerArtworkItem[];
  monsters: SoloPlayerArtworkItem[];
}

export interface SoloPlayerContinuationOption {
  id: string;
  anchorType: string;
  playerSafeTitle: string;
  playerSafePremise: string;
  uncertainty: string;
}

export interface SoloPlayerCompletion {
  eventId: string;
  result: "achieved" | "failed";
  heading: string;
  epilogue: string;
  worldImpacts: string[];
  unresolvedConsequences: string[];
  continuations: SoloPlayerContinuationOption[];
}

export interface SoloPlayerCharacterView {
  kind: PlayerCharacter["kind"];
  name: string;
  description?: string;
  sourceRecordId?: string;
}

export interface SoloPlayerView {
  headerTitle: string;
  pageTitle: string;
  accessibleName: string;
  status: AdventureSession["status"];
  location: string | null;
  situation: string | null;
  elapsedMinutes: number | null;
  elapsedLabel: string | null;
  clock: PlayerClockProjection | null;
  isUnexpandedHorizon: boolean;
  playerCharacter: SoloPlayerCharacterView;
  transcript: SoloPlayerTurn[];
  oocExchanges: SoloPlayerOocExchange[];
  knownPeople: SoloPlayerPerson[];
  knownPlaces: SoloPlayerPlace[];
  knownFacts: Array<{ id: string; text: string }>;
  factsHere: Array<{ id: string; text: string }>;
  activeCharactersHere: Array<{ id: string; text: string }>;
  objectives: Array<{ id: string; text: string }>;
  provisionalFacts: SoloPlayerFact[];
  discoveries: SoloPlayerDiscovery[];
  leads: SoloPlayerLead[];
  scenarioMap: PlayScenarioMapProjection | null;
  artworkByTurn: Record<number, SoloPlayerTurnArtwork>;
  completion: SoloPlayerCompletion | null;
}

export interface DeriveSoloPlayerViewInput {
  session: AdventureSession;
  sourcePackage?: AdventureJsonV1 | null;
  artworkReveals?: ReadonlyMap<number, TurnArtworkReveal> | null;
}

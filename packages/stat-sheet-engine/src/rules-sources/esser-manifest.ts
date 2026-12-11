import type { RulesSourceManifest } from "./types";
import { RulesSourceManifestSchema } from "./types";

/** Pinned ESSER rules version. Rules are bundled, never fetched at runtime. */
export const ESSER_RULES_VERSION = "2.0" as const;

export const ESSER_RULES_URL = "https://esser.pages.dev/" as const;

export const ESSER_MANIFEST: RulesSourceManifest = {
  id: "esser",
  name: "Espen's Super Simple Easy RPG",
  shortName: "ESSER",
  publisher: "Espen",
  repositoryUrl: ESSER_RULES_URL,
  websiteUrl: ESSER_RULES_URL,
  version: ESSER_RULES_VERSION,
  // The rules page gives "April 2026" only; the day is not stated.
  releaseDate: "2026-04-01",
  license: "custom",
  licenseName: "Free to play; author's own rules (no licence stated)",
  licenseUrl: ESSER_RULES_URL,
  attributionNotice:
    "Rules from Espen's Super Simple Easy RPG (ESSER) v2.0, April 2026, https://esser.pages.dev/.",
  upstreamSources: [],
  trademarkGuidance:
    "ESSER is the author's own game. Codex Cryptica links to the canonical rules rather than reproducing them in full.",
  contentBoundaries:
    "Only the core mechanics needed to track and resolve play are encoded: attributes, skill tiers, standard and opposed checks, Strikes and adversary tiers. Example characters and adventure text are not bundled.",
  aiUsageGuardrails:
    "AI features use the compact ESSER rules reference bundled here and the active sheet state. Dice results come from the deterministic rules functions, never from the model.",
};

RulesSourceManifestSchema.parse(ESSER_MANIFEST);

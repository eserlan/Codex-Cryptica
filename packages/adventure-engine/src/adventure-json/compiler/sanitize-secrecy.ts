import type { AdventureJsonSecret, AdventureJsonV1 } from "../schema";
import type { CompilableAdventureScenarioDocument } from "./types";

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function collectSecretPhrases(
  scenario: CompilableAdventureScenarioDocument,
  secrets: readonly AdventureJsonSecret[],
): string[] {
  const raw = [
    scenario.lockedTruth.hiddenTruth,
    scenario.lockedTruth.midpointTurn,
    ...scenario.npcs.flatMap((n) => [
      n.secret,
      n.leverage,
      n.dilemma,
      n.horizon?.stakes,
    ]),
    ...scenario.locations.flatMap((l) => [
      l.leverage,
      l.dilemma,
      l.horizon?.stakes,
    ]),
    ...secrets.map((s) => s.text),
  ];
  const phrases = new Set<string>();
  for (const item of raw) {
    const trimmed = item?.trim();
    if (!trimmed) continue;
    if (trimmed.length >= 12) phrases.add(trimmed);
    for (const sentence of trimmed.split(/(?<=[.!?])\s+/)) {
      const s = sentence.trim();
      if (s.length >= 12) phrases.add(s);
    }
  }
  return [...phrases].sort((a, b) => b.length - a.length);
}

function stripSecrets(text: string, phrases: readonly string[]): string {
  let out = text.replace(/\bsecretly critical\b/gi, "notable");
  for (const phrase of phrases) {
    if (out.toLowerCase().includes(phrase.toLowerCase())) {
      out = out.replace(new RegExp(escapeRegExp(phrase), "gi"), "").trim();
    }
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

function protectCollidingGmRecords<
  T extends {
    visibility?: "player-visible" | "gm-only";
    fieldVisibility?: Record<string, "player-visible" | "gm-only">;
  },
>(
  records: T[],
  labelOf: (r: T) => string | undefined,
  gmFields: Record<string, "gm-only">,
  playerVisibleBlob: string,
): void {
  for (const record of records) {
    const label = labelOf(record)?.trim();
    if (
      record.visibility === "gm-only" &&
      label &&
      playerVisibleBlob.includes(label.toLowerCase())
    ) {
      record.visibility = "player-visible";
      record.fieldVisibility = { ...record.fieldVisibility, ...gmFields };
    }
  }
}

function scrubVisibleSummaries(
  pkg: AdventureJsonV1,
  secretPhrases: readonly string[],
): void {
  if (pkg.description) {
    pkg.description = stripSecrets(pkg.description, secretPhrases) || undefined;
  }
  pkg.premise.background =
    stripSecrets(pkg.premise.background, secretPhrases) || pkg.title;
  pkg.premise.hook =
    stripSecrets(pkg.premise.hook, secretPhrases) || `Explore ${pkg.title}.`;

  for (const loc of pkg.locations) {
    if (loc.visibility === "player-visible") {
      loc.summary = stripSecrets(loc.summary, secretPhrases) || loc.name;
    }
  }
  for (const scene of pkg.scenes) {
    if (scene.visibility !== "player-visible") continue;
    scene.summary = stripSecrets(scene.summary, secretPhrases) || scene.title;
    if (typeof scene.readAloud === "string") {
      scene.readAloud =
        stripSecrets(scene.readAloud, secretPhrases) || undefined;
    }
  }
}

function buildPlayerVisibleBlob(pkg: AdventureJsonV1): string {
  return [
    pkg.title,
    pkg.description ?? "",
    pkg.premise.background,
    pkg.premise.hook,
    ...pkg.locations.map((l) => `${l.name} ${l.summary}`),
    ...pkg.scenes.map((s) => `${s.title} ${s.summary}`),
    ...pkg.clues.map((c) => c.text),
    ...pkg.actors.map((a) => `${a.name} ${a.summary}`),
  ]
    .join(" ")
    .toLowerCase();
}

/**
 * Redacts GM-only secret phrases from player-visible narrative fields and ensures
 * whole-record `gm-only` labels do not collide with player-visible strings.
 */
export function sanitizePackageSecrecy(
  pkg: AdventureJsonV1,
  scenario: CompilableAdventureScenarioDocument,
): void {
  const secretPhrases = collectSecretPhrases(scenario, pkg.secrets);
  scrubVisibleSummaries(pkg, secretPhrases);
  const playerVisibleBlob = buildPlayerVisibleBlob(pkg);

  protectCollidingGmRecords(
    pkg.encounters,
    (e) => e.title,
    {
      description: "gm-only",
      conditions: "gm-only",
      actorIds: "gm-only",
      alternativeSolutions: "gm-only",
    },
    playerVisibleBlob,
  );
  protectCollidingGmRecords(
    pkg.actors,
    (a) => a.name,
    { description: "gm-only", motivation: "gm-only", role: "gm-only" },
    playerVisibleBlob,
  );
}

import { goto } from "$app/navigation";
import { resolve } from "$app/paths";
import type { GeneratedDraft } from "generator-engine/campaign-generator-types";
import { selectRumourForPlay } from "generator-engine/rumour-play-selection";
import type { SelectedAdventureForPlay } from "generator-engine/adventure-play-selection";
import {
  buildReadyAdventureScenario,
  buildRumourScenario,
  rumourAdventureHandoff,
} from "#lib/stores/oracle/rumour-adventure-handoff.svelte.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { systemIdGenerator } from "#lib/utils/runtime-deps.js";
import { IncompleteMaterialisationRollbackError } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import { toExistingEntitySummaries } from "#lib/services/adventure/adventure-graph-materialiser-gateway.js";
import type { MaterialiserEntitySnapshot } from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import { buildOneShotParentCandidates } from "#lib/services/generators/one-shot-materialise-save.js";
import type { ExistingEntitySummary } from "@codex/adventure-engine/materialiser";
import type { OneShotParentCandidate } from "#lib/services/generators/one-shot-materialise-types.js";
import type { CampaignGenerationStage } from "./campaign-generation.svelte.js";
import type { CampaignSaveContext } from "./campaign-generator-save.js";

export function isOneShotReviewStage(
  modalOpen: boolean,
  stage: CampaignGenerationStage,
  draft: GeneratedDraft | null,
): boolean {
  return (
    modalOpen &&
    (stage === "review" || stage === "saving") &&
    draft?.sourceGeneratorId === "one-shot" &&
    Boolean(draft?.oneShot)
  );
}

export function resolveOneShotReviewData(
  active: boolean,
  sameRequestVault: boolean,
  entities: Record<string, MaterialiserEntitySnapshot>,
  leftoverEntityIds: readonly string[] = [],
): {
  existingSummaries: ExistingEntitySummary[];
  parentCandidates: OneShotParentCandidate[];
} {
  if (!active || !sameRequestVault) {
    return { existingSummaries: [], parentCandidates: [] };
  }
  // Entries left by a failed save are deleted before the next one.
  const leftovers = new Set(leftoverEntityIds);
  const existingSummaries = toExistingEntitySummaries(entities).filter(
    (e) => !leftovers.has(e.id),
  );
  return {
    existingSummaries,
    parentCandidates: buildOneShotParentCandidates(existingSummaries),
  };
}

export const CONTEXTUAL_THEME_STYLE = [
  "--color-chrome-bg: var(--color-theme-bg)",
  "--color-chrome-surface: var(--color-theme-surface)",
  "--color-chrome-border: var(--color-theme-border)",
  "--color-chrome-text: var(--color-theme-text)",
  "--color-chrome-muted: color-mix(in srgb, var(--color-theme-text) 85%, var(--color-theme-surface))",
  "--color-chrome-accent: var(--color-theme-primary)",
  "--color-chrome-on-accent: var(--color-theme-on-primary)",
].join("; ");

const BUSINESS_SOURCE_TYPES = new Set(["location", "character", "faction"]);
const SPOILER_SHIELDED_GENERATORS = new Set([
  "adventure",
  "point-crawl",
  "one-shot",
]);

/** Return true when a generated plot should open behind the spoiler shield. */
export function shouldShieldGeneratorSpoilers(
  id: string | null | undefined,
  soloActive: boolean,
  adventureRoute: boolean,
): boolean {
  return (
    (soloActive || adventureRoute) && SPOILER_SHIELDED_GENERATORS.has(id ?? "")
  );
}

/** Map vault entity titles (lowercased) to ids for business matching. */
export function toBusinessExistingTitles(
  entities: Record<string, { title: string }>,
): Map<string, string> {
  return new Map(
    Object.entries(entities).map(
      ([id, e]) => [e.title.trim().toLowerCase(), id] as const,
    ),
  );
}

/** Narrow a contextual vault source entity to the types accepted by business saves. */
export function toBusinessSource(source?: {
  entityId: string;
  entityType: string;
}): CampaignSaveContext["businessSource"] {
  return source && BUSINESS_SOURCE_TYPES.has(source.entityType)
    ? (source as NonNullable<CampaignSaveContext["businessSource"]>)
    : undefined;
}

/** Return the modal header title for the current generation lifecycle stage. */
export function getModalStageTitle(stage: CampaignGenerationStage): string {
  switch (stage) {
    case "configure":
      return "Generate";
    case "generating":
      return "Generating…";
    case "review":
    case "saving":
      return "Review Draft";
    case "saved":
      return "Adventure Saved";
    default:
      return "Error";
  }
}

function formatIncompleteRollbackMessage(
  err: IncompleteMaterialisationRollbackError,
): string {
  const created = err.remainingCreatedIds.length;
  const labels = err.unrevertedLabelEntityIds.length;
  if (created === 0 && labels === 0) {
    return "Could not finish saving and rollback was incomplete; check the original vault for any remaining changes.";
  }
  const entryWord = created === 1 ? "entry" : "entries";
  const labelWord = labels === 1 ? "update" : "updates";
  return `Could not finish saving and rollback was incomplete: ${created} created ${entryWord} and ${labels} reused-entry label ${labelWord} may remain in the original vault.`;
}

function formatShieldedSaveMessage(message: string): string {
  if (/World changed|Active vault changed/i.test(message)) {
    return "World changed while saving this one-shot. Please review and retry.";
  }
  if (/AbortError|aborted/i.test(message)) {
    return "Saving was cancelled before completion. No entries were kept.";
  }
  return "Could not save this adventure. Your draft is preserved; reveal the adventure or retry.";
}

/** Format a save error for display, keeping IncompleteMaterialisationRollbackError counts clear and spoiler-safe. */
export function formatOneShotSaveError(
  err: unknown,
  spoilerShielded = false,
): string {
  if (err instanceof IncompleteMaterialisationRollbackError) {
    return formatIncompleteRollbackMessage(err);
  }
  const message = err instanceof Error ? err.message : String(err);
  return spoilerShielded ? formatShieldedSaveMessage(message) : message;
}

function requirePlayContext(
  draft: GeneratedDraft | null,
  expectedId: "rumour" | "adventure",
  missingCode: string,
): { draft: GeneratedDraft; vaultId: string } {
  const vaultId = oracle.vault.activeVaultId;
  if (
    !draft ||
    draft.sourceGeneratorId !== expectedId ||
    (expectedId === "rumour" && !draft.content)
  ) {
    throw new Error(missingCode);
  }
  // Playing sends campaign and GM context to Oracle; AI Disabled blocks it.
  if (!vaultId || vault.isGuest) throw new Error("oracle-unavailable");
  if (discoveryPolicyStore.aiDisabled) throw new Error("ai-disabled");
  return { draft, vaultId };
}

async function navigateToAdventurePlay(
  prepare: () => void,
  onNavigated: () => void,
): Promise<void> {
  prepare();
  try {
    await goto(resolve("/(app)/adventure"));
    onNavigated();
  } catch (cause) {
    rumourAdventureHandoff.clear();
    throw cause;
  }
}

export async function launchGeneratedRumour(
  draft: GeneratedDraft | null,
  index: number,
  snapshotDraft: (d: GeneratedDraft) => GeneratedDraft,
  onNavigated: () => void,
): Promise<void> {
  const ctx = requirePlayContext(draft, "rumour", "missing-rumour-draft");
  const selected = selectRumourForPlay(
    {
      title: ctx.draft.title,
      content: ctx.draft.content!,
      lore: ctx.draft.lore,
    },
    index,
    undefined,
    ctx.draft.rumourBatchId,
  );
  await navigateToAdventurePlay(
    () =>
      rumourAdventureHandoff.prepare(
        ctx.vaultId,
        selected,
        buildRumourScenario(selected, systemIdGenerator.uuid()),
        snapshotDraft(ctx.draft),
      ),
    onNavigated,
  );
}

export async function launchGeneratedAdventure(
  draft: GeneratedDraft | null,
  selected: SelectedAdventureForPlay,
  resolveActiveDraft: (d: GeneratedDraft) => GeneratedDraft,
  onNavigated: () => void,
): Promise<void> {
  const ctx = requirePlayContext(draft, "adventure", "missing-adventure-draft");
  const activeDraft = resolveActiveDraft(ctx.draft);
  await navigateToAdventurePlay(
    () =>
      rumourAdventureHandoff.prepareAdventure(
        ctx.vaultId,
        selected,
        buildReadyAdventureScenario(selected, systemIdGenerator.uuid()),
        activeDraft,
      ),
    onNavigated,
  );
}

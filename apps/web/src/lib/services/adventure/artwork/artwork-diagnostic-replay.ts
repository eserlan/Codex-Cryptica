import { z } from "zod";
import {
  adventureSessionSchema,
  CURRENT_ADVENTURE_SCHEMA_VERSION,
} from "@codex/adventure-engine";
import {
  ARTWORK_GENRES,
  type ArtworkAsset,
} from "@codex/adventure-artwork-engine";
import {
  artworkDiagnosticContextSchema,
  type ArtworkDiagnosticContext,
} from "./artwork-diagnostic-context";
import type { ArtworkCatalogueReadiness } from "./catalogue-service";
import {
  artworkGenreForTheme,
  artworkThemeForGenre,
  type ArtworkCatalogueGenre,
} from "./artwork-resolver";
import {
  summarizeArtworkCues,
  type ArtworkCueIndicator,
} from "./artwork-cue-summary";

type ReadyCatalogue = Extract<ArtworkCatalogueReadiness, { status: "ready" }>;

const isKnownGenre = (genre: unknown): genre is ArtworkCatalogueGenre =>
  typeof genre === "string" &&
  (ARTWORK_GENRES as readonly string[]).includes(genre);

const visible = adventureSessionSchema.shape.visibleState.pick({
  situation: true,
  location: true,
  activeCharacters: true,
  knownFacts: true,
});
const stateSchema = z.object({
  places: adventureSessionSchema.shape.places.unwrap(),
  currentPlaceId: z.string().min(1).max(160).nullish(),
  visibleState: visible,
  people: adventureSessionSchema.shape.people,
  artwork: z.unknown().optional(),
});
const snapshotSchema = z.object({
  summary: z.object({ schemaVersion: z.number().int().optional() }).optional(),
  schemaVersion: z.number().int().optional(),
  state: z.unknown().optional(),
  delta: z.unknown().optional(),
  stateChanges: z.unknown().optional(),
  artworkContext: z.unknown().optional(),
  theme: z.string().optional(),
  genre: z.string().optional(),
});

type Status =
  | "ready"
  | "limited-context"
  | "missing-context"
  | "unknown-genre"
  | "invalid-snapshot"
  | "unsupported-version"
  | "delta-needs-full"
  | "catalogue-unavailable"
  | "disabled";

function emptyReport(status: Status) {
  return {
    status,
    candidates: [] as ReturnType<typeof currentCandidates>,
  };
}

function currentCandidates(
  summary: ArtworkCueIndicator | null,
  catalogue: ReadyCatalogue,
  limited: boolean,
) {
  if (!summary) return [];
  const slots = [
    ...(summary.place
      ? [{ type: "location" as const, slot: summary.place }]
      : []),
    ...(summary.scene ? [{ type: "scene" as const, slot: summary.scene }] : []),
    ...(summary.atmosphere
      ? [{ type: "atmosphere" as const, slot: summary.atmosphere }]
      : []),
    ...summary.npcs.map((slot) => ({ type: "npc" as const, slot })),
    ...(summary.monsters ?? []).map((slot) => ({
      type: "monster" as const,
      slot,
    })),
  ];
  return slots.flatMap(({ type, slot }) => {
    if (!slot?.assessment) return [];
    const candidateId =
      slot.candidateId && catalogue.publicAssetIds.has(slot.candidateId)
        ? slot.candidateId
        : null;
    if (limited && !candidateId) return [];
    return [
      {
        type,
        candidateId,
        candidateQuality: slot.assessment.candidateQuality,
        ...(!limited
          ? {
              outcome: slot.assessment.outcome,
              gap: slot.assessment.gap,
              selectedAssetType: slot.assessment.selectedAssetType,
              reason: slot.assessment.reason,
            }
          : {}),
      },
    ];
  });
}

function hasDuplicateIds(entries: readonly { id: string }[]): boolean {
  return new Set(entries.map((entry) => entry.id)).size !== entries.length;
}

function validCurrentScope(state: z.infer<typeof stateSchema>): boolean {
  if (
    hasDuplicateIds(state.places) ||
    hasDuplicateIds(state.visibleState.activeCharacters) ||
    hasDuplicateIds(state.visibleState.knownFacts)
  )
    return false;
  if (state.currentPlaceId)
    return state.places.some((place) => place.id === state.currentPlaceId);
  return (
    !state.places.length &&
    !state.visibleState.activeCharacters.some((fact) => fact.placeId)
  );
}

function supportedVersion(value: number | undefined): boolean {
  return (
    value === undefined ||
    (value >= 1 && value <= CURRENT_ADVENTURE_SCHEMA_VERSION)
  );
}

function contextVersion(raw: unknown): unknown {
  return raw && typeof raw === "object" && "version" in raw
    ? raw.version
    : undefined;
}

function snapshotTheme(
  data: z.infer<typeof snapshotSchema>,
  explicitTheme?: string,
): string | undefined {
  if (explicitTheme !== undefined) return explicitTheme;
  if (data.theme) return data.theme;
  return isKnownGenre(data.genre)
    ? artworkThemeForGenre[data.genre]
    : undefined;
}

type ParsedState = z.infer<typeof stateSchema>;
type ParsedEnvelope = z.infer<typeof snapshotSchema>;

function checkContext(captured: ArtworkDiagnosticContext): Status | null {
  if (!isKnownGenre(artworkGenreForTheme(captured.theme ?? undefined)))
    return "unknown-genre";
  if (!captured.enabled) return "disabled";
  if (captured.catalogueStatus !== "ready") return "catalogue-unavailable";
  return null;
}

function replaySession(
  state: ParsedState,
  captured?: ArtworkDiagnosticContext,
) {
  return {
    vaultId: "offline-replay",
    ...state,
    currentPlaceId: state.currentPlaceId ?? undefined,
    people: captured?.people ?? state.people,
    artwork: captured ? captured.artwork : state.artwork,
  };
}

function resolvedReport(
  summary: ArtworkCueIndicator | null,
  catalogue: ReadyCatalogue,
  captured?: ArtworkDiagnosticContext,
) {
  return {
    status: captured ? ("ready" as const) : ("limited-context" as const),
    catalogueVersion: catalogue.catalogueVersion,
    capturedCatalogueVersion: captured?.catalogueVersion ?? null,
    candidates: currentCandidates(summary, catalogue, !captured),
  };
}

function resolveState(
  state: ParsedState,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyCatalogue,
  theme: string | undefined,
  captured?: ArtworkDiagnosticContext,
) {
  const session = replaySession(state, captured);
  const summary = summarizeArtworkCues(
    session,
    session.vaultId,
    captured?.entities ?? {},
    true,
    theme,
    assets,
  );
  return resolvedReport(summary, catalogue, captured);
}

function resolveLegacy(
  state: ParsedState,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyCatalogue,
  theme?: string,
) {
  if (!theme) return emptyReport("missing-context");
  if (!isKnownGenre(artworkGenreForTheme(theme)))
    return emptyReport("unknown-genre");
  return resolveState(state, assets, catalogue, theme);
}

function resolveSnapshot(
  state: ParsedState,
  data: ParsedEnvelope,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyCatalogue,
  explicitTheme?: string,
) {
  const raw = data.artworkContext;
  if (raw === undefined)
    return resolveLegacy(
      state,
      assets,
      catalogue,
      snapshotTheme(data, explicitTheme),
    );
  const context = artworkDiagnosticContextSchema.safeParse(raw);
  if (!context.success)
    return emptyReport(
      contextVersion(raw) === 1 ? "invalid-snapshot" : "unsupported-version",
    );
  const problem = checkContext(context.data);
  if (problem) return emptyReport(problem);
  return resolveState(
    state,
    assets,
    catalogue,
    context.data.theme ?? undefined,
    context.data,
  );
}

/** Read one committed current snapshot; a delta or old copy with no authoritative
 * context is not a new demand observation. Never project hidden state or turns. */
export function replayDiagnosticSnapshot(
  input: unknown,
  assets: readonly ArtworkAsset[],
  catalogue: ReadyCatalogue,
  explicitTheme?: string,
) {
  const parsed = snapshotSchema.safeParse(input);
  if (!parsed.success) return emptyReport("invalid-snapshot");
  const data = parsed.data;
  if (
    !supportedVersion(data.schemaVersion) ||
    !supportedVersion(data.summary?.schemaVersion)
  )
    return emptyReport("unsupported-version");
  if (data.delta !== undefined || data.stateChanges !== undefined)
    return emptyReport("delta-needs-full");
  // Compact diagnostics wrap state; full review JSON has state at the top level.
  const state = stateSchema.safeParse(data.state ?? input);
  if (!state.success) return emptyReport("invalid-snapshot");
  if (!validCurrentScope(state.data)) return emptyReport("missing-context");
  return resolveSnapshot(state.data, data, assets, catalogue, explicitTheme);
}

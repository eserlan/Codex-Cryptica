import type { ArtworkAssessment } from "../packages/adventure-artwork-engine/src/artwork-outcomes";
import type { ArtworkAsset } from "../packages/adventure-artwork-engine/src/catalogue";
import { seedArtwork } from "../packages/adventure-artwork-engine/src/catalogue/seed";
import { summarizeArtworkCues } from "../apps/web/src/lib/services/adventure/artwork/artwork-cue-summary";
import { resolveEnvironmentArtwork } from "../apps/web/src/lib/services/adventure/artwork/environment-artwork";
import { currentPlaceSelection } from "../apps/web/src/lib/services/adventure/artwork/current-place-selection";
import {
  selectPresentNpcPortrait,
  resolvePresentMonsterArtwork,
} from "../apps/web/src/lib/services/adventure/artwork/npc-portrait-selection";
import {
  ARTWORK_EVALUATION_FIXTURES,
  type ArtworkEvaluationFixture,
  type SubjectType,
} from "./artwork-evaluation-fixtures";

type Summary = NonNullable<ReturnType<typeof summarizeArtworkCues>>;
type Slot = {
  cues: readonly string[];
  unmappedCues?: readonly string[];
  demographicCues?: readonly string[];
  match: string | null;
  assessment?: ArtworkAssessment;
};

function slotArray(slot: Slot | null | undefined): readonly Slot[] {
  return slot ? [slot] : [];
}

function slotsFor(summary: Summary, type: SubjectType): readonly Slot[] {
  return {
    npc: summary.npcs,
    monster: summary.monsters ?? [],
    location: slotArray(summary.place),
    scene: slotArray(summary.scene),
    atmosphere: slotArray(summary.atmosphere),
  }[type];
}

function isCharacter(subject: SubjectType): boolean {
  return subject === "npc" || subject === "monster";
}

type Candidate =
  | ReturnType<typeof selectPresentNpcPortrait>
  | ReturnType<typeof currentPlaceSelection>;

function selectionId(selection: Candidate): string | null {
  if (!selection) return null;
  if (selection.kind === "catalogue") return selection.asset.id;
  // Never include private paths in reports, even for synthetic fixtures.
  return selection.kind;
}

function projectSelection(
  fixture: ArtworkEvaluationFixture,
  catalogue: readonly ArtworkAsset[],
): { selected: string | null; layer: "selector" } {
  const selected = selectFixtureArtwork(fixture, catalogue);
  return { selected, layer: "selector" };
}

function selectFixtureArtwork(
  fixture: ArtworkEvaluationFixture,
  catalogue: readonly ArtworkAsset[],
): string | null {
  const { session, entities, theme, subject } = fixture;
  const vault = session.vaultId;
  switch (subject) {
    case "monster":
      return monsterSelection(fixture, catalogue);
    case "npc":
      return selectionId(
        selectPresentNpcPortrait(
          session,
          vault,
          entities,
          true,
          theme,
          catalogue,
        ),
      );
    case "location":
      return selectionId(
        currentPlaceSelection(session, vault, entities, true, catalogue, theme),
      );
    default:
      return environmentSelection(fixture, catalogue);
  }
}

function monsterSelection(
  fixture: ArtworkEvaluationFixture,
  catalogue: readonly ArtworkAsset[],
): string | null {
  const { session, entities, theme } = fixture;
  const selection =
    [
      ...resolvePresentMonsterArtwork(
        session,
        session.vaultId,
        entities,
        true,
        theme,
        catalogue,
      ),
    ].find((resolution) => resolution.selection)?.selection ?? null;
  return selectionId(selection);
}

function environmentSelection(
  fixture: ArtworkEvaluationFixture,
  catalogue: readonly ArtworkAsset[],
): string | null {
  const { session, entities, theme, subject } = fixture;
  const environment = resolveEnvironmentArtwork(
    session,
    session.vaultId,
    entities,
    true,
    catalogue,
    theme,
  );
  return selectionId(
    environment?.[subject === "scene" ? "scene" : "atmosphere"]?.selection ??
      null,
  );
}

function safeReportedMatch(match: string | null): string | null {
  if (match === null) return null;
  if (match.startsWith("vault:")) return "vault";
  if (match.startsWith("snapshot:")) return "snapshot";
  return match;
}

type Expected = ArtworkEvaluationFixture["expected"];

function hasIncompatibleCue(expected: Expected, chosen: ArtworkAsset): boolean {
  const assetCues = [
    ...chosen.primaryCues,
    ...chosen.settingCues,
    ...(chosen.demographicCues ?? []),
  ];
  return (
    expected.incompatibleCues?.some((cue) => assetCues.includes(cue)) ?? false
  );
}

function hasHardConflict(
  fixture: ArtworkEvaluationFixture,
  chosen: ArtworkAsset | undefined,
): boolean {
  if (!chosen) return false;
  const { expected, subject } = fixture;
  return [
    expected.incompatibleIds?.includes(chosen.id),
    hasIncompatibleCue(expected, chosen),
    creatureReceivedNpc(subject, chosen),
  ].some(Boolean);
}

function creatureReceivedNpc(
  subject: SubjectType,
  chosen: ArtworkAsset,
): boolean {
  return subject === "monster" && chosen.type === "npc";
}

function isFallback(
  fixture: ArtworkEvaluationFixture,
  selected: string,
  chosen: ArtworkAsset | undefined,
): boolean {
  return [
    fixture.expected.fallbacks?.includes(selected),
    isSceneLocationFallback(fixture.subject, chosen),
  ].some(Boolean);
}

function isSceneLocationFallback(
  subject: SubjectType,
  chosen: ArtworkAsset | undefined,
): boolean {
  return subject === "scene" && chosen?.type === "location";
}

function classifyDecision(
  fixture: ArtworkEvaluationFixture,
  selected: string | null,
  chosen: ArtworkAsset | undefined,
): "suitable" | "fallback" | "abstained" | "unsuitable" {
  if (selected === null) return "abstained";
  if (fixture.expected.suitable.includes(selected)) return "suitable";
  if (isFallback(fixture, selected, chosen)) return "fallback";
  return "unsuitable";
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function observeCues(slots: readonly Slot[], expected: Expected) {
  const knownCues = sortedUnique(slots.flatMap((slot) => slot.cues));
  const unmappedCues = sortedUnique(
    slots.flatMap((slot) => slot.unmappedCues ?? []),
  );
  const demographicCues = sortedUnique(
    slots.flatMap((slot) => slot.demographicCues ?? []),
  );
  const cues = sortedUnique([
    ...knownCues,
    ...unmappedCues,
    ...demographicCues,
  ]);
  return {
    cues,
    knownCues,
    unmappedCues,
    demographicCues,
    missingRequired: expected.required.filter((cue) => !cues.includes(cue)),
    detectedOptional: expected.optional.filter((cue) => cues.includes(cue)),
    forbiddenDetected: expected.forbidden.filter((cue) => cues.includes(cue)),
    requiredCueCount: expected.required.length,
  };
}

function crossCategoryCount(subject: SubjectType, summary: Summary): number {
  if (!isCharacter(subject)) return 0;
  return slotsFor(summary, subject === "npc" ? "monster" : "npc").length;
}

function correctSelection(
  expected: Expected,
  selected: string | null,
): boolean {
  if (expected.count === 0) return selected === null;
  const acceptable: readonly (string | null)[] = expected.suitable.length
    ? expected.suitable
    : [null, ...(expected.fallbacks ?? [])];
  return acceptable.includes(selected);
}

const NON_CATALOGUE_GAPS = new Set([
  "not-applicable",
  "detection-failure",
  "unsupported-genre",
]);

function catalogueCoverage(
  expected: Expected,
  catalogue: readonly ArtworkAsset[],
) {
  if (
    expected.suitable.includes("vault") ||
    NON_CATALOGUE_GAPS.has(expected.gap)
  )
    return "not-applicable";
  const approvedIds = new Set(
    catalogue.filter(approvedAsset).map((asset) => asset.id),
  );
  return expected.suitable.some((id) => approvedIds.has(id))
    ? "direct-asset-present"
    : "no-labelled-direct-asset";
}

function approvedAsset(asset: ArtworkAsset): boolean {
  return !asset.withdrawn && asset.review.status === "approved";
}

function observeSelection(
  fixture: ArtworkEvaluationFixture,
  slots: readonly Slot[],
  catalogue: readonly ArtworkAsset[],
) {
  const { selected, layer } = projectSelection(fixture, catalogue);
  const chosen = catalogue.find((asset) => asset.id === selected);
  const reportedMatches = slots.map((slot) => safeReportedMatch(slot.match));
  return {
    selected,
    selectedType: chosen?.type ?? null,
    selectionLayer: layer,
    reportedMatches,
    diagnosticDisagreement: differsFromDiagnostic(
      layer,
      selected,
      reportedMatches,
    ),
    hardConflict: hasHardConflict(fixture, chosen),
    outcome: classifyDecision(fixture, selected, chosen),
    selectionCorrect: correctSelection(fixture.expected, selected),
    coverage: catalogueCoverage(fixture.expected, catalogue),
  };
}

function differsFromDiagnostic(
  layer: "selector",
  selected: string | null,
  matches: readonly (string | null)[],
): boolean {
  return layer === "selector" && selected !== (matches[0] ?? null);
}

function preClassificationPass(checks: readonly boolean[]): boolean {
  return checks.every(Boolean);
}

function assessmentGap(assessment: ArtworkAssessment): string {
  if (assessment.reason === "unknown-genre") return "unsupported-genre";
  return assessment.gap === "not-evaluable" ? "not-applicable" : assessment.gap;
}

function observeClassification(slots: readonly Slot[]) {
  const assessment = slots[0]?.assessment;
  if (assessment)
    return {
      observedGap: assessmentGap(assessment),
      observedOutcome: assessment.outcome,
    };
  return {
    observedGap: slots.length ? null : "not-applicable",
    observedOutcome: null,
  };
}

export function evaluateArtworkFixture(
  fixture: ArtworkEvaluationFixture,
  catalogue: readonly ArtworkAsset[] = seedArtwork,
) {
  const { session, entities, theme, subject, expected } = fixture;
  const summary = summarizeArtworkCues(
    session,
    session.vaultId,
    entities,
    true,
    theme,
    catalogue,
  );
  if (!summary)
    throw new Error(`No diagnostic summary for fixture ${fixture.id}`);
  const slots = slotsFor(summary, subject);
  const cueResult = observeCues(slots, expected);
  const selection = observeSelection(fixture, slots, catalogue);
  const crossCategory = crossCategoryCount(subject, summary);
  const genreResolutionCorrect = summary.genre === fixture.expectedGenre;
  return {
    id: fixture.id,
    subject,
    genre: fixture.expectedGenre,
    resolvedGenre: summary.genre,
    genreResolutionCorrect,
    expectedCount: expected.count,
    detectedCount: slots.length,
    crossCategory,
    ...cueResult,
    ...selection,
    expectedSuitable: expected.suitable,
    expectedFallbacks: expected.fallbacks ?? [],
    expectedGap: expected.gap,
    ...observeClassification(slots),
    preClassificationPass: preClassificationPass([
      slots.length === expected.count,
      crossCategory === 0,
      cueResult.missingRequired.length === 0,
      cueResult.forbiddenDetected.length === 0,
      selection.selectionCorrect,
      !selection.diagnosticDisagreement,
      genreResolutionCorrect,
    ]),
    reason: expected.reason,
  };
}

type FixtureResult = ReturnType<typeof evaluateArtworkFixture>;

function ratio(numerator: number, denominator: number) {
  return {
    numerator,
    denominator,
    rate: denominator ? numerator / denominator : null,
  };
}

function metrics(rows: readonly FixtureResult[]) {
  const tp = rows.reduce(
    (sum, row) => sum + Math.min(row.expectedCount, row.detectedCount),
    0,
  );
  const predicted = rows.reduce(
    (sum, row) => sum + row.detectedCount + row.crossCategory,
    0,
  );
  const expected = rows.reduce((sum, row) => sum + row.expectedCount, 0);
  const required = rows.reduce((sum, row) => sum + row.requiredCueCount, 0);
  const omitted = rows.reduce(
    (sum, row) => sum + row.missingRequired.length,
    0,
  );
  const selected = rows.filter((row) => row.selected !== null);
  const direct = rows.filter((row) => row.coverage === "direct-asset-present");
  const classified = rows.filter((row) => row.observedGap !== null);
  return {
    fixtures: rows.length,
    detectionPrecision: ratio(tp, predicted),
    detectionRecall: ratio(tp, expected),
    subjectOmissions: expected - tp,
    genreResolutionAccuracy: ratio(
      rows.filter((row) => row.genreResolutionCorrect).length,
      rows.length,
    ),
    wrongCategoryDetections: rows.reduce(
      (sum, row) => sum + row.crossCategory,
      0,
    ),
    requiredCueRecall: ratio(required - omitted, required),
    forbiddenCueCases: rows.filter((row) => row.forbiddenDetected.length > 0)
      .length,
    suitableSelectionRate: ratio(
      selected.filter((row) => row.outcome === "suitable").length,
      selected.length,
    ),
    selectionDecisionAccuracy: ratio(
      rows.filter((row) => row.selectionCorrect).length,
      rows.length,
    ),
    preClassificationPassRate: ratio(
      rows.filter((row) => row.preClassificationPass).length,
      rows.length,
    ),
    directAssetReuse: ratio(
      direct.filter((row) => row.outcome === "suitable").length,
      direct.length,
    ),
    hardConflictRate: ratio(
      selected.filter((row) => row.hardConflict).length,
      selected.length,
    ),
    fallbackRate: ratio(
      selected.filter((row) => row.outcome === "fallback").length,
      selected.length,
    ),
    diagnosticDisagreements: rows.filter((row) => row.diagnosticDisagreement)
      .length,
    gapReasonAccuracy: ratio(
      classified.filter((row) => row.observedGap === row.expectedGap).length,
      classified.length,
    ),
    gapReasonCoverage: ratio(classified.length, rows.length),
  };
}

export function evaluateArtworkCorpus(
  fixtures: readonly ArtworkEvaluationFixture[] = ARTWORK_EVALUATION_FIXTURES,
  catalogue: readonly ArtworkAsset[] = seedArtwork,
) {
  const results = fixtures.map((fixture) =>
    evaluateArtworkFixture(fixture, catalogue),
  );
  const subjects: SubjectType[] = [
    "npc",
    "monster",
    "location",
    "scene",
    "atmosphere",
  ];
  const genres = [...new Set(results.map((row) => row.genre))].sort();
  const inventory = catalogue.filter(approvedAsset);
  return {
    inventory: {
      total: inventory.length,
      bySubject: Object.fromEntries(
        subjects.map((subject) => [
          subject,
          inventory.filter((asset) => asset.type === subject).length,
        ]),
      ),
    },
    overall: metrics(results),
    bySubject: Object.fromEntries(
      subjects.map((subject) => [
        subject,
        metrics(results.filter((row) => row.subject === subject)),
      ]),
    ),
    byGenre: Object.fromEntries(
      genres.map((genre) => [
        genre,
        metrics(results.filter((row) => row.genre === genre)),
      ]),
    ),
    results,
  };
}

if (import.meta.main) {
  console.log(JSON.stringify(evaluateArtworkCorpus(), null, 2));
}

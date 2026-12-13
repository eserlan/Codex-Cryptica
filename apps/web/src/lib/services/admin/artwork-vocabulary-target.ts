import {
  getBundledArtworkVocabulary,
  type ArtworkVocabulary,
} from "@codex/adventure-artwork-engine/vocabulary";
import type {
  ArtworkVocabularyService,
  EnvironmentState,
  VocabularyEnvironment,
} from "./artwork-vocabulary";

export interface VocabularyTarget {
  environment: VocabularyEnvironment;
  fingerprint: string | null;
  hasStagingRelease: boolean;
  note: string;
}

const releaseNotes = {
  stagingFallback:
    "No production release is published, so the staging release is used here.",
  stagingManual: "Using the staging vocabulary release.",
  prodMissing:
    "No production release is published, so the built-in tags are used here.",
  unhealthyProd:
    "The production release does not fit this catalogue, so the built-in tags are used here.",
  unhealthyStaging:
    "The staging release does not fit this catalogue, so the built-in tags are used here.",
  unreadableProd:
    "Could not read the production release, so the built-in tags are used here.",
  unreadableStaging:
    "Could not read the staging release, so the built-in tags are used here.",
} as const;

function targetForEnvironment(
  environment: VocabularyEnvironment,
  state: EnvironmentState | undefined,
  hasStagingRelease: boolean,
  noteWhenHealthy: string,
  noteWhenMissing: string,
  noteWhenUnhealthy: string,
): VocabularyTarget {
  if (!state?.fingerprint) {
    return {
      environment,
      fingerprint: null,
      hasStagingRelease,
      note: noteWhenMissing,
    };
  }
  return {
    environment,
    fingerprint: state.healthy ? state.fingerprint : null,
    hasStagingRelease,
    note: state.healthy ? noteWhenHealthy : noteWhenUnhealthy,
  };
}

/**
 * Picks which vocabulary snapshot `ArtworkCuration` evaluates against:
 * `prod` when healthy; `staging` automatically when `prod` has no release
 * and `staging` is healthy; otherwise bundled.
 */
export function resolveVocabularyTarget(
  environments: readonly EnvironmentState[],
  preferred: VocabularyEnvironment | null = null,
): VocabularyTarget {
  const prod = environments.find((e) => e.environment === "prod");
  const staging = environments.find((e) => e.environment === "staging");
  const hasProd = Boolean(prod?.fingerprint);
  const hasStaging = Boolean(staging?.fingerprint);

  const stagingTarget = () =>
    targetForEnvironment(
      "staging",
      staging,
      true,
      hasProd ? releaseNotes.stagingManual : releaseNotes.stagingFallback,
      "",
      releaseNotes.unhealthyStaging,
    );
  const prodTarget = (noteWhenMissing: string) =>
    targetForEnvironment(
      "prod",
      prod,
      hasStaging,
      "",
      noteWhenMissing,
      releaseNotes.unhealthyProd,
    );

  if (preferred === "staging" && hasStaging) return stagingTarget();
  if (preferred === "prod") return prodTarget(releaseNotes.prodMissing);
  if (prod?.fingerprint && prod.healthy) return prodTarget("");
  if (!hasProd && staging?.fingerprint && staging.healthy)
    return stagingTarget();
  if (hasProd) return prodTarget("");
  if (hasStaging) return stagingTarget();
  return prodTarget("");
}

/** Loads the resolved vocabulary target, falling back to bundled on read failure. */
export async function loadVocabularyTarget(
  vocabularyService: Pick<ArtworkVocabularyService, "vocabularyFor">,
  token: string,
  target: VocabularyTarget,
): Promise<{ vocabulary: ArtworkVocabulary; note: string }> {
  if (target.fingerprint === null) {
    return { vocabulary: getBundledArtworkVocabulary(), note: target.note };
  }
  try {
    return {
      vocabulary: await vocabularyService.vocabularyFor(
        token,
        target.fingerprint,
      ),
      note: target.note,
    };
  } catch {
    return {
      vocabulary: getBundledArtworkVocabulary(),
      note:
        target.environment === "staging"
          ? releaseNotes.unreadableStaging
          : releaseNotes.unreadableProd,
    };
  }
}

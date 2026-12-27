import type { AdventureTurnProposal, HiddenLeakageDiagnostic } from "./types";

export interface HiddenLeakageFinding {
  field: string;
  secretId: string;
}

/** Converts an internal leakage finding into an opaque, leak-safe diagnostic. */
export function classifyHiddenLeakageFinding(
  finding: HiddenLeakageFinding,
): HiddenLeakageDiagnostic {
  if (finding.secretId === "pinned-package-text") {
    return {
      guard: "package-text",
      field: finding.field,
      sourceRef: "pinned-package-text",
    };
  }
  if (finding.secretId === "pinned-package-id") {
    return {
      guard: "package-id",
      field: finding.field,
      sourceRef: "pinned-package-id",
    };
  }
  const sourceRef = finding.secretId.startsWith("historical-anchor-")
    ? "historical-anchor-secret"
    : finding.secretId.startsWith("scenario-")
      ? "scenario-secret"
      : "session-secret";
  return {
    guard: "scenario-secret",
    field: finding.field,
    sourceRef,
  };
}

export function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function strings(value: unknown, path = "root"): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => strings(entry, `${path}[${index}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, entry]) =>
      strings(entry, `${path}.${key}`),
    );
  }
  return [];
}

/**
 * Fields the player can see. The GM-only `hiddenPatch` and `packageEvents` are excluded: copying a
 * secret into hidden state is not a leak.
 */
export function playerFacingStrings(
  proposal: AdventureTurnProposal,
): Array<[string, string]> {
  if (proposal.kind === "complete") {
    const {
      hiddenPatch: _hidden,
      revealSecretIds: _reveals,
      packageEvents: _packageEvents,
      actorEvents: _actorEvents,
      causalCommitments: _commitments,
      clockAdvance: _clockAdvance,
      reachedEndingId: _reachedEndingId,
      provisionalFacts,
      custodyUpdates,
      timeAdvance,
      ...visible
    } = proposal;
    const playerTimeAdvance = timeAdvance
      ? { minutes: timeAdvance.minutes, cause: timeAdvance.cause }
      : undefined;
    return [
      ...strings({
        ...visible,
        ...(playerTimeAdvance ? { timeAdvance: playerTimeAdvance } : {}),
      }),
      ...(provisionalFacts ?? []).flatMap((fact, index) =>
        fact.visibility === "gm-only"
          ? []
          : strings(fact, `root.provisionalFacts[${index}]`),
      ),
      ...(custodyUpdates ?? []).flatMap((entry, index) =>
        entry.visibility === "gm-only"
          ? []
          : strings(entry, `root.custodyUpdates[${index}]`),
      ),
    ];
  }
  return strings(proposal);
}

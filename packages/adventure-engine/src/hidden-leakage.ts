import type { AdventureSession, AdventureTurnProposal } from "./types";
import {
  type HiddenLeakageFinding,
  normalize,
  playerFacingStrings,
} from "./hidden-leakage-fields";
import {
  ensureScenarioSecrets,
  scenarioSecretSources,
} from "./scenario-secret-sources";
import { historicalAnchorSecretSources } from "./historical-secret-sources";
import {
  proposedHiddenSources,
  constrainHiddenSecretVisibility,
} from "./proposed-hidden-sources";
import { proposedPackageSecretTexts } from "./package-leakage";
import { createSubstringMatcher } from "./adventure-json/term-matcher";
import { authorisedRevealedSecretIds } from "./package-secret-authorization";
import {
  compilePackageTextGuard,
  EMPTY_TEXT_GUARD,
  matchesPackageTextGuard,
} from "./package-leakage-guards";

export function detectHiddenLeakage(
  sessionInput: AdventureSession,
  proposal: AdventureTurnProposal,
): HiddenLeakageFinding[] {
  const session = ensureScenarioSecrets(sessionInput);
  const constrainedProposal =
    proposal.kind === "complete"
      ? constrainHiddenSecretVisibility(session, proposal)
      : proposal;
  const fields = playerFacingStrings(constrainedProposal);
  const revealed = new Set(
    constrainedProposal.kind === "complete"
      ? constrainedProposal.revealSecretIds
      : [],
  );
  return detectHiddenTextFields(
    session,
    fields,
    revealed,
    constrainedProposal.kind === "complete"
      ? proposedHiddenSources(session, constrainedProposal)
      : [],
  );
}

export interface PreviewLeakageContext {
  hiddenPatch?: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["hiddenPatch"];
  revealSecretIds?: string[];
  packageEvents?: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["packageEvents"];
  actorEvents?: Extract<
    AdventureTurnProposal,
    { kind: "complete" }
  >["actorEvents"];
}

function emptyPatchList() {
  return { add: [], update: [], removeIds: [] };
}

function emptyVisiblePatch(): Extract<
  AdventureTurnProposal,
  { kind: "complete" }
>["visiblePatch"] {
  return {
    objectives: emptyPatchList(),
    activeCharacters: emptyPatchList(),
    knownFacts: emptyPatchList(),
    relationships: emptyPatchList(),
  };
}

function emptyHiddenPatch(): Extract<
  AdventureTurnProposal,
  { kind: "complete" }
>["hiddenPatch"] {
  return {
    secrets: emptyPatchList(),
    gmThreads: emptyPatchList(),
  };
}

/** Checks partial player-facing text against session and optional same-turn unrevealed secrets. */
export function detectHiddenTextLeakage(
  sessionInput: AdventureSession,
  text: string,
  context?: PreviewLeakageContext,
): HiddenLeakageFinding[] {
  const session = ensureScenarioSecrets(sessionInput);
  if (!context) {
    return detectHiddenTextFields(session, [["root", text]], new Set());
  }
  const proposal: Extract<AdventureTurnProposal, { kind: "complete" }> = {
    kind: "complete",
    narration: text,
    visiblePatch: emptyVisiblePatch(),
    hiddenPatch: context.hiddenPatch ?? emptyHiddenPatch(),
    revealSecretIds: context.revealSecretIds ?? [],
    provisionalFacts: [],
    sourceRecordIds: [],
    ...(context.packageEvents ? { packageEvents: context.packageEvents } : {}),
    ...(context.actorEvents ? { actorEvents: context.actorEvents } : {}),
  };
  const constrained = constrainHiddenSecretVisibility(session, proposal);
  const revealed = new Set(constrained.revealSecretIds);
  const findings = detectHiddenTextFields(
    session,
    [["root", text]],
    revealed,
    proposedHiddenSources(session, constrained),
  );
  const normalizedText = normalize(text);
  for (const secretText of proposedPackageSecretTexts(constrained)) {
    const needle = normalize(secretText);
    if (needle.length >= 3 && normalizedText.includes(needle)) {
      findings.push({ field: "root", secretId: "proposed-package-event" });
    }
  }
  return findings;
}

function detectHiddenTextFields(
  session: AdventureSession,
  fields: Array<[string, string]>,
  revealed: Set<string>,
  proposed: Array<{
    id: string;
    text: string;
    status: "hidden" | "revealed";
  }> = [],
): HiddenLeakageFinding[] {
  const hiddenById = storedHiddenSources(session);
  const hidden = [...hiddenById.values(), ...proposed].filter(
    (secret) =>
      secret.status === "hidden" &&
      (secret.id.startsWith("proposed-") ||
        secret.id.startsWith("gm-provisional-fact:") ||
        !revealed.has(secret.id)),
  );
  const findings: HiddenLeakageFinding[] = [];
  for (const secret of hidden) {
    const needle = normalize(secret.text);
    if (needle.length < 3) continue;
    for (const [field, value] of fields) {
      if (normalize(value).includes(needle)) {
        findings.push({ field, secretId: secret.id });
      }
    }
  }
  return findings;
}

/**
 * Compiles a reveal-aware hidden-text matcher once for repeated projection checks.
 * Excludes secrets authorized via `hiddenState`, `packageProgress.revealedSecretIds`,
 * or committed `turn.revealedSecretIds`.
 */
export function createHiddenTextMatcher(
  sessionInput: AdventureSession,
  options?: {
    extraHiddenTexts?: Iterable<string>;
    packageSecretTexts?: Readonly<Record<string, string>>;
  },
): (text: string) => boolean {
  const session = ensureScenarioSecrets(sessionInput);
  const revealedIds = authorisedRevealedSecretIds(
    session,
    undefined,
    options?.packageSecretTexts,
  );
  const hiddenById = storedHiddenSources(session);
  const sessionNeedles = new Set<string>();
  for (const secret of hiddenById.values()) {
    if (secret.status !== "hidden" || revealedIds.has(secret.id)) continue;
    const needle = normalize(secret.text);
    if (needle.length >= 3) sessionNeedles.add(needle);
  }
  const extraList = options?.extraHiddenTexts
    ? [...options.extraHiddenTexts]
    : [];
  const packageGuard =
    extraList.length > 0
      ? compilePackageTextGuard(extraList)
      : EMPTY_TEXT_GUARD;
  const matchesSession =
    sessionNeedles.size > 0 ? createSubstringMatcher(sessionNeedles) : null;
  if (!matchesSession && packageGuard === EMPTY_TEXT_GUARD) return () => false;
  return (text: string) => {
    const normalized = normalize(text);
    if (!normalized) return false;
    if (
      packageGuard !== EMPTY_TEXT_GUARD &&
      matchesPackageTextGuard(packageGuard, normalized)
    ) {
      return true;
    }
    return Boolean(
      matchesSession && normalized.length >= 3 && matchesSession(normalized),
    );
  };
}

export function revealedSecretIds(
  session: AdventureSession,
  ids: string[],
): string[] {
  const known = new Set([
    ...session.hiddenState.secrets.map((secret) => secret.id),
    ...(session.packageProgress?.revealedSecretIds ?? []),
    ...scenarioSecretSources(session).map((secret) => secret.id),
    ...historicalAnchorSecretSources(session).map((secret) => secret.id),
  ]);
  return ids.filter((id) => known.has(id));
}

function storedHiddenSources(session: AdventureSession) {
  const structuredSecrets = [
    ...scenarioSecretSources(session),
    ...historicalAnchorSecretSources(session),
  ].map((secret) => ({
    id: secret.id,
    text: secret.text,
    status: secret.revealed ? ("revealed" as const) : ("hidden" as const),
  }));
  const gmProvisionalFacts = (session.provisionalFacts ?? [])
    .filter((fact) => fact.visibility === "gm-only")
    .map((fact) => ({
      id: `gm-provisional-fact:${fact.id}`,
      text: fact.summary,
      status: "hidden" as const,
    }));
  return new Map(
    [
      ...session.hiddenState.secrets,
      ...session.hiddenState.gmThreads,
      ...(session.causalCommitments ?? []).map((entry) => ({
        id: entry.id,
        text: entry.summary,
        status: "hidden" as const,
      })),
      ...gmProvisionalFacts,
      ...structuredSecrets,
    ].map((secret) => [secret.id, secret]),
  );
}

import type {
  AdventureSession,
  AdventureTurnProposal,
  CommitMetadata,
  HiddenLeakageDiagnostic,
} from "./types";
import {
  HISTORICAL_ANCHOR_TITLE_SECRET_ID,
  historicalAnchorDateSecretId,
  historicalAnchorEntitySecretId,
} from "./historical-anchor-types";
import {
  createBoundaryMatcher,
  isFreeTextMatchableId,
} from "./adventure-json/term-matcher";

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

function normalize(value: string): string {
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

/** Stable secret IDs for GM-only scenario text, so the reveal lifecycle can use them. */
export const SCENARIO_TRUTH_SECRET_ID = "scenario-baseline-truth";
export const SCENARIO_IF_INVESTIGATED_SECRET_ID = "scenario-if-investigated";
export function scenarioEventSecretId(eventId: string): string {
  return `scenario-event-${eventId.trim()}`;
}

function scenarioSecretSources(
  session: AdventureSession,
): Array<{ id: string; text: string; revealed: boolean }> {
  const items = session.scenarioCollection?.items ?? [];
  return items
    .flatMap((scenario) => [
      {
        id: scenario.secretBindings.truth,
        text: scenario.gmOnly.truth,
        revealed: scenario.revealedSecretIds.includes(
          scenario.secretBindings.truth,
        ),
      },
      ...(scenario.gmOnly.ifInvestigated?.trim() &&
      scenario.secretBindings.ifInvestigated
        ? [
            {
              id: scenario.secretBindings.ifInvestigated,
              text: scenario.gmOnly.ifInvestigated,
              revealed: scenario.revealedSecretIds.includes(
                scenario.secretBindings.ifInvestigated,
              ),
            },
          ]
        : []),
      ...(scenario.pressure?.expectedConsequence?.trim() &&
      scenario.pressure.triggeredAtMinute === undefined
        ? [
            {
              id: `scenario-pressure-${scenario.id}`,
              text: scenario.pressure.expectedConsequence,
              revealed: false,
            },
          ]
        : []),
      ...scenario.events
        .filter((event) => event.visibility === "gm")
        .flatMap((event) => {
          const id = Object.hasOwn(scenario.secretBindings.eventIds, event.id)
            ? scenario.secretBindings.eventIds[event.id]
            : undefined;
          return id
            ? [
                {
                  id,
                  text: event.text,
                  revealed: scenario.revealedSecretIds.includes(id),
                },
              ]
            : [];
        }),
    ])
    .filter((source) => source.text.trim().length > 0);
}

/**
 * Structured scenario secrets live in the collection and are projected into
 * the guard. They are not duplicated into the capped legacy secret array.
 */
export function ensureScenarioSecrets(
  session: AdventureSession,
): AdventureSession {
  return session;
}

/**
 * Fields the player can see. The GM-only `hiddenPatch` and `packageEvents` are excluded: copying a
 * secret into hidden state is not a leak.
 */
function playerFacingStrings(
  proposal: AdventureTurnProposal,
): Array<[string, string]> {
  if (proposal.kind === "complete") {
    const {
      hiddenPatch: _hidden,
      revealSecretIds: _reveals,
      packageEvents: _packageEvents,
      actorEvents: _actorEvents,
      causalCommitments: _commitments,
      timeAdvance,
      ...visible
    } = proposal;
    const playerTimeAdvance = timeAdvance
      ? { minutes: timeAdvance.minutes, cause: timeAdvance.cause }
      : undefined;
    return strings({
      ...visible,
      ...(playerTimeAdvance ? { timeAdvance: playerTimeAdvance } : {}),
    });
  }
  return strings(proposal);
}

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

function addKnownSecretIds(
  ids: readonly string[] | undefined,
  knownSecretIds: Set<string>,
  revealed: Set<string>,
): void {
  for (const id of ids ?? []) {
    if (knownSecretIds.has(id)) revealed.add(id);
  }
}

function collectRevealedFromSession(
  session: AdventureSession | undefined,
  knownSecretIds: Set<string>,
  revealed: Set<string>,
): void {
  if (!session) return;
  for (const secret of session.hiddenState.secrets) {
    knownSecretIds.add(secret.id);
    if (secret.status === "revealed") revealed.add(secret.id);
  }
  addKnownSecretIds(
    session.packageProgress?.revealedSecretIds,
    knownSecretIds,
    revealed,
  );
  for (const turn of session.turns) {
    addKnownSecretIds(turn.revealedSecretIds, knownSecretIds, revealed);
  }
}

function secretIdAuthorization(
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
  packageSecretTexts?: Readonly<Record<string, string>>,
): { knownSecretIds: Set<string>; revealed: Set<string> } {
  const revealed = new Set<string>();
  const knownSecretIds = new Set<string>(Object.keys(packageSecretTexts ?? {}));
  collectRevealedFromSession(session, knownSecretIds, revealed);
  if (proposal?.kind === "complete") {
    addKnownSecretIds(proposal.revealSecretIds, knownSecretIds, revealed);
  }
  return { knownSecretIds, revealed };
}

function authorisedRevealedSecretIds(
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
  packageSecretTexts?: Readonly<Record<string, string>>,
): Set<string> {
  return secretIdAuthorization(session, proposal, packageSecretTexts).revealed;
}

function buildAllowedProvenanceIds(
  meta: CommitMetadata,
  progressEventIds: ReadonlySet<string>,
  knownSecretIds: ReadonlySet<string>,
): Set<string> {
  const allowed = new Set<string>();
  const addNonSecret = (ids?: readonly string[]) => {
    for (const id of ids ?? []) {
      if (id && !knownSecretIds.has(id) && !progressEventIds.has(id)) {
        allowed.add(id);
      }
    }
  };
  addNonSecret(meta.packageVisibleRecordIds);
  addNonSecret(meta.packageNonSecretRecordIds);
  addNonSecret(meta.packageSceneIds);
  addNonSecret(meta.packageActorIds);
  if (meta.packageRecordKinds) {
    for (const [id, kind] of Object.entries(meta.packageRecordKinds)) {
      if (
        id &&
        kind !== "secret" &&
        !knownSecretIds.has(id) &&
        !progressEventIds.has(id)
      ) {
        allowed.add(id);
      }
    }
  }
  return allowed;
}

/** Checks player-facing proposal text against the current pinned package. */
export function detectPackageLeakage(
  proposal: AdventureTurnProposal,
  meta: CommitMetadata,
  session?: AdventureSession,
): HiddenLeakageFinding[] {
  const { knownSecretIds, revealed: revealedIds } = secretIdAuthorization(
    session,
    proposal,
    meta.packageSecretTexts,
  );
  const progressEventIds = new Set(
    (session?.packageProgress?.events ?? []).map((event) => event.id),
  );
  const allowedProvenanceIds = buildAllowedProvenanceIds(
    meta,
    progressEventIds,
    knownSecretIds,
  );
  const packageSceneIdSet = new Set(meta.packageSceneIds ?? []);
  const fields = playerFacingStrings(proposal).filter(
    ([field, value]) =>
      !field.endsWith(".packageSceneId") &&
      !(
        field === "root.sceneTransition.sceneId" && packageSceneIdSet.has(value)
      ) &&
      !field.includes(".sourceRecordIds") &&
      !(
        field.endsWith(".sourceRecordId") &&
        (revealedIds.has(value) || allowedProvenanceIds.has(value))
      ),
  );
  return detectPackageFieldsLeakage(fields, meta, session, proposal);
}

/** Checks partial player-facing text (such as a streamed preview) against pinned package guards. */
export function detectPackageTextLeakage(
  text: string,
  meta: Pick<
    CommitMetadata,
    "packageGmOnlyText" | "packageRecordIds" | "packageSecretTexts"
  >,
  session?: AdventureSession,
): HiddenLeakageFinding[] {
  return detectPackageFieldsLeakage([["root", text]], meta, session);
}

function actorEventSecretTexts(
  events: readonly { note: string; fact?: string }[] | undefined,
): string[] {
  if (!events) return [];
  return events.flatMap((event) =>
    event.fact ? [event.note, event.fact] : [event.note],
  );
}

function proposedPackageSecretTexts(
  proposal?: AdventureTurnProposal,
): string[] {
  if (proposal?.kind !== "complete") return [];
  return [
    ...(proposal.packageEvents ?? []).map((event) => event.note),
    ...actorEventSecretTexts(proposal.actorEvents),
  ];
}

function collectRevealedSecretTexts(
  revealedIds: Set<string>,
  session?: AdventureSession,
  packageSecretTexts?: Record<string, string>,
): Set<string> {
  const revealedTexts = new Set<string>();
  for (const secret of session?.hiddenState.secrets ?? []) {
    if (revealedIds.has(secret.id)) revealedTexts.add(normalize(secret.text));
  }
  for (const [id, text] of Object.entries(packageSecretTexts ?? {})) {
    if (revealedIds.has(id)) revealedTexts.add(normalize(text));
  }
  return revealedTexts;
}

interface CompiledPackageTextGuard {
  readonly shortSecrets: ReadonlySet<string>;
  readonly matchesShortNumeric: (text: string) => boolean;
  readonly matchesLong: (text: string) => boolean;
}

const EMPTY_TEXT_GUARD: CompiledPackageTextGuard = {
  shortSecrets: new Set(),
  matchesShortNumeric: () => false,
  matchesLong: () => false,
};

const compiledPackageTextGuards = new WeakMap<
  readonly string[],
  CompiledPackageTextGuard
>();

function compilePackageTextGuard(
  secrets: readonly string[] | undefined,
): CompiledPackageTextGuard {
  if (!secrets || secrets.length === 0) return EMPTY_TEXT_GUARD;
  const cached = compiledPackageTextGuards.get(secrets);
  if (cached) return cached;

  const longSecrets: string[] = [];
  const shortSecrets = new Set<string>();
  const shortNumericSecrets: string[] = [];
  for (const secret of secrets) {
    const needle = normalize(secret);
    if (!needle) continue;
    if (needle.length < 3) {
      shortSecrets.add(needle);
      if (needle.length >= 2 && /^\d+$/.test(needle))
        shortNumericSecrets.push(needle);
    } else longSecrets.push(needle);
  }
  const compiled: CompiledPackageTextGuard = {
    shortSecrets,
    matchesShortNumeric: createBoundaryMatcher(shortNumericSecrets),
    matchesLong: createBoundaryMatcher(longSecrets),
  };
  compiledPackageTextGuards.set(secrets, compiled);
  return compiled;
}

function matchesPackageTextGuard(
  guard: CompiledPackageTextGuard,
  normalizedText: string,
): boolean {
  return (
    guard.shortSecrets.has(normalizedText) ||
    guard.matchesShortNumeric(normalizedText) ||
    guard.matchesLong(normalizedText)
  );
}

interface CompiledPackageIdGuard {
  readonly plainWordIds: ReadonlySet<string>;
  readonly matchesFreeTextId: (text: string) => boolean;
}

const EMPTY_ID_GUARD: CompiledPackageIdGuard = {
  plainWordIds: new Set(),
  matchesFreeTextId: () => false,
};

const compiledPackageIdGuards = new WeakMap<
  readonly string[],
  CompiledPackageIdGuard
>();

function compilePackageIdGuard(
  ids: readonly string[] | undefined,
): CompiledPackageIdGuard {
  if (!ids || ids.length === 0) return EMPTY_ID_GUARD;
  const cached = compiledPackageIdGuards.get(ids);
  if (cached) return cached;

  const plainWordIds = new Set<string>();
  const freeTextIds: string[] = [];
  for (const id of ids) {
    if (isFreeTextMatchableId(id)) freeTextIds.push(id);
    else {
      const normalized = normalize(id);
      if (normalized) plainWordIds.add(normalized);
    }
  }
  const compiled: CompiledPackageIdGuard = {
    plainWordIds,
    matchesFreeTextId: createBoundaryMatcher(freeTextIds),
  };
  compiledPackageIdGuards.set(ids, compiled);
  return compiled;
}

function matchesPackageIdGuard(
  guard: CompiledPackageIdGuard,
  value: string,
): boolean {
  return (
    guard.plainWordIds.has(normalize(value)) || guard.matchesFreeTextId(value)
  );
}

const scopedPackageTextGuards = new WeakMap<
  readonly string[],
  { readonly revealedKey: string; readonly guard: CompiledPackageTextGuard }
>();

interface ProgressSnapshot {
  readonly eventCount: number;
  readonly lastEventId: string | undefined;
  readonly actorEventCount: number;
  readonly lastActorEventId: string | undefined;
  readonly actorFactCount: number;
}

interface CachedProgressGuards extends ProgressSnapshot {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
}

const EMPTY_PROGRESS_GUARDS: {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
} = {
  textGuard: EMPTY_TEXT_GUARD,
  idGuard: EMPTY_ID_GUARD,
};

const cachedProgressGuards = new WeakMap<
  NonNullable<AdventureSession["packageProgress"]>,
  CachedProgressGuards
>();

function compiledScopedPackageTextGuard(
  meta: Pick<CommitMetadata, "packageGmOnlyText" | "packageSecretTexts">,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): CompiledPackageTextGuard {
  const rawPackageGmOnlyText = meta.packageGmOnlyText;
  if (!rawPackageGmOnlyText || rawPackageGmOnlyText.length === 0) {
    return EMPTY_TEXT_GUARD;
  }
  const revealedIds = authorisedRevealedSecretIds(
    session,
    proposal,
    meta.packageSecretTexts,
  );
  const revealedTexts = collectRevealedSecretTexts(
    revealedIds,
    session,
    meta.packageSecretTexts,
  );
  if (revealedTexts.size === 0) {
    return compilePackageTextGuard(rawPackageGmOnlyText);
  }
  const revealedKey = JSON.stringify([...revealedTexts].sort());
  const cached = scopedPackageTextGuards.get(rawPackageGmOnlyText);
  if (cached && cached.revealedKey === revealedKey) {
    return cached.guard;
  }
  const filtered = rawPackageGmOnlyText.filter(
    (text) => !revealedTexts.has(normalize(text)),
  );
  const guard = compilePackageTextGuard(filtered);
  scopedPackageTextGuards.set(rawPackageGmOnlyText, { revealedKey, guard });
  return guard;
}

function collectStoredProgressInputs(
  progress: NonNullable<AdventureSession["packageProgress"]>,
): { readonly texts: string[]; readonly ids: string[] } {
  const texts: string[] = [];
  const ids: string[] = [];
  for (const event of progress.events ?? []) {
    ids.push(event.id);
    texts.push(event.note);
  }
  for (const event of progress.actorEvents ?? []) {
    ids.push(event.id);
    texts.push(event.note);
    if (event.fact) texts.push(event.fact);
  }
  for (const actor of progress.actors ?? []) {
    texts.push(...actor.facts);
  }
  return { texts, ids };
}

function countActorFacts(
  actors: NonNullable<AdventureSession["packageProgress"]>["actors"],
): number {
  let total = 0;
  for (const actor of actors ?? []) total += actor.facts.length;
  return total;
}

function progressSnapshot(
  progress: NonNullable<AdventureSession["packageProgress"]>,
): ProgressSnapshot | null {
  const events = progress.events ?? [];
  const actorEvents = progress.actorEvents ?? [];
  const actorFactCount = countActorFacts(progress.actors);
  if (events.length === 0 && actorEvents.length === 0 && actorFactCount === 0) {
    return null;
  }
  return {
    eventCount: events.length,
    lastEventId: events.at(-1)?.id,
    actorEventCount: actorEvents.length,
    lastActorEventId: actorEvents.at(-1)?.id,
    actorFactCount,
  };
}

function sameProgressSnapshot(
  cached: ProgressSnapshot | undefined,
  next: ProgressSnapshot,
): boolean {
  return Boolean(
    cached &&
    cached.eventCount === next.eventCount &&
    cached.lastEventId === next.lastEventId &&
    cached.actorEventCount === next.actorEventCount &&
    cached.lastActorEventId === next.lastActorEventId &&
    cached.actorFactCount === next.actorFactCount,
  );
}

function progressGuardsFor(progress?: AdventureSession["packageProgress"]): {
  readonly textGuard: CompiledPackageTextGuard;
  readonly idGuard: CompiledPackageIdGuard;
} {
  if (!progress) return EMPTY_PROGRESS_GUARDS;
  const snapshot = progressSnapshot(progress);
  if (!snapshot) return EMPTY_PROGRESS_GUARDS;
  const cached = cachedProgressGuards.get(progress);
  if (sameProgressSnapshot(cached, snapshot)) return cached!;
  const { texts, ids } = collectStoredProgressInputs(progress);
  const entry: CachedProgressGuards = {
    ...snapshot,
    textGuard: compilePackageTextGuard(texts),
    idGuard: compilePackageIdGuard(ids),
  };
  cachedProgressGuards.set(progress, entry);
  return entry;
}

function packageTextGuards(
  meta: Pick<CommitMetadata, "packageGmOnlyText" | "packageSecretTexts">,
  progressTextGuard: CompiledPackageTextGuard,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): readonly CompiledPackageTextGuard[] {
  const baseGuard = compiledScopedPackageTextGuard(meta, session, proposal);
  const proposedTexts = proposedPackageSecretTexts(proposal);
  const proposedGuard =
    proposedTexts.length > 0
      ? compilePackageTextGuard(proposedTexts)
      : EMPTY_TEXT_GUARD;
  return [baseGuard, progressTextGuard, proposedGuard].filter(
    (guard) => guard !== EMPTY_TEXT_GUARD,
  );
}

function detectPackageFieldsLeakage(
  fields: Array<[string, string]>,
  meta: Pick<
    CommitMetadata,
    "packageGmOnlyText" | "packageRecordIds" | "packageSecretTexts"
  >,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): HiddenLeakageFinding[] {
  const progress = progressGuardsFor(session?.packageProgress);
  return [
    ...packageTextLeakage(
      fields,
      packageTextGuards(meta, progress.textGuard, session, proposal),
    ),
    ...packageIdLeakage(fields, meta.packageRecordIds, progress.idGuard),
  ];
}

function packageTextLeakage(
  fields: Array<[string, string]>,
  guards: readonly CompiledPackageTextGuard[],
): HiddenLeakageFinding[] {
  if (guards.length === 0) return [];
  return fields.flatMap(([field, value]) => {
    const text = normalize(value);
    return guards.some((guard) => matchesPackageTextGuard(guard, text))
      ? [{ field, secretId: "pinned-package-text" }]
      : [];
  });
}

function packageIdLeakage(
  fields: Array<[string, string]>,
  packageRecordIds: CommitMetadata["packageRecordIds"],
  progressGuard: CompiledPackageIdGuard,
): HiddenLeakageFinding[] {
  const packageGuard = compilePackageIdGuard(packageRecordIds);
  if (packageGuard === EMPTY_ID_GUARD && progressGuard === EMPTY_ID_GUARD) {
    return [];
  }
  return fields.flatMap(([field, value]) =>
    matchesPackageIdGuard(packageGuard, value) ||
    matchesPackageIdGuard(progressGuard, value)
      ? [{ field, secretId: "pinned-package-id" }]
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

export function historicalAnchorSecretSources(
  session: AdventureSession,
): Array<{ id: string; text: string; revealed: boolean }> {
  const anchor = session.historicalAnchor;
  if (!anchor) return [];
  const revealed = new Set(anchor.revealedFactIds);
  const sources: Array<{ id: string; text: string; revealed: boolean }> = [
    ...anchor.baseline.relevantEntityRefs.flatMap((ref) =>
      [
        { field: "id", text: ref.recordId },
        { field: "name", text: ref.displayName },
        ...(ref.recordType
          ? [{ field: "type", text: `Type ${ref.recordType}` }]
          : []),
        ...(ref.role ? [{ field: "role", text: `Role ${ref.role}` }] : []),
      ].map(({ field, text }) => ({
        id: historicalAnchorEntitySecretId(ref.recordId, field),
        text,
        revealed: revealed.has(
          historicalAnchorEntitySecretId(ref.recordId, field),
        ),
      })),
    ),
    ...(["start", "end"] as const).flatMap((edge) => {
      const date =
        edge === "start"
          ? anchor.eventInterval.start
          : anchor.eventInterval.end;
      if (!date) return [];
      const fields = [
        { field: "year", text: `Year ${date.year}` },
        ...(date.month !== undefined
          ? [{ field: "month", text: `Month ${date.month}` }]
          : []),
        ...(date.day !== undefined
          ? [{ field: "day", text: `Day ${date.day}` }]
          : []),
        ...(date.unitId
          ? [{ field: "unit", text: `Unit ${date.unitId}` }]
          : []),
        ...(date.anchorId
          ? [{ field: "anchor", text: `Anchor ${date.anchorId}` }]
          : []),
        ...(date.label ? [{ field: "label", text: date.label }] : []),
      ];
      return fields.map(({ field, text }) => {
        const id = historicalAnchorDateSecretId(edge, field);
        return { id, text, revealed: revealed.has(id) };
      });
    }),
    ...(anchor.eventInterval.label
      ? [
          {
            id: historicalAnchorDateSecretId("interval", "label"),
            text: anchor.eventInterval.label,
            revealed: revealed.has(
              historicalAnchorDateSecretId("interval", "label"),
            ),
          },
        ]
      : []),
    ...anchor.baseline.documentedFacts.map((fact) => ({
      id: fact.id,
      text: fact.text,
      revealed: revealed.has(fact.id),
    })),
    {
      id: HISTORICAL_ANCHOR_TITLE_SECRET_ID,
      text: anchor.baseline.title,
      revealed: revealed.has(HISTORICAL_ANCHOR_TITLE_SECRET_ID),
    },
  ];
  return sources.filter((source) => source.text.trim().length > 0);
}

export function historicalAnchorSecretIds(session: AdventureSession): string[] {
  return historicalAnchorSecretSources(session).map((secret) => secret.id);
}

/**
 * Materialization assigns new IDs after the leakage gate. Give proposed
 * hidden additions and updates opaque diagnostic IDs so the same-turn
 * narration cannot copy a newly improvised GM-only identity.
 */
function proposedHiddenSources(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  const commitments = (proposal.causalCommitments ?? []).map(
    (entry, index) => ({
      id: `proposed-commitment-${index}`,
      text: entry.summary,
      status: "hidden" as const,
    }),
  );
  return [
    ...commitments,
    ...proposedSecretSources(proposal.hiddenPatch?.secrets),
    ...proposedThreadSources(session, proposal.hiddenPatch?.gmThreads),
  ];
}

function proposedSecretSources(
  patch:
    | Extract<
        AdventureTurnProposal,
        { kind: "complete" }
      >["hiddenPatch"]["secrets"]
    | undefined,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  if (!patch) return [];
  return [
    ...patch.add.map((secret, index) => ({
      id: `proposed-secret-${index}`,
      text: secret.text,
      status: secret.status,
    })),
    ...patch.update.map((secret) => ({
      id: secret.id,
      text: secret.text,
      status: secret.status,
    })),
  ];
}

function proposedThreadSources(
  session: AdventureSession,
  patch:
    | Extract<
        AdventureTurnProposal,
        { kind: "complete" }
      >["hiddenPatch"]["gmThreads"]
    | undefined,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  if (!patch) return [];
  return [
    ...patch.add.map((thread, index) => ({
      id: `proposed-thread-${index}`,
      text: thread.text,
      status: thread.status,
    })),
    ...patch.update.map((thread) => {
      const previous = session.hiddenState.gmThreads.find(
        (candidate) => candidate.id === thread.id,
      );
      const status: "hidden" | "revealed" =
        previous?.status === "revealed" ? "revealed" : "hidden";
      return {
        id: thread.id,
        text: thread.text,
        // Revealing a legacy thread surfaces a sign, not its full GM truth.
        // Preserve prior revealed knowledge, but keep a newly surfaced thread
        // guarded for this turn.
        status,
      };
    }),
  ];
}

/**
 * Secret visibility is a persisted-state transition, not model-authored data.
 * New secrets start hidden; existing secrets keep their state unless an
 * existing ID is explicitly revealed in this turn.
 */
export function constrainHiddenSecretVisibility(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
): Extract<AdventureTurnProposal, { kind: "complete" }> {
  if (!proposal.hiddenPatch?.secrets) return proposal;

  const secrets = proposal.hiddenPatch.secrets;
  const revealIds = new Set(proposal.revealSecretIds);
  const storedById = new Map(
    session.hiddenState.secrets.map((secret) => [secret.id, secret]),
  );

  return {
    ...proposal,
    hiddenPatch: {
      ...proposal.hiddenPatch,
      secrets: {
        ...secrets,
        add: secrets.add.map((secret) => ({ ...secret, status: "hidden" })),
        update: secrets.update.map((secret) => ({
          ...secret,
          status:
            storedById.get(secret.id)?.status === "revealed" ||
            revealIds.has(secret.id)
              ? "revealed"
              : "hidden",
        })),
      },
    },
  };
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
  const structuredSecrets = [
    ...scenarioSecretSources(session),
    ...historicalAnchorSecretSources(session),
  ].map((secret) => ({
    id: secret.id,
    text: secret.text,
    status: secret.revealed ? ("revealed" as const) : ("hidden" as const),
  }));
  const hiddenById = new Map(
    [
      ...session.hiddenState.secrets,
      ...session.hiddenState.gmThreads,
      ...(session.causalCommitments ?? []).map((entry) => ({
        id: entry.id,
        text: entry.summary,
        status: "hidden" as const,
      })),
      ...structuredSecrets,
    ].map((secret) => [secret.id, secret]),
  );
  const hidden = [...hiddenById.values(), ...proposed].filter(
    (secret) =>
      secret.status === "hidden" &&
      (secret.id.startsWith("proposed-") || !revealed.has(secret.id)),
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

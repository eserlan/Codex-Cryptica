import {
  ArtworkIdentityRequestSchema,
  NPC_VISUAL_IDENTITY_PROMPT_VERSION,
  NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
  normalizeAdminActor,
  type AdminNpcVisualIdentity,
  type AdminNpcVisualIdentityMeta,
  type NpcIdentityCandidateInput,
  type NpcVisualIdentityFallbackReason,
  type ProposalIdentityContextData,
} from "../../../../packages/schema/src/admin-artwork";
import {
  buildNpcVisualIdentityMessages,
  extractExplicitAncestry,
  getNpcVisualIdentityJsonSchema,
  validateNpcPortraitEnrichment,
  type IdentityValidationContext,
  type NpcIdentityCandidateData,
} from "../../../../packages/schema/src/npc-portrait-identity";
import { appendAuditEntry } from "./admin-audit";
import {
  fail,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import {
  DEFAULT_FEATURE_FLAGS,
  readFeatureFlags,
  resolveFlagEnvironment,
} from "./feature-flags";
import { createProviderResolver } from "./llm/provider-resolver";
import type { LlmMessage, LlmUsage } from "./llm/types";
import { enforceAdminArtworkGenerateRateLimit } from "./rate-limiting";

export const IDENTITY_TIMEOUT_MS = 30_000;
export const IDENTITY_PRIMARY_TIMEOUT_MS = 20_000;
export const MAX_IDENTITY_ATTEMPTS = 2;
const MAX_IDENTITY_BODY_BYTES = 12 * 1024;
const MIN_REPAIR_BUDGET_MS = 150;

function providerAttemptTimeoutMs(
  remainingMs: number,
  hasBothProviders: boolean,
): number {
  if (!hasBothProviders) return Math.max(1, remainingMs);
  return Math.max(
    1,
    Math.min(IDENTITY_PRIMARY_TIMEOUT_MS, Math.floor((remainingMs * 2) / 3)),
  );
}

export type EnrichNpcIdentityResult =
  | {
      readonly status: "ready";
      readonly prompt: string;
      readonly identity: AdminNpcVisualIdentity;
      readonly meta: AdminNpcVisualIdentityMeta;
    }
  | {
      readonly status: "fallback";
      readonly prompt: null;
      readonly identity: null;
      readonly meta: AdminNpcVisualIdentityMeta;
    }
  | {
      readonly status: "aborted";
    };

export interface EnrichNpcIdentityAttemptTelemetry {
  readonly attempt: number;
  readonly modelKey: string;
  readonly usage?: LlmUsage;
  readonly latencyMs: number;
  readonly valid: boolean;
  readonly issues?: readonly string[];
}

export interface EnrichNpcIdentityDeps {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  readonly onAttempt?: (telemetry: EnrichNpcIdentityAttemptTelemetry) => void;
  readonly enforceAncestryConflicts?: boolean;
  readonly request?: Request;
}

function fallbackResult(
  fallbackReason: NpcVisualIdentityFallbackReason,
  fallbackDetails?: readonly string[],
): EnrichNpcIdentityResult {
  return {
    status: "fallback",
    prompt: null,
    identity: null,
    meta: {
      schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
      promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
      source: "fallback",
      fallbackReason,
      ...(fallbackDetails && fallbackDetails.length > 0
        ? { fallbackDetails: [...fallbackDetails] }
        : {}),
    },
  };
}

const UNCONFIGURED_REASONS = new Set([
  "missing-openai-api-key",
  "missing-gemini-api-key",
  "no-model-available",
  "primary-unavailable-or-incapable",
]);

function classifySingleReason(
  reason: string | undefined,
): NpcVisualIdentityFallbackReason {
  if (reason === "timeout") return "timeout";
  if (UNCONFIGURED_REASONS.has(reason ?? "")) return "unconfigured";
  if (
    reason === "structured-output-invalid" ||
    reason === "structured-output-schema-mismatch"
  ) {
    return "validation-failed";
  }
  return "upstream-error";
}

function classifyOutcomeFailure(
  reason: string | undefined,
  fallbackReason: string | undefined,
  timeoutAborted: boolean,
): NpcVisualIdentityFallbackReason {
  if (timeoutAborted || reason === "timeout" || fallbackReason === "timeout") {
    return "timeout";
  }
  if (
    UNCONFIGURED_REASONS.has(reason ?? "") &&
    fallbackReason &&
    !UNCONFIGURED_REASONS.has(fallbackReason)
  ) {
    return classifySingleReason(fallbackReason);
  }
  return classifySingleReason(reason);
}

function toProposalInput(candidate: NpcIdentityCandidateData) {
  return {
    type: "npc",
    genre: candidate.genre,
    archetype: candidate.archetype,
    requiredPrimary: candidate.requiredPrimary,
    requiredDemographic: candidate.requiredDemographic,
    optionalCues: candidate.optionalCues,
    ...(candidate.identityContext
      ? { identityContext: candidate.identityContext }
      : {}),
  };
}

function toEngineCandidate(candidate: {
  proposal: {
    genre: string;
    archetype: string;
    requiredPrimary: string[];
    requiredDemographic: string[];
    optionalCues: string[];
    identityContext?: ProposalIdentityContextData;
  };
  composition: NpcIdentityCandidateInput["composition"];
  clauses?: NpcIdentityCandidateInput["clauses"];
  previousIdentitySummary?: string;
  collectionSummary?: string;
  preservedIdentity?: AdminNpcVisualIdentity;
}): NpcIdentityCandidateData {
  return {
    genre: candidate.proposal.genre,
    archetype: candidate.proposal.archetype,
    requiredPrimary: candidate.proposal.requiredPrimary,
    requiredDemographic: candidate.proposal.requiredDemographic,
    optionalCues: candidate.proposal.optionalCues,
    ...(candidate.proposal.identityContext
      ? { identityContext: candidate.proposal.identityContext }
      : {}),
    composition: candidate.composition,
    ...(candidate.clauses ? { clauses: candidate.clauses } : {}),
    ...(candidate.previousIdentitySummary
      ? { previousSummary: candidate.previousIdentitySummary }
      : {}),
    ...(candidate.collectionSummary
      ? { collectionSummary: candidate.collectionSummary }
      : {}),
    ...(candidate.preservedIdentity
      ? { preservedIdentity: candidate.preservedIdentity }
      : {}),
  };
}

function buildRepairMessages(
  messages: LlmMessage[],
  content: unknown,
  issues: readonly string[],
): LlmMessage[] {
  return [
    ...messages,
    {
      role: "assistant",
      content: JSON.stringify(content).slice(0, 2800),
    },
    {
      role: "user",
      content: `Your previous JSON failed portrait enrichment validation: ${issues.join("; ")}. Return a corrected JSON object with "prompt" (120-1,400 chars cohesive 3:4 portrait prose ending with "No text, watermarks, borders or UI.") and "identity" (under 1,400 bytes) matching all constraints.`,
    },
  ];
}

type FailedAdaptorResult = Extract<
  Awaited<
    ReturnType<ReturnType<typeof createProviderResolver>["resolve"]>
  >["result"],
  { ok: false }
>;

function outcomeFailureResult(
  result: FailedAdaptorResult,
  fallbackReason: string | undefined,
  callerAborted: boolean,
  timeoutAborted: boolean,
): EnrichNpcIdentityResult {
  if (callerAborted) return { status: "aborted" };
  if (timeoutAborted) return fallbackResult("timeout");
  if (result.reason === "aborted") return { status: "aborted" };
  return fallbackResult(
    classifyOutcomeFailure(result.reason, fallbackReason, false),
  );
}

async function attemptIdentityResolution(options: {
  readonly resolver: ReturnType<typeof createProviderResolver>;
  readonly messages: LlmMessage[];
  readonly schema: Record<string, unknown>;
  readonly combinedSignal: AbortSignal;
  readonly callerSignal: AbortSignal | undefined;
  readonly timeoutSignal: AbortSignal;
  readonly attemptTimeoutMs: number;
  readonly attempt: number;
  readonly now: () => number;
  readonly proposal: ReturnType<typeof toProposalInput>;
  readonly validationContext: IdentityValidationContext;
  readonly onAttempt?: (telemetry: EnrichNpcIdentityAttemptTelemetry) => void;
}): Promise<
  | { readonly kind: "done"; readonly result: EnrichNpcIdentityResult }
  | {
      readonly kind: "retry";
      readonly repairMessages: LlmMessage[];
      readonly issues: readonly string[];
    }
> {
  const startedAt = options.now();
  const outcome = await options.resolver.resolve(
    {
      operation: "artwork-identity",
      messages: options.messages,
      schema: options.schema,
      signal: options.combinedSignal,
      timeoutMs: options.attemptTimeoutMs,
    },
    "admin",
  );
  const latencyMs = Math.max(0, options.now() - startedAt);
  if (!outcome.result.ok) {
    return {
      kind: "done",
      result: outcomeFailureResult(
        outcome.result,
        outcome.fallbackReason,
        Boolean(options.callerSignal?.aborted),
        options.timeoutSignal.aborted,
      ),
    };
  }
  const modelKey = outcome.modelKey ?? outcome.result.response.modelKey;
  const validation = validateNpcPortraitEnrichment(
    outcome.result.response.content,
    options.proposal,
    options.validationContext,
  );
  options.onAttempt?.({
    attempt: options.attempt,
    modelKey,
    usage: outcome.result.response.usage,
    latencyMs,
    valid: validation.ok,
    ...(validation.ok ? {} : { issues: validation.issues }),
  });
  if (validation.ok) {
    return {
      kind: "done",
      result: {
        status: "ready",
        prompt: validation.value.prompt,
        identity: validation.value.identity,
        meta: {
          schemaVersion: NPC_VISUAL_IDENTITY_SCHEMA_VERSION,
          promptVersion: NPC_VISUAL_IDENTITY_PROMPT_VERSION,
          source: "llm",
          model: modelKey,
        },
      },
    };
  }
  return {
    kind: "retry",
    repairMessages: buildRepairMessages(
      options.messages,
      outcome.result.response.content,
      validation.issues,
    ),
    issues: validation.issues,
  };
}

async function runIdentityAttempts(options: {
  readonly resolver: ReturnType<typeof createProviderResolver>;
  readonly initialMessages: LlmMessage[];
  readonly schema: Record<string, unknown>;
  readonly combinedSignal: AbortSignal;
  readonly callerSignal: AbortSignal | undefined;
  readonly timeoutSignal: AbortSignal;
  readonly deadline: number;
  readonly now: () => number;
  readonly hasBothProviders: boolean;
  readonly proposal: ReturnType<typeof toProposalInput>;
  readonly validationContext: IdentityValidationContext;
  readonly onAttempt?: (telemetry: EnrichNpcIdentityAttemptTelemetry) => void;
}): Promise<EnrichNpcIdentityResult> {
  let messages = options.initialMessages;
  let lastIssues: readonly string[] | undefined;
  for (let attempt = 1; attempt <= MAX_IDENTITY_ATTEMPTS; attempt += 1) {
    const remainingMs = options.deadline - options.now();
    if (options.callerSignal?.aborted) return { status: "aborted" };
    if (options.timeoutSignal.aborted || remainingMs <= 0) {
      return fallbackResult("timeout");
    }

    const step = await attemptIdentityResolution({
      resolver: options.resolver,
      messages,
      schema: options.schema,
      combinedSignal: options.combinedSignal,
      callerSignal: options.callerSignal,
      timeoutSignal: options.timeoutSignal,
      attemptTimeoutMs: providerAttemptTimeoutMs(
        remainingMs,
        options.hasBothProviders,
      ),
      attempt,
      now: options.now,
      proposal: options.proposal,
      validationContext: options.validationContext,
      onAttempt: options.onAttempt,
    });
    if (step.kind === "done") return step.result;
    lastIssues = step.issues;
    if (
      attempt >= MAX_IDENTITY_ATTEMPTS ||
      options.deadline - options.now() <= MIN_REPAIR_BUDGET_MS
    ) {
      return fallbackResult("validation-failed", lastIssues);
    }
    messages = step.repairMessages;
  }
  return fallbackResult("validation-failed", lastIssues);
}

/**
 * Generates and semantically validates an NPC visual identity using the worker LLM
 * pipeline (`luna-fast` primary with a 20 s cap, `gemini-flash-lite` fallback
 * in the remaining budget) with at most one targeted repair retry within a 30 s
 * total budget, falling back cleanly on failure.
 */
export async function enrichNpcVisualIdentity(
  rawCandidate: Parameters<typeof toEngineCandidate>[0],
  env: AdminArtworkEnv,
  deps: EnrichNpcIdentityDeps = {},
): Promise<EnrichNpcIdentityResult> {
  if (deps.signal?.aborted) return { status: "aborted" };
  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
    return fallbackResult("unconfigured");
  }

  const enforceAncestryConflicts =
    deps.enforceAncestryConflicts ??
    (env.FEATURE_FLAGS
      ? (await readFeatureFlags(env, resolveFlagEnvironment(deps.request)))
          .npcAncestryConflicts
      : DEFAULT_FEATURE_FLAGS.npcAncestryConflicts);
  if (deps.signal?.aborted) return { status: "aborted" };

  const now = deps.now ?? Date.now;
  const totalBudgetMs = Math.max(1, deps.timeoutMs ?? IDENTITY_TIMEOUT_MS);
  const timeoutController = new AbortController();
  const budgetTimer = setTimeout(() => {
    timeoutController.abort(new DOMException("Timeout", "TimeoutError"));
  }, totalBudgetMs);
  const combinedSignal = deps.signal
    ? AbortSignal.any([deps.signal, timeoutController.signal])
    : timeoutController.signal;

  const candidate = toEngineCandidate(rawCandidate);
  const proposal = toProposalInput(candidate);
  try {
    return await runIdentityAttempts({
      resolver: createProviderResolver(env, {
        fetcher: deps.fetchImpl ?? fetch,
      }),
      initialMessages: buildNpcVisualIdentityMessages(
        candidate,
        rawCandidate.previousIdentitySummary,
      ),
      schema: getNpcVisualIdentityJsonSchema(),
      combinedSignal,
      callerSignal: deps.signal,
      timeoutSignal: timeoutController.signal,
      deadline: now() + totalBudgetMs,
      now,
      hasBothProviders: Boolean(env.OPENAI_API_KEY && env.GEMINI_API_KEY),
      proposal,
      validationContext: {
        composition: candidate.composition,
        explicit: {
          ancestry: extractExplicitAncestry(proposal),
          ...(candidate.identityContext
            ? { identityContext: candidate.identityContext }
            : {}),
        },
        ...(candidate.preservedIdentity
          ? { preservedIdentity: candidate.preservedIdentity }
          : {}),
        enforceAncestryConflicts,
      },
      onAttempt: deps.onAttempt,
    });
  } finally {
    clearTimeout(budgetTimer);
  }
}

/** POST /api/admin/artwork/identity */
export async function handleAdminArtworkIdentity(
  request: Request,
  env: AdminArtworkEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = IDENTITY_TIMEOUT_MS,
): Promise<Response> {
  const limited = await enforceAdminArtworkGenerateRateLimit(request, env);
  if (limited) return limited;

  const parsedBody = await readJson(request, MAX_IDENTITY_BODY_BYTES);
  if ("error" in parsedBody) {
    return fail(
      request,
      parsedBody.error === "too-large"
        ? "Identity request too large"
        : "Invalid identity request",
      parsedBody.error === "too-large" ? 413 : 400,
      env,
      parsedBody.error === "too-large"
        ? "PAYLOAD_TOO_LARGE"
        : "INVALID_REQUEST",
    );
  }

  const parsed = ArtworkIdentityRequestSchema.safeParse(parsedBody.value);
  if (!parsed.success) {
    return fail(
      request,
      "Invalid identity request",
      400,
      env,
      "INVALID_REQUEST",
    );
  }

  const input = parsed.data;
  const flags = await readFeatureFlags(env, resolveFlagEnvironment(request));
  const result = await enrichNpcVisualIdentity(input, env, {
    fetchImpl,
    signal: request.signal,
    timeoutMs,
    enforceAncestryConflicts: flags.npcAncestryConflicts,
  });

  if (result.status === "aborted") {
    return fail(
      request,
      "Generation cancelled",
      499,
      env,
      "GENERATION_CANCELLED",
    );
  }

  const actor = normalizeAdminActor(
    input.reviewer,
    request.headers.get("X-Admin-Actor"),
  );
  const audited = await appendAuditEntry(env, {
    action: "artwork.identity",
    target: { kind: "artwork", id: input.proposal.key.slice(0, 200) },
    ...(actor ? { actor } : {}),
  });

  return withAudit(
    request,
    {
      status: result.status,
      prompt: result.prompt,
      identity: result.identity,
      meta: result.meta,
    },
    audited,
    env,
  );
}

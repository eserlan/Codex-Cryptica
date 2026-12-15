import { classifyMonsterCues } from "@codex/adventure-artwork-engine/monster-anatomy";
import {
  ArtworkPromptEnhanceRequestSchema,
  NON_NPC_PROMPT_MAX_CHARS,
  NON_NPC_PROMPT_MIN_CHARS,
  NON_NPC_PROMPT_VERSION,
  normalizeAdminActor,
  type AdminArtworkPromptMeta,
  type ArtworkGenerateRequest,
  type NonNpcArtworkType,
  type NonNpcPromptCandidate,
  type NonNpcPromptCandidateInput,
  type NpcVisualIdentityFallbackReason,
} from "../../../../packages/schema/src/admin-artwork";
import {
  NON_NPC_PROMPT_SUFFIX,
  buildNonNpcPromptMessages,
  validateEnhancedNonNpcPrompt,
} from "../../../../packages/schema/src/non-npc-artwork-prompt";
import { appendAuditEntry } from "./admin-audit";
import {
  fail,
  readJson,
  withAudit,
  type AdminArtworkEnv,
} from "./admin-artwork-http";
import { createProviderResolver } from "./llm/provider-resolver";
import type { LlmMessage } from "./llm/types";
import { enforceAdminArtworkGenerateRateLimit } from "./rate-limiting";

export { buildNonNpcPromptMessages, validateEnhancedNonNpcPrompt };

export const PROMPT_ENHANCE_TIMEOUT_MS = 20_000;
export const PROMPT_ENHANCE_PRIMARY_TIMEOUT_MS = 13_000;
export const MAX_PROMPT_ENHANCE_BODY_BYTES = 12 * 1024;
export const MAX_PROMPT_ENHANCE_ATTEMPTS = 2;
const MIN_REPAIR_BUDGET_MS = 150;

const NON_NPC_PROMPT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["prompt"],
  properties: {
    prompt: { type: "string", minLength: 1 },
  },
};

const UNCONFIGURED_REASONS = new Set([
  "missing-openai-api-key",
  "missing-gemini-api-key",
  "no-model-available",
  "primary-unavailable-or-incapable",
]);

export type EnhanceNonNpcPromptResult =
  | {
      readonly status: "ready";
      readonly prompt: string;
      readonly meta: AdminArtworkPromptMeta;
    }
  | {
      readonly status: "fallback";
      readonly prompt: null;
      readonly meta: AdminArtworkPromptMeta;
    }
  | { readonly status: "aborted" };

export type ResolvedGeneratePrompt =
  | {
      readonly prompt: string;
      readonly promptMeta?: AdminArtworkPromptMeta;
      readonly promptOverridden: boolean;
      readonly remainingTimeoutMs: number;
    }
  | { readonly error: Response };

export interface EnhanceNonNpcPromptDeps {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly now?: () => number;
}

function providerAttemptTimeoutMs(
  remainingMs: number,
  hasBothProviders: boolean,
): number {
  if (!hasBothProviders) return Math.max(1, remainingMs);
  return Math.max(
    1,
    Math.min(
      PROMPT_ENHANCE_PRIMARY_TIMEOUT_MS,
      Math.floor((remainingMs * 2) / 3),
    ),
  );
}

function fallbackResult(
  fallbackReason: NpcVisualIdentityFallbackReason,
): EnhanceNonNpcPromptResult {
  return {
    status: "fallback",
    prompt: null,
    meta: {
      promptVersion: NON_NPC_PROMPT_VERSION,
      source: "fallback",
      fallbackReason,
    },
  };
}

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
): NpcVisualIdentityFallbackReason {
  if (reason === "timeout" || fallbackReason === "timeout") return "timeout";
  if (
    UNCONFIGURED_REASONS.has(reason ?? "") &&
    fallbackReason &&
    !UNCONFIGURED_REASONS.has(fallbackReason)
  ) {
    return classifySingleReason(fallbackReason);
  }
  return classifySingleReason(reason);
}

function buildRepairMessages(
  messages: LlmMessage[],
  content: unknown,
  issues: readonly string[],
  type: NonNpcArtworkType,
): LlmMessage[] {
  const framing = type === "monster" ? "3:4 portrait" : "16:9 wide";
  return [
    ...messages,
    { role: "assistant", content: JSON.stringify(content).slice(0, 2000) },
    {
      role: "user",
      content: `Your previous JSON failed prompt validation: ${issues.join("; ")}. Return a corrected JSON object {"prompt": "..."} (${NON_NPC_PROMPT_MIN_CHARS}-${NON_NPC_PROMPT_MAX_CHARS} chars, ${framing} framing, omitting excluded motifs, ending with "${NON_NPC_PROMPT_SUFFIX}").`,
    },
  ];
}

function normalizePromptCandidate(
  raw: NonNpcPromptCandidateInput,
): NonNpcPromptCandidate {
  if (raw.type === "monster") {
    const classified =
      raw.requiredAnatomyCues === undefined || raw.preferredCues === undefined
        ? classifyMonsterCues(raw.primaryCues)
        : null;
    return {
      ...raw,
      requiredAnatomyCues:
        raw.requiredAnatomyCues ?? classified?.required ?? [],
      preferredCues: raw.preferredCues ?? classified?.preferred ?? [],
      settingCues: raw.settingCues ?? [],
      moodCues: raw.moodCues ?? [],
      timeCues: raw.timeCues ?? [],
      excludes: raw.excludes ?? [],
    };
  }
  return {
    ...raw,
    settingCues: raw.settingCues ?? [],
    moodCues: raw.moodCues ?? [],
    timeCues: raw.timeCues ?? [],
    excludes: raw.excludes ?? [],
  };
}

function createPromptBudget(
  signal: AbortSignal | undefined,
  timeoutMs: number,
  now: () => number,
) {
  const timeoutController = new AbortController();
  const budgetTimer = setTimeout(() => {
    timeoutController.abort(new DOMException("Timeout", "TimeoutError"));
  }, timeoutMs);
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal;
  const deadline = now() + timeoutMs;
  return {
    timeoutController,
    combinedSignal,
    remainingMs: () => deadline - now(),
    dispose: () => clearTimeout(budgetTimer),
  };
}

type EnhanceAttemptStep =
  | { readonly done: true; readonly result: EnhanceNonNpcPromptResult }
  | { readonly done: false; readonly nextMessages: LlmMessage[] };

async function runSinglePromptAttempt(opts: {
  readonly resolver: ReturnType<typeof createProviderResolver>;
  readonly candidate: NonNpcPromptCandidate;
  readonly messages: LlmMessage[];
  readonly attempt: number;
  readonly hasBothProviders: boolean;
  readonly externalSignal: AbortSignal | undefined;
  readonly budget: ReturnType<typeof createPromptBudget>;
}): Promise<EnhanceAttemptStep> {
  const remainingMs = opts.budget.remainingMs();
  if (opts.externalSignal?.aborted) {
    return { done: true, result: { status: "aborted" } };
  }
  if (opts.budget.timeoutController.signal.aborted || remainingMs <= 0) {
    return { done: true, result: fallbackResult("timeout") };
  }

  const outcome = await opts.resolver.resolve(
    {
      operation: "artwork-prompt",
      messages: opts.messages,
      schema: NON_NPC_PROMPT_JSON_SCHEMA,
      signal: opts.budget.combinedSignal,
      timeoutMs: providerAttemptTimeoutMs(remainingMs, opts.hasBothProviders),
    },
    "admin",
  );
  if (!outcome.result.ok) {
    if (opts.externalSignal?.aborted) {
      return { done: true, result: { status: "aborted" } };
    }
    if (opts.budget.timeoutController.signal.aborted) {
      return { done: true, result: fallbackResult("timeout") };
    }
    if (outcome.result.reason === "aborted") {
      return { done: true, result: { status: "aborted" } };
    }
    return {
      done: true,
      result: fallbackResult(
        classifyOutcomeFailure(outcome.result.reason, outcome.fallbackReason),
      ),
    };
  }

  const validation = validateEnhancedNonNpcPrompt(
    outcome.result.response.content,
    opts.candidate,
  );
  if (validation.ok) {
    return {
      done: true,
      result: {
        status: "ready",
        prompt: validation.prompt,
        meta: {
          promptVersion: NON_NPC_PROMPT_VERSION,
          source: "llm",
          model: outcome.modelKey ?? outcome.result.response.modelKey,
        },
      },
    };
  }
  if (
    opts.attempt >= MAX_PROMPT_ENHANCE_ATTEMPTS ||
    opts.budget.remainingMs() <= MIN_REPAIR_BUDGET_MS
  ) {
    return { done: true, result: fallbackResult("validation-failed") };
  }
  return {
    done: false,
    nextMessages: buildRepairMessages(
      opts.messages,
      outcome.result.response.content,
      validation.issues,
      opts.candidate.type,
    ),
  };
}

/** Enhances a non-NPC artwork prompt via `luna-fast` primary and `gemini-flash-lite` fallback. */
export async function enhanceNonNpcPrompt(
  rawCandidate: NonNpcPromptCandidateInput,
  env: AdminArtworkEnv,
  deps: EnhanceNonNpcPromptDeps = {},
): Promise<EnhanceNonNpcPromptResult> {
  if (deps.signal?.aborted) return { status: "aborted" };
  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) {
    return fallbackResult("unconfigured");
  }

  const candidate = normalizePromptCandidate(rawCandidate);
  const now = deps.now ?? Date.now;
  const totalBudgetMs = Math.max(
    1,
    deps.timeoutMs ?? PROMPT_ENHANCE_TIMEOUT_MS,
  );
  const budget = createPromptBudget(deps.signal, totalBudgetMs, now);
  const resolver = createProviderResolver(env, {
    fetcher: deps.fetchImpl ?? fetch,
  });
  const hasBothProviders = Boolean(env.OPENAI_API_KEY && env.GEMINI_API_KEY);

  try {
    let messages: LlmMessage[] = buildNonNpcPromptMessages(candidate);
    for (
      let attempt = 1;
      attempt <= MAX_PROMPT_ENHANCE_ATTEMPTS;
      attempt += 1
    ) {
      const step = await runSinglePromptAttempt({
        resolver,
        candidate,
        messages,
        attempt,
        hasBothProviders,
        externalSignal: deps.signal,
        budget,
      });
      if (step.done) return step.result;
      messages = step.nextMessages;
    }
    return fallbackResult("validation-failed");
  } finally {
    budget.dispose();
  }
}

/** Resolves the effective non-NPC prompt during `/api/admin/artwork/generate`. */
export async function resolveGeneratePrompt(
  request: Request,
  env: AdminArtworkEnv,
  input: ArtworkGenerateRequest,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<ResolvedGeneratePrompt> {
  if (input.promptEdited) {
    return {
      prompt: input.prompt,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (input.promptMeta) {
    return {
      prompt: input.prompt,
      promptMeta: input.promptMeta,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }
  if (!input.promptCandidate) {
    return {
      prompt: input.prompt,
      promptOverridden: false,
      remainingTimeoutMs: timeoutMs,
    };
  }

  const startedAt = Date.now();
  const enhancement = await enhanceNonNpcPrompt(input.promptCandidate, env, {
    fetchImpl,
    signal: request.signal,
    timeoutMs: Math.min(PROMPT_ENHANCE_TIMEOUT_MS, timeoutMs),
  });
  if (enhancement.status === "aborted") {
    return {
      error: fail(
        request,
        "Generation cancelled",
        499,
        env,
        "GENERATION_CANCELLED",
      ),
    };
  }
  const remainingTimeoutMs = Math.max(1, timeoutMs - (Date.now() - startedAt));
  if (enhancement.status === "ready") {
    return {
      prompt: enhancement.prompt,
      promptMeta: enhancement.meta,
      promptOverridden: true,
      remainingTimeoutMs,
    };
  }
  return {
    prompt: input.prompt,
    promptMeta: enhancement.meta,
    promptOverridden: false,
    remainingTimeoutMs,
  };
}

/** POST /api/admin/artwork/prompt */
export async function handleAdminArtworkPrompt(
  request: Request,
  env: AdminArtworkEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROMPT_ENHANCE_TIMEOUT_MS,
): Promise<Response> {
  const limited = await enforceAdminArtworkGenerateRateLimit(request, env);
  if (limited) return limited;

  const parsedBody = await readJson(request, MAX_PROMPT_ENHANCE_BODY_BYTES);
  if ("error" in parsedBody) {
    const tooLarge = parsedBody.error === "too-large";
    return fail(
      request,
      tooLarge
        ? "Prompt enhancement request too large"
        : "Invalid prompt enhancement request",
      tooLarge ? 413 : 400,
      env,
      tooLarge ? "PAYLOAD_TOO_LARGE" : "INVALID_REQUEST",
    );
  }

  const parsed = ArtworkPromptEnhanceRequestSchema.safeParse(parsedBody.value);
  if (!parsed.success) {
    return fail(
      request,
      "Invalid prompt enhancement request",
      400,
      env,
      "INVALID_REQUEST",
    );
  }

  const input = parsed.data;
  const result = await enhanceNonNpcPrompt(input, env, {
    fetchImpl,
    signal: request.signal,
    timeoutMs,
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
    action: "artwork.prompt",
    target: { kind: "artwork", id: input.key.slice(0, 200) },
    ...(actor ? { actor } : {}),
  });

  return withAudit(
    request,
    { status: result.status, prompt: result.prompt, meta: result.meta },
    audited,
    env,
  );
}

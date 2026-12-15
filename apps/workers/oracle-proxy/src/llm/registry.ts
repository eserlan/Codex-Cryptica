/**
 * Central model registry. See specs/153-llm-model-registry/contracts/model-registry.md.
 *
 * Provider-specific API model identifiers and pricing live here, and only
 * here — no generator, content service, or adaptor should hardcode a
 * concrete model id (FR-002).
 */

import type {
  LlmContext,
  LlmModelDefinition,
  LlmOperation,
  OperationDefaults,
} from "./types";

export const MODEL_REGISTRY: LlmModelDefinition[] = [
  {
    key: "gemini-flash-lite",
    provider: "gemini",
    // Today's existing hardcoded default (index.ts), now centralized.
    modelId: "gemini-3.5-flash-lite",
    displayName: "Gemini Flash Lite",
    capabilities: {
      structuredOutput: true,
      freeformGeneration: true,
      revision: true,
      longContext: true,
    },
    costTier: "low",
    // $0.30 / 1M input tokens, $2.50 / 1M output tokens (standard paid tier).
    pricing: { inputPer1kTokens: 0.0003, outputPer1kTokens: 0.0025 },
    availability: { public: true, authenticated: true, admin: true },
    enabled: true,
    defaultParameters: { temperature: 0.85, maxOutputTokens: 4096 },
  },
  {
    key: "gemini-4-hydrogen",
    provider: "gemini",
    modelId: "gemini-4-hydrogen",
    displayName: "Gemini 4 Hydrogen",
    capabilities: {
      structuredOutput: true,
      freeformGeneration: true,
      revision: true,
      longContext: true,
    },
    costTier: "medium",
    // $1.50 / 1M input tokens, $7.50 / 1M output tokens (standard paid tier).
    pricing: { inputPer1kTokens: 0.0015, outputPer1kTokens: 0.0075 },
    availability: { public: true, authenticated: true, admin: true },
    enabled: true,
  },
  {
    key: "luna-fast",
    provider: "openai",
    // GPT-6 Luna replaces gpt-5.6-luna. OpenAI's API takes the bare
    // id, without the "openai/" prefix some routers use. Not yet checked
    // live: gpt-5.6-luna rejected `temperature` and reasoning effort
    // "minimal"; if GPT-6 Luna differs, the Gemini fallback absorbs failures.
    modelId: "gpt-6-luna",
    displayName: "GPT-6 Luna",
    capabilities: {
      structuredOutput: true,
      freeformGeneration: true,
      // Describes only the stateless operation-pipeline's "revision"
      // LlmOperation (unused today, no caller/default wired to it). Luna IS
      // used for entity revision via the separate Interactions path
      // (text-generation-revision.service.ts / handleInteraction in
      // index.ts), which never reads this flag — don't take `false` here as
      // "Luna can't do revision."
      revision: false,
    },
    costTier: "low",
    // Standard text rates: $0.10 / 1M input tokens, $0.50 / 1M output
    // tokens. (OpenAI GPT-6 Luna API pricing.)
    pricing: { inputPer1kTokens: 0.0001, outputPer1kTokens: 0.0005 },
    availability: { public: true, authenticated: true, admin: true },
    enabled: true,
  },
];

export const OPERATION_DEFAULTS: OperationDefaults[] = [
  {
    // Luna is the primary model for structured generation. Gemini remains the
    // fallback for local/dev environments that do not have an OpenAI key.
    // reasoningEffort applies to the Luna primary and any future fallback:
    // entity/NPC/faction drafting is constrained creative generation
    // following an already-detailed prompt (schema, naming rules,
    // banned-name list) — it needs enough depth to honor those constraints
    // coherently, not genuine multi-step reasoning.
    operation: "structured-generation",
    context: "public",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "low",
  },
  {
    // This is the operation the public generators actually use: the client
    // only sends "structured-generation" when it asks for a JSON mime type,
    // which today is the language generator alone.
    // reasoningEffort "low" applies when Luna serves as fallback: creative
    // synthesis and drafting stages are conversational, not deep reasoning.
    operation: "freeform-generation",
    context: "public",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "low",
  },
  {
    // Luna as the primary default (not just fallback) for classification —
    // demonstrates SC-003: enabled purely through registry config, no
    // resolver/adaptor/caller changes required.
    // reasoningEffort "minimal": pure categorization/confidence-scoring
    // against an already-supplied candidate list — no deduction happening.
    operation: "classification",
    context: "public",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "minimal",
  },
  {
    // Luna as the primary default (2026-08-07) — no caller uses this
    // operation today, but keep it consistent with the rest of the registry.
    // reasoningEffort "minimal": no live caller, so this just keeps cost/
    // latency low by default rather than expressing a real workload need.
    operation: "utility",
    context: "public",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "minimal",
  },
  {
    // Contextual help answers (#3427). Internal to /api/help/ask, never
    // selectable by a client. A short grounded answer over supplied sources
    // needs little deliberation, so reasoning stays at the lowest depth the
    // model accepts. Checked live: gpt-5.6-luna rejects "minimal" with a 400
    // (it accepts none, low, medium, high, xhigh), so "low" is the floor.
    operation: "help-answer",
    context: "public",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "low",
  },
  {
    // Admin Artwork Studio NPC visual identity enrichment (#5955). Internal to
    // admin artwork routes in the "admin" context; never selectable publicly.
    operation: "artwork-identity",
    context: "admin",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "low",
  },
  {
    // Admin Artwork Studio non-NPC prompt enhancement (#5983). Internal to
    // admin artwork routes in the "admin" context; never selectable publicly.
    operation: "artwork-prompt",
    context: "admin",
    defaultModelKey: "luna-fast",
    fallbackModelKey: "gemini-flash-lite",
    reasoningEffort: "low",
  },
  // "revision" intentionally has no default yet — no caller uses it this
  // slice (spec Scope §4, out of scope).
];

export function getModel(key: string): LlmModelDefinition | undefined {
  return MODEL_REGISTRY.find((m) => m.key === key);
}

export function getOperationDefaults(
  operation: LlmOperation,
  context: LlmContext,
): OperationDefaults | undefined {
  return OPERATION_DEFAULTS.find(
    (d) => d.operation === operation && d.context === context,
  );
}

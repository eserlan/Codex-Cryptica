import type {
  ContextAttempt,
  ContextDiagnostics,
  ContextUsage,
  RetrievalDiagnostics,
} from "@codex/adventure-engine";

type Payload = Record<string, unknown>;
type MeasurementParams = {
  input: string;
  systemInstruction?: string;
  generationConfig?: Record<string, unknown>;
  envelope?: unknown;
  repair?: boolean;
};

function chars(value: unknown): number {
  return value === undefined ? 0 : (JSON.stringify(value)?.length ?? 0);
}

function ids(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.flatMap((source) => {
        const id = typeof source === "string" ? source : source?.recordId;
        return typeof id === "string" && id.length > 0 && id.length <= 160
          ? [id]
          : [];
      }),
    ),
  ].slice(0, 24);
}

function sourceSizes(payload: Payload): Map<string, number> {
  const sources = [payload.anchors, payload.relevant].flatMap((value) =>
    Array.isArray(value) ? value : [],
  );
  return new Map(
    sources.flatMap((source) =>
      typeof source?.recordId === "string"
        ? [
            [
              source.recordId,
              (typeof source.content === "string" ? source.content.length : 0) +
                (typeof source.lore === "string" ? source.lore.length : 0),
            ] as const,
          ]
        : [],
    ),
  );
}

function sumSizes(ids: string[], sizes: Map<string, number>): number {
  return ids.reduce((sum, id) => sum + (sizes.get(id) ?? 0), 0);
}

function selectedSizes(
  retrieval: RetrievalDiagnostics | undefined,
): Map<string, number> {
  return new Map(
    retrieval?.selectedSources.map((source) => [
      source.recordId,
      source.contentChars + source.loreChars,
    ]),
  );
}

function omissionReason(
  id: string,
  retrieval: RetrievalDiagnostics | undefined,
) {
  if (!retrieval) return "unknown" as const;
  if (
    retrieval.purpose === "ooc" &&
    retrieval.selectedSources.some(
      (source) => source.recordId === id && source.gmOnly,
    )
  )
    return "ooc-hidden" as const;
  return "budget-or-selection" as const;
}

function sections(payload: Payload) {
  const state = (payload.stateDelta ?? payload.state) as Payload | undefined;
  const input = (payload.input ?? {}) as Payload;
  return {
    state: chars(state),
    anchors: chars(payload.anchors),
    relevant: chars(payload.relevant),
    transcript: chars(payload.transcript),
    director: chars(state?.["GM-ONLY director brief"]),
    package: Object.entries(payload)
      .filter(([key]) => key.toLowerCase().includes("package"))
      .reduce((sum, [, value]) => sum + chars(value), 0),
    action:
      chars(input.playerAction ?? input.question) + chars(input.rollResolution),
    repair: chars(payload.responseRepair),
  };
}

/** Only provider-reported counts; absent means unknown, not zero. */
export function reportedUsage(result: unknown): ContextUsage | undefined {
  const value = result as
    | {
        usage?: Record<string, unknown>;
        rawResponse?: {
          usage?: Record<string, unknown>;
          usageMetadata?: Record<string, unknown>;
        };
        response?: { usageMetadata?: Record<string, unknown> };
      }
    | undefined;
  const usage = value?.usage ?? value?.rawResponse?.usage ?? {};
  const sdk =
    value?.response?.usageMetadata ?? value?.rawResponse?.usageMetadata ?? {};
  const mappings = {
    inputTokens: ["promptTokens", "promptTokenCount"],
    outputTokens: ["completionTokens", "candidatesTokenCount"],
    cachedInputTokens: ["cachedInputTokens", "cachedContentTokenCount"],
    reasoningTokens: ["reasoningTokens", "thoughtsTokenCount"],
  };
  const counts = Object.fromEntries(
    Object.entries(mappings).flatMap(([key, [proxyKey, sdkKey]]) => {
      const n = usage[key] ?? usage[proxyKey!] ?? sdk[sdkKey!];
      return typeof n === "number" && Number.isSafeInteger(n) && n >= 0
        ? [[key, n]]
        : [];
    }),
  );
  return Object.keys(counts).length ? counts : undefined;
}

/** Per-generation, never shared between sessions or sent to the provider. */
export class ContextMeasurement {
  private readonly attempts: ContextAttempt[] = [];
  private attemptCount = 0;
  private readonly logicalSizes: Map<string, number>;
  private readonly logicalSections: ContextDiagnostics["logicalSections"];

  constructor(
    private readonly logical: string,
    private readonly behavior: string,
    private readonly selected: string[],
    private readonly retrieval?: RetrievalDiagnostics,
    private readonly validationRetry = false,
    private readonly measureNow: () => number = () => performance.now(),
  ) {
    const payload = JSON.parse(logical) as Payload;
    this.logicalSizes = sourceSizes(payload);
    this.logicalSections = sections(payload);
  }

  async send<T>(
    transport: ContextAttempt["transport"],
    params: MeasurementParams,
    dispatch: () => Promise<T>,
  ): Promise<T> {
    const attempt = this.measureAttempt(transport, params);
    this.attemptCount++;
    if (this.attempts.length < 8) this.attempts.push(attempt);
    const start = this.measureNow();
    try {
      const result = await dispatch();
      attempt.status = "returned";
      const usage = reportedUsage(result);
      if (usage) attempt.usage = usage;
      return result;
    } finally {
      attempt.latencyMs = Math.max(0, Math.round(this.measureNow() - start));
    }
  }

  private measureAttempt(
    transport: ContextAttempt["transport"],
    params: MeasurementParams,
  ): ContextAttempt {
    const payload = JSON.parse(params.input) as Payload;
    const delivered = ids([...ids(payload.anchors), ...ids(payload.relevant)]);
    const retained = ids(payload.retainedSourceIds);
    const omitted = ids(this.selected).filter(
      (id) => !delivered.includes(id) && !retained.includes(id),
    );
    const sizes = selectedSizes(this.retrieval);
    return {
      transport,
      mode: "stateDelta" in payload ? "delta" : "full",
      repair: params.repair ?? "responseRepair" in payload,
      inputChars: params.input.length,
      systemInstructionChars: params.systemInstruction?.length ?? 0,
      responseSchemaChars: chars(params.generationConfig?.responseSchema),
      envelopeChars: chars(
        params.envelope ?? {
          input: params.input,
          systemInstruction: params.systemInstruction,
          generationConfig: params.generationConfig,
        },
      ),
      sections: sections(payload),
      delivered,
      retained,
      omitted,
      logicalSourceChars: sumSizes(
        [...this.logicalSizes.keys()],
        this.logicalSizes,
      ),
      retainedSourceChars: sumSizes(retained, this.logicalSizes),
      ...(this.retrieval
        ? { omittedSourceChars: sumSizes(omitted, sizes) }
        : {}),
      omissions: omitted.map((recordId) => ({
        recordId,
        reason: omissionReason(recordId, this.retrieval),
      })),
      truncatedSourceIds: [...this.logicalSizes]
        .filter(([id, size]) => (sizes.get(id) ?? 0) > size)
        .map(([id]) => id)
        .slice(0, 24),
      latencyMs: 0,
      status: "failed",
    };
  }

  snapshot(): ContextDiagnostics {
    return {
      version: 1,
      logicalInputChars: this.logical.length,
      behaviorChars: this.behavior.length,
      logicalSections: this.logicalSections,
      validationRetry: this.validationRetry,
      attempts: this.attempts,
      attemptCount: this.attemptCount,
      ...(this.retrieval ? { retrieval: this.retrieval } : {}),
    };
  }
}

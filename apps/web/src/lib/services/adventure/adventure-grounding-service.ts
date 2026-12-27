import {
  AdventureRetrievalDiagnostics,
  anchorPreferredSourceMap,
} from "./adventure-retrieval-diagnostics";
import type { AdventureTurnGenerationService } from "@codex/ai-engine";
import {
  buildAdventureOocPrompt,
  buildAdventurePrompt,
  selectGroundingCandidates,
  type AdventureOocRequest,
  type AdventureSession,
  type AdventureWorldStyle,
  type ResolvedSourceExcerpt,
  type GroundingContext,
  type GroundingFailureCode,
  type GroundingIntent,
  type RetrievalDiagnostics,
} from "@codex/adventure-engine";
import {
  deriveGatedRouteSoftLocks,
  projectGmEndings,
  retrieveAdventureJsonContext,
  type PromptAdventurePackage,
  readScenarioExtension,
} from "@codex/adventure-engine";
import {
  adventurePackageContextCache,
  type AdventurePackageContextCache,
} from "./adventure-package-context";
import {
  adventureContextService,
  type AdventureContextService,
} from "./adventure-context-service";

type Transport = Pick<AdventureTurnGenerationService, "generate">;
type ContextResolver = Pick<
  AdventureContextService,
  "resolveAnchors" | "resolveOpeningRelevant" | "resolveActionRelevant"
> &
  Partial<Pick<AdventureContextService, "verifyRequiredSources">>;

/** Safe to present to the player; never contains underlying source/error text. */
export class AdventureGroundingError extends Error {
  constructor(
    readonly code: GroundingFailureCode = "lookup",
    readonly retrievalDiagnostics?: RetrievalDiagnostics,
  ) {
    super(
      code === "budget"
        ? "Unable to load world context: selected sources exceed the size limit. Reduce sources and retry."
        : "Unable to load world context. Please retry, or restore a missing source or edit your selection.",
    );
    this.name = "AdventureGroundingError";
  }
}

/** Local preparation shared by all Adventure AI paths before provider dispatch. */
export class AdventureGroundingService {
  constructor(
    private readonly context: ContextResolver = adventureContextService,
    private readonly verifyCurrent: (
      session: AdventureSession,
    ) => Promise<void> = async () => {},
    private readonly getWorldStyle: () =>
      | AdventureWorldStyle
      | undefined = () => undefined,
    private readonly packages: Pick<
      AdventurePackageContextCache,
      "load"
    > = adventurePackageContextCache,
  ) {}

  async prepare(
    intent: GroundingIntent,
    signal?: AbortSignal,
  ): Promise<
    GroundingContext & {
      adventurePackage?: PromptAdventurePackage;
      retrievalDiagnostics: RetrievalDiagnostics;
    }
  > {
    checkCancellation(signal);
    await this.verifyCurrent(intent.session);
    checkCancellation(signal);
    const trace = new AdventureRetrievalDiagnostics(intent.purpose);
    let anchors: ResolvedSourceExcerpt[] = [];
    let relevant: ResolvedSourceExcerpt[] = [];
    try {
      anchors = await this.context.resolveAnchors(intent.session);
      checkCancellation(signal);
      relevant = await this.resolveRelevant(intent, trace);
      checkCancellation(signal);
      await this.context.verifyRequiredSources?.(intent.session);
      checkCancellation(signal);
      const adventurePackage = await this.packageContext(intent);
      checkCancellation(signal);
      const prompt = budgetSources(intent, anchors, relevant, adventurePackage);
      await this.verifyCurrent(intent.session);
      checkCancellation(signal);
      return {
        vaultId: intent.session.vaultId,
        sessionId: intent.session.id,
        revision: intent.session.revision,
        purpose: intent.purpose,
        anchors: prompt.anchors,
        relevant: prompt.relevant,
        sessionKnowledge: prompt.state,
        retrievalDiagnostics: trace.snapshot(anchors, relevant),
        ...(adventurePackage ? { adventurePackage } : {}),
      };
    } catch (cause) {
      throwGroundingFailure(cause, signal, trace, anchors, relevant);
    }
  }

  /** The current scene's excerpts for a package session; none for any other. */
  private async packageContext(
    intent: GroundingIntent,
    includeGmMeta = true,
  ): Promise<PromptAdventurePackage | undefined> {
    if (!intent.session.sourcePackage || intent.purpose === "background")
      return undefined;
    const pkg = await this.packages.load(intent.session);
    if (pkg.scenes.length === 0) {
      throw new Error("adventure-package-unavailable");
    }
    const { playerSafe, gmOnly } = retrieveAdventureJsonContext(pkg, {
      sceneId: intent.session.packageProgress?.sceneId,
    });
    if (!includeGmMeta) {
      return { playerSafe, gmOnly };
    }
    const clockSpec = readScenarioExtension(pkg)?.clockSpec;
    const endings = projectGmEndings(pkg);
    const softLocks = deriveGatedRouteSoftLocks(
      pkg,
      intent.session.packageProgress,
    );
    return {
      playerSafe,
      gmOnly,
      ...(clockSpec ? { clockSpec } : {}),
      ...(endings.length > 0 ? { endings } : {}),
      ...(softLocks.length > 0 ? { softLocks } : {}),
    };
  }

  /**
   * Builds a strictly player-safe OOC clarification request. Never includes
   * `gmOnly` package excerpts, Vault `lore`, or hidden session state.
   */
  async prepareOoc(
    session: AdventureSession,
    question: string,
    signal?: AbortSignal,
  ): Promise<AdventureOocRequest> {
    checkCancellation(signal);
    await this.verifyCurrent(session);
    checkCancellation(signal);
    const trace = new AdventureRetrievalDiagnostics("ooc");
    let anchors: ResolvedSourceExcerpt[] = [];
    let relevant: ResolvedSourceExcerpt[] = [];
    try {
      anchors = await this.context.resolveAnchors(session);
      checkCancellation(signal);
      relevant = await this.context.resolveActionRelevant(
        session,
        question,
        trace,
        { purpose: "ooc" },
      );
      checkCancellation(signal);
      await this.context.verifyRequiredSources?.(session);
      checkCancellation(signal);
      const adventurePackage = await this.packageContext(
        {
          session,
          purpose: "action",
          playerAction: question,
        },
        false,
      );
      checkCancellation(signal);
      const selected = selectPartitionedExcerpts(anchors, relevant);
      const request = buildAdventureOocPrompt({
        worldStyle: this.getWorldStyle(),
        session,
        question,
        anchors: selected.anchors,
        relevant: selected.relevant,
        playerSafePackageExcerpts: adventurePackage?.playerSafe,
      });
      await this.verifyCurrent(session);
      checkCancellation(signal);
      return {
        ...request,
        retrievalDiagnostics: trace.snapshot(anchors, relevant),
      };
    } catch (cause) {
      throwGroundingFailure(cause, signal, trace, anchors, relevant);
    }
  }

  private resolveRelevant(
    intent: GroundingIntent,
    trace: AdventureRetrievalDiagnostics,
  ) {
    if (intent.purpose === "opening" || intent.purpose === "background")
      return this.context.resolveOpeningRelevant(intent.session, trace);
    const action =
      intent.purpose === "roll-resolution"
        ? (intent.session.pendingRoll?.playerAction ?? "")
        : (intent.playerAction ?? "");
    return this.context.resolveActionRelevant(intent.session, action, trace);
  }

  wrap(transport: Transport): Transport {
    return {
      generate: async (request, options) => {
        const context = await this.prepare(
          {
            session: request.session,
            purpose: request.phase,
            playerAction: request.playerAction,
          },
          options?.signal ?? request.signal,
        );
        const prepared = {
          ...request,
          anchors: context.anchors,
          relevant: context.relevant,
          retrievalDiagnostics: context.retrievalDiagnostics,
          worldStyle: this.getWorldStyle(),
          ...(context.adventurePackage
            ? { adventurePackage: context.adventurePackage }
            : {}),
        };
        return options === undefined
          ? transport.generate(prepared)
          : transport.generate(prepared, options);
      },
    };
  }
}

function selectPartitionedExcerpts(
  anchors: ResolvedSourceExcerpt[],
  relevant: ResolvedSourceExcerpt[],
): {
  anchors: ResolvedSourceExcerpt[];
  relevant: ResolvedSourceExcerpt[];
} {
  const ids = selectGroundingCandidates(
    anchors.map((source) => source.recordId),
    relevant.map((source) => source.recordId),
  );
  const anchorIds = new Set(anchors.map((source) => source.recordId));
  const unique = anchorPreferredSourceMap(anchors, relevant);
  return {
    anchors: ids.filter((id) => anchorIds.has(id)).map((id) => unique.get(id)!),
    relevant: ids
      .filter((id) => !anchorIds.has(id))
      .map((id) => unique.get(id)!),
  };
}

function budgetSources(
  intent: GroundingIntent,
  anchors: ResolvedSourceExcerpt[],
  relevant: ResolvedSourceExcerpt[],
  adventurePackage?: PromptAdventurePackage,
) {
  const selected = selectPartitionedExcerpts(anchors, relevant);
  const prompt = buildAdventurePrompt({
    session: intent.session,
    phase: intent.purpose === "background" ? "opening" : intent.purpose,
    playerAction: intent.playerAction,
    anchors: selected.anchors,
    relevant: selected.relevant,
    ...(adventurePackage ? { adventurePackage } : {}),
  });
  if (
    anchors.some((anchor) => {
      const included = prompt.anchors.find(
        (source) => source.recordId === anchor.recordId,
      );
      return (
        !included ||
        included.content !== anchor.content ||
        included.lore !== anchor.lore
      );
    })
  )
    throw new AdventureGroundingError("budget");

  return prompt;
}

function checkCancellation(signal?: AbortSignal): void {
  signal?.throwIfAborted();
}

function safeGroundingFailure(cause: unknown): AdventureGroundingError {
  if (cause instanceof AdventureGroundingError) return cause;
  if (!(cause instanceof Error)) return new AdventureGroundingError();
  const codes: Record<string, GroundingFailureCode> = {
    "required-source-unavailable": "unavailable",
    "grounding-anchor-budget-exceeded": "budget",
    "state-budget-exceeded": "budget",
    "generation-budget-exceeded": "budget",
  };
  return new AdventureGroundingError(codes[cause.message] ?? "lookup");
}

function throwGroundingFailure(
  cause: unknown,
  signal: AbortSignal | undefined,
  trace: AdventureRetrievalDiagnostics,
  anchors: ResolvedSourceExcerpt[],
  relevant: ResolvedSourceExcerpt[],
): never {
  checkCancellation(signal);
  if (
    cause instanceof Error &&
    [
      "control-lost",
      "stale-adventure-context",
      "adventure-package-unavailable",
    ].includes(cause.message)
  )
    throw cause;
  const { code } = safeGroundingFailure(cause);
  throw new AdventureGroundingError(
    code,
    trace.snapshot(anchors, relevant, code),
  );
}

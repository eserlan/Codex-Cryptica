/** @vitest-environment jsdom */
/**
 * Cross-Layer Hybrid Transport Contract Test (#6442 PR 1b):
 * AdventureRuntime / createSoloManager -> AdventureTurnGenerationService ->
 * createProxyModel / ProxyInteractions -> real oracle-proxy handlers
 * (handleLlmOperationRequest, handleLlmOperationStreamRequest, handleInteraction)
 * mocking only outbound provider fetch (OpenAI Responses & Chat Completions).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdventureSession } from "@codex/adventure-engine";
import {
  AdventureTurnGenerationService,
  type AdventureAIClient,
} from "@codex/ai-engine";
import { createProxyModel } from "../../../../../../../packages/ai-engine/src/proxy-model";
import { ProxyInteractions } from "../../../../../../../packages/ai-engine/src/proxy-interactions";
import type { Entity } from "schema";
import {
  handleLlmOperationRequest,
  handleLlmOperationStreamRequest,
  isLlmOperationRequest,
  isLlmOperationStreamRequest,
} from "../../../../../../../apps/workers/oracle-proxy/src/llm/handle-operation-request";
import { handleInteraction } from "../../../../../../../apps/workers/oracle-proxy/src/llm/interaction-handler";
import type { Env } from "../../../../../../../apps/workers/oracle-proxy/src/env";
import { AdventureActions } from "../adventure-actions";
import {
  createEligibleAdventureVaultToolExecutor,
  type AdventureVaultToolSource,
} from "../adventure-generation.svelte";
import { initialSession } from "../adventure-session";
import { createAdventureRuntime, now } from "./adventure-fixtures";
import { createSoloManager } from "../../../components/solo/solo-session-adapters";
import type { SoloAdventureSessionController } from "../../../components/solo/solo-session-runtime.svelte";

const PROXY_URL = "https://oracle-proxy.test/";

const TEST_ENV = {
  GEMINI_API_KEY: "test-gemini-key",
  OPENAI_API_KEY: "test-openai-key",
  ALLOWED_ORIGINS: "http://localhost:5173",
} as unknown as Env;

interface RecordedUpstreamCall {
  url: string;
  body: Record<string, any>;
}

function makeTurnJson(narration: string) {
  return JSON.stringify({
    kind: "complete",
    narration,
    visiblePatch: {
      situation: { text: narration, source: "provisional" },
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
  });
}

function makeOpenAiResponsesSuccess(id: string, text: string) {
  return new Response(
    JSON.stringify({
      id,
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text }],
        },
      ],
      usage: { input_tokens: 42, output_tokens: 18 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function makeOpenAiChatJsonSuccess(text: string) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { role: "assistant", content: text } }],
      usage: { prompt_tokens: 35, completion_tokens: 15 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function makeOpenAiResponsesToolCallSuccess(
  id: string,
  calls: Array<{ id: string; name: string; args: Record<string, unknown> }>,
) {
  return new Response(
    JSON.stringify({
      id,
      output: calls.map((call) => ({
        type: "function_call",
        call_id: call.id,
        name: call.name,
        arguments: JSON.stringify(call.args),
      })),
      usage: { input_tokens: 30, output_tokens: 12 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function makeOpenAiChatSseStream(text: string) {
  const encoder = new TextEncoder();
  const midpoint = Math.floor(text.length / 2);
  const chunks = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(0, midpoint) } }] })}\n\n`,
    `data: ${JSON.stringify({
      choices: [{ delta: { content: text.slice(midpoint) } }],
      usage: { prompt_tokens: 28, completion_tokens: 14 },
    })}\n\n`,
    "data: [DONE]\n\n",
  ];
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

function createProxyClientHarness(
  upstreamHandler: (
    url: string,
    body: Record<string, any>,
  ) => Promise<Response> | Response,
) {
  const upstreamCalls: RecordedUpstreamCall[] = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === "string" ? input : input.toString();
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    upstreamCalls.push({ url, body });
    return upstreamHandler(url, body);
  }) as typeof fetch;

  const proxyFetch: typeof fetch = async (input, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const cors = {
      "Access-Control-Allow-Origin": "http://localhost:5173",
    };
    if (isLlmOperationStreamRequest(body)) {
      return handleLlmOperationStreamRequest(
        body,
        cors,
        TEST_ENV,
        init?.signal ?? undefined,
      );
    }
    if (isLlmOperationRequest(body)) {
      return handleLlmOperationRequest(body, cors, TEST_ENV);
    }
    return handleInteraction(
      body,
      new Request(typeof input === "string" ? input : PROXY_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:5173",
        },
        body: JSON.stringify(body),
      }),
      TEST_ENV,
    );
  };

  const interactions = new ProxyInteractions(PROXY_URL, proxyFetch);
  const aiClient: AdventureAIClient = {
    async getModel(_apiKey, modelName, systemInstruction) {
      return createProxyModel(modelName, systemInstruction, {
        getProxyUrl: () => PROXY_URL,
        doFetch: proxyFetch,
      });
    },
    async sendInteraction(params) {
      return interactions.send(params);
    },
  };

  const generation = new AdventureTurnGenerationService(aiClient);
  return {
    generation,
    upstreamCalls,
    restoreFetch: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

function makeVaultEntity(
  partial: Omit<
    Entity,
    "labels" | "aliases" | "connections" | "status" | "visibility"
  > &
    Partial<
      Pick<
        Entity,
        "labels" | "aliases" | "connections" | "status" | "visibility"
      >
    >,
): Entity {
  return {
    labels: [],
    aliases: [],
    connections: [],
    status: "active",
    visibility: "visible",
    ...partial,
  };
}

describe("hybrid adventure transport cross-layer contract (#6442)", () => {
  const restoreCallbacks: Array<() => void> = [];

  afterEach(() => {
    while (restoreCallbacks.length > 0) {
      restoreCallbacks.pop()?.();
    }
    vi.restoreAllMocks();
  });

  it("routes /play/solo through ADR-018 Interactions (with stateDelta on turn 2) and falls back to streaming stateless generation", async () => {
    let interactionUnavailable = false;
    const harness = createProxyClientHarness((url) => {
      if (url.includes("/v1/responses")) {
        if (interactionUnavailable) {
          return new Response(
            JSON.stringify({
              error: { message: "Interaction not available for model" },
            }),
            { status: 500, headers: { "content-type": "application/json" } },
          );
        }
        const turnNum = harness.upstreamCalls.filter((c) =>
          c.url.includes("/v1/responses"),
        ).length;
        return makeOpenAiResponsesSuccess(
          `resp-${turnNum}`,
          makeTurnJson(`Solo beat ${turnNum} unfolds along the coast.`),
        );
      }
      if (url.includes("/v1/chat/completions")) {
        return makeOpenAiChatSseStream(
          makeTurnJson("Streamed fallback lantern shines across the pier."),
        );
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });
    restoreCallbacks.push(harness.restoreFetch);

    let savedSession: AdventureSession = initialSession({
      vaultId: "solo-vault",
      title: "Solo Test",
      premise: "Explore the coast",
      now,
      idGenerator: (() => {
        let i = 0;
        return () => `solo-id-${++i}`;
      })(),
      playerCharacter: {
        kind: "provisional",
        name: "Mara",
        description: "Scout",
      },
    });

    const controllerStub = {
      disposed: false,
      boundVaultId: "solo-vault",
      lastSaveError: null,
      isGuestBlocked: () => false,
      repository: {
        list: async () => ({ effectiveActiveId: null, entries: [] }),
        load: async () => ({
          condition: "normal" as const,
          session: savedSession,
        }),
        save: async (rev: number | null, next: AdventureSession) => {
          savedSession = { ...next, revision: (rev ?? next.revision) + 1 };
          return { ok: true as const, session: savedSession };
        },
        savePinned: async (next: AdventureSession) => {
          savedSession = { ...next, revision: next.revision + 1 };
          return { ok: true as const, session: savedSession };
        },
        archive: async () => ({ ok: true as const, session: savedSession }),
      },
      wrapGeneration: <T>(service: T) => service,
      wrapOoc: <T>(service: T) => service,
      wrapSummary: <T>(service: T) => service,
    } as unknown as SoloAdventureSessionController;

    const manager = createSoloManager(controllerStub, {
      generation: harness.generation,
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      clearGenerationInteraction: async (id) =>
        harness.generation.clearInteraction(id),
      confirmGenerationInteraction: async (id, rev) =>
        harness.generation.confirmInteraction(id, rev),
      authority: {
        acquire: async (key) => ({
          ok: true,
          lease: {
            ...key,
            ownerId: "owner",
            fencingToken: 1,
            expiresAt: Date.now() + 10_000,
          },
        }),
        verify: async () => true,
        renew: async (lease) => ({ ok: true, lease }),
        release: async () => {},
      } as unknown as Parameters<typeof createSoloManager>[1]["authority"],
      now: () => now,
      idGenerator: (() => {
        let i = 0;
        return () => `turn-id-${++i}`;
      })(),
    });

    await manager.open("solo-vault", savedSession.id);
    expect(manager.session?.id).toBe(savedSession.id);
    expect(manager.phase).toBe("ready");

    // Turn 1: ADR-018 Interaction -> /v1/responses, no tools
    await manager.submitAction("Walk toward the lighthouse.");
    expect(manager.session?.turns).toHaveLength(1);
    expect(manager.session?.turns[0]?.generation?.transport).toBe(
      "interaction",
    );
    expect(harness.upstreamCalls).toHaveLength(1);
    expect(harness.upstreamCalls[0]?.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[0]?.body.tools).toBeUndefined();

    // Turn 2: continuation threads previous_response_id and sends incremental stateDelta
    await manager.submitAction("Knock on the lighthouse door.");
    expect(manager.session?.turns).toHaveLength(2);
    expect(harness.upstreamCalls).toHaveLength(2);
    expect(harness.upstreamCalls[1]?.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[1]?.body.previous_response_id).toBe("resp-1");
    expect(JSON.parse(harness.upstreamCalls[1]?.body.input)).toHaveProperty(
      "stateDelta",
    );

    // Turn 3: when Interactions are unavailable, falls back to generateStateless SSE streaming
    interactionUnavailable = true;
    await manager.submitAction("Peer through the salt-frosted window.");
    expect(manager.session?.turns).toHaveLength(3);
    expect(manager.session?.turns[2]?.generation?.transport).toBe("stateless");
    const chatCall = harness.upstreamCalls.find((c) =>
      c.url.includes("/v1/chat/completions"),
    );
    expect(chatCall).toBeDefined();
    expect(chatCall?.body.stream).toBe(true);
    expect(chatCall?.body.tools).toBeUndefined();
    await manager.destroy();
  });

  it("routes empty-Vault and secret-only-Vault /adventure turns through ADR-018 Interactions with zero tools or secret leakage", async () => {
    const harness = createProxyClientHarness((url) => {
      if (url.includes("/v1/responses")) {
        const count = harness.upstreamCalls.filter((c) =>
          c.url.includes("/v1/responses"),
        ).length;
        return makeOpenAiResponsesSuccess(
          `empty-resp-${count}`,
          makeTurnJson(`Empty vault beat ${count}.`),
        );
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });
    restoreCallbacks.push(harness.restoreFetch);

    // Empty Vault
    const emptyVaultSource: AdventureVaultToolSource = {
      activeVaultId: "vault-1",
      isInitialized: true,
      entities: {},
      allEntities: [],
    };
    let emptySaved: AdventureSession | null = null;
    const emptyRuntime = createAdventureRuntime({
      generation: harness.generation,
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      repository: {
        list: async () => ({ effectiveActiveId: null, entries: [] }),
        load: async () => ({ condition: "normal", session: emptySaved! }),
        save: async (expectedRevision, next) => {
          emptySaved = {
            ...next,
            revision: (expectedRevision ?? next.revision) + 1,
          };
          return { ok: true, session: emptySaved };
        },
        savePinned: async (next) => {
          emptySaved = { ...next, revision: next.revision + 1 };
          return { ok: true, session: emptySaved };
        },
        archive: async () => ({ ok: true, session: emptySaved! }),
      },
      createVaultToolExecutor: (vaultId, session) =>
        createEligibleAdventureVaultToolExecutor(
          vaultId,
          emptyVaultSource,
          undefined,
          session,
        ),
      clearGenerationInteraction: async (id) =>
        harness.generation.clearInteraction(id),
      confirmGenerationInteraction: async (id, rev) =>
        harness.generation.confirmInteraction(id, rev),
    });
    const emptyActions = new AdventureActions(emptyRuntime.runtime);
    // Turn 1: ADR-018 Interaction -> /v1/responses, no tools
    await emptyActions.submitAction("Survey the empty road.");
    await emptyActions.submitAction("Continue down the lane.");
    expect(emptyRuntime.state.consultingVault).toBe(false);
    expect(emptyRuntime.state.session?.turns).toHaveLength(2);
    expect(emptyRuntime.state.session?.turns[1]?.generation).toMatchObject({
      transport: "interaction",
      threadMode: "continued",
    });
    expect(harness.upstreamCalls[0]?.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[1]?.body.previous_response_id).toBe(
      "empty-resp-1",
    );
    expect(harness.upstreamCalls[0]?.body.tools).toBeUndefined();

    // Secret-only Vault (draft, report, gm-only, hidden, Fog-of-War)
    const secretEntities: Record<string, Entity> = {
      d1: makeVaultEntity({
        id: "d1",
        title: "Secret Draft",
        type: "note",
        content: "TOP-SECRET-DRAFT",
        status: "draft",
      }),
      g1: makeVaultEntity({
        id: "g1",
        title: "Secret Guild",
        type: "faction",
        content: "TOP-SECRET-GM-ONLY",
        visibility: "gm-only" as Entity["visibility"],
      }),
      h1: makeVaultEntity({
        id: "h1",
        title: "Secret Crypt",
        type: "location",
        content: "TOP-SECRET-HIDDEN",
        visibility: "hidden",
        labels: ["hidden"],
      }),
    };
    const secretVaultSource: AdventureVaultToolSource = {
      activeVaultId: "vault-1",
      isInitialized: true,
      entities: secretEntities,
      allEntities: Object.values(secretEntities),
    };
    const secretRuntime = createAdventureRuntime({
      generation: harness.generation,
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      createVaultToolExecutor: (vaultId, session) =>
        createEligibleAdventureVaultToolExecutor(
          vaultId,
          secretVaultSource,
          undefined,
          session,
        ),
    });
    const secretActions = new AdventureActions(secretRuntime.runtime);
    await secretActions.submitAction("Check the shadows.");
    expect(secretRuntime.state.session?.turns).toHaveLength(1);
    const lastUpstream = harness.upstreamCalls.at(-1)!;
    expect(lastUpstream.url).toContain("/v1/responses");
    expect(lastUpstream.body.tools).toBeUndefined();
    const serializedUpstream = JSON.stringify(harness.upstreamCalls);
    expect(serializedUpstream).not.toContain("TOP-SECRET-DRAFT");
    expect(serializedUpstream).not.toContain("TOP-SECRET-GM-ONLY");
    expect(serializedUpstream).not.toContain("TOP-SECRET-HIDDEN");
  });

  it("routes populated-Vault /adventure turns through AdventureToolGeneration with round-0 json_schema, tools, secrecy stripping, 1-round 0-tool commit, and repair", async () => {
    let mode: "tool-call" | "zero-tool" | "repair" = "tool-call";
    let chatRound = 0;

    const harness = createProxyClientHarness((url) => {
      chatRound += 1;
      if (mode === "repair" && chatRound === 2) {
        if (!url.includes("/v1/chat/completions")) {
          throw new Error(
            `Expected /v1/chat/completions on repair, got ${url}`,
          );
        }
        return makeOpenAiChatJsonSuccess(
          makeTurnJson("Repaired structured turn succeeds."),
        );
      }
      if (!url.includes("/v1/responses")) {
        throw new Error(`Expected /v1/responses, got ${url}`);
      }
      if (mode === "tool-call") {
        if (chatRound === 1) {
          return makeOpenAiResponsesToolCallSuccess("resp-tool-1", [
            {
              id: "call-1",
              name: "search_vault",
              args: { query: "Maren" },
            },
            {
              id: "call-2",
              name: "get_entity",
              args: { id: "npc-maren" },
            },
          ]);
        }
        return makeOpenAiResponsesSuccess(
          "resp-tool-2",
          makeTurnJson("Maren waves from the harbour beacon."),
        );
      }
      if (mode === "zero-tool") {
        return makeOpenAiResponsesSuccess(
          "resp-zero-1",
          makeTurnJson("Fog lifts over the breakwater in a single round."),
        );
      }
      // mode === "repair" round 1: valid JSON schema shape (whitespace narration) fails parseAdventureResponse -> triggers client repair round
      return makeOpenAiResponsesSuccess("resp-bad-1", makeTurnJson("   "));
    });
    restoreCallbacks.push(harness.restoreFetch);

    const maren = makeVaultEntity({
      id: "npc-maren",
      title: "Maren the Lantern-Keeper",
      type: "character",
      content: "Tends the north breakwater beacon.",
      lore: "GM-SECRET-LORE-LEDGER: Smuggled the seal.",
    });
    const populatedVault: AdventureVaultToolSource = {
      activeVaultId: "vault-1",
      isInitialized: true,
      entities: { "npc-maren": maren },
      allEntities: [maren],
    };

    const { state, runtime } = createAdventureRuntime({
      generation: harness.generation,
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      createVaultToolExecutor: (vaultId, session) =>
        createEligibleAdventureVaultToolExecutor(
          vaultId,
          populatedVault,
          undefined,
          session,
        ),
    });
    const actions = new AdventureActions(runtime);

    // Case A: Tool call on round 0 -> executes search_vault + get_entity, strips lore, commits toolCalls
    mode = "tool-call";
    chatRound = 0;
    await actions.submitAction("Ask Maren about the beacon.");
    expect(state.session?.turns).toHaveLength(1);
    const turnA = state.session!.turns[0]!;
    expect(turnA.generation?.transport).toBe("stateless");
    expect(turnA.generation?.toolCalls?.map((c) => c.name)).toEqual([
      "search_vault",
      "get_entity",
    ]);
    // Round 0 forwarded VAULT_TOOL_DECLARATIONS + flattened json_schema + default reasoning.effort ("low") via /v1/responses
    expect(harness.upstreamCalls[0]!.url).toContain("/v1/responses");
    const round0Body = harness.upstreamCalls[0]!.body;
    expect(round0Body.store).toBe(false);
    expect(round0Body.tools).toHaveLength(3);
    expect(round0Body.text?.format?.type).toBe("json_schema");
    expect(round0Body.text?.format?.strict).toBe(false);
    expect(round0Body.reasoning).toEqual({ effort: "low" });
    // Round 1 (after tool call) received function_call + function_call_output WITHOUT lore while keeping json_schema + reasoning.effort
    expect(harness.upstreamCalls[1]!.url).toContain("/v1/responses");
    const round1Body = harness.upstreamCalls[1]!.body;
    expect(round1Body.store).toBe(false);
    expect(round1Body.tools).toHaveLength(3);
    expect(round1Body.text?.format?.type).toBe("json_schema");
    expect(round1Body.reasoning).toEqual({ effort: "low" });
    expect(
      round1Body.input.some(
        (item: Record<string, unknown>) =>
          item.type === "function_call" && item.name === "search_vault",
      ),
    ).toBe(true);
    expect(
      round1Body.input.some(
        (item: Record<string, unknown>) => item.type === "function_call_output",
      ),
    ).toBe(true);
    expect(JSON.stringify(round1Body.input)).toContain(
      "Tends the north breakwater beacon.",
    );
    expect(JSON.stringify(round1Body.input)).not.toContain(
      "GM-SECRET-LORE-LEDGER",
    );

    // Case B: 0-tool direct JSON response commits in 1 round
    mode = "zero-tool";
    chatRound = 0;
    const callsBeforeB = harness.upstreamCalls.length;
    await actions.submitAction("Watch the breakwater.");
    expect(harness.upstreamCalls.length - callsBeforeB).toBe(1);
    expect(state.session?.turns).toHaveLength(2);
    expect(harness.upstreamCalls[callsBeforeB]!.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[callsBeforeB]!.body.store).toBe(false);
    expect(harness.upstreamCalls[callsBeforeB]!.body.text?.format?.type).toBe(
      "json_schema",
    );
    expect(harness.upstreamCalls[callsBeforeB]!.body.reasoning).toEqual({
      effort: "low",
    });

    // Case C: Malformed JSON on round 0 triggers single repair round without tools and preserves explicit reasoningEffort
    mode = "repair";
    chatRound = 0;
    const callsBeforeC = harness.upstreamCalls.length;
    const repaired = await runtime.deps.generation.generate(
      {
        session: state.session!,
        phase: "action",
        playerAction: "Inspect the pier lock.",
        anchors: [],
        relevant: [],
      },
      { reasoningEffort: "medium" },
    );
    expect(repaired.kind).toBe("complete");
    expect(harness.upstreamCalls.length - callsBeforeC).toBe(2);
    expect(harness.upstreamCalls[callsBeforeC]!.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[callsBeforeC]!.body.reasoning).toEqual({
      effort: "medium",
    });
    const repairCall = harness.upstreamCalls[callsBeforeC + 1]!;
    expect(repairCall.url).toContain("/v1/chat/completions");
    const repairBody = repairCall.body;
    expect(repairBody.tools).toBeUndefined();
    expect(repairBody.response_format?.type).toBe("json_schema");
    expect(repairBody.reasoning_effort).toBe("medium");
  });

  it("preserves explicit request.executeVaultTool override even on an empty Vault", async () => {
    const harness = createProxyClientHarness((url) => {
      if (url.includes("/v1/responses")) {
        return makeOpenAiResponsesSuccess(
          "resp-override-1",
          makeTurnJson("Override executor route completed."),
        );
      }
      throw new Error(`Expected /v1/responses, got ${url}`);
    });
    restoreCallbacks.push(harness.restoreFetch);

    const { state, runtime } = createAdventureRuntime({
      generation: harness.generation,
      artworkCatalogue: () => [],
      warmArtworkCatalogue: () => {},
      createVaultToolExecutor: () => undefined,
    });

    const explicitExecutor = vi.fn().mockResolvedValue({
      ok: true,
      name: "search_vault",
      entityIds: [],
      response: { results: [] },
    });

    const proposal = await runtime.deps.generation.generate({
      session: state.session!,
      phase: "action",
      playerAction: "Use explicit tool override.",
      anchors: [],
      relevant: [],
      executeVaultTool: explicitExecutor,
    });

    expect(proposal.kind).toBe("complete");
    expect(harness.upstreamCalls).toHaveLength(1);
    expect(harness.upstreamCalls[0]!.url).toContain("/v1/responses");
    expect(harness.upstreamCalls[0]!.body.store).toBe(false);
    expect(harness.upstreamCalls[0]!.body.tools).toHaveLength(3);
    expect(harness.upstreamCalls[0]!.body.text?.format?.type).toBe(
      "json_schema",
    );
  });
});

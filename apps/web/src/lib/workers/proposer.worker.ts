/// <reference lib="webworker" />
import {
  DefaultTextGenerationService,
  RelayedSessionToken,
  aiClientManager,
  type CachedToken,
} from "@codex/ai-engine";
import {
  CONNECTIONS_RESPONSE_SCHEMA,
  CONNECTION_PROPOSER_SYSTEM_INSTRUCTION,
  buildConnectionProposerPrompt,
  parseAndResolveProposals,
  type Proposal,
} from "@codex/proposer";
import type {
  TextGenerationService,
  TextGenerationToolTurnRequest,
} from "schema";
import { systemClock } from "#lib/utils/runtime-deps.js";

const sessionToken = new RelayedSessionToken();
aiClientManager.setSessionManager(sessionToken);

const pendingTokenRequests = new Map<
  string,
  (token: CachedToken | null) => void
>();

function requestTokenFromMainThread(
  forceRefresh: boolean,
): Promise<CachedToken | null> {
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    pendingTokenRequests.set(id, resolve);
    self.postMessage({
      type: "REQUEST_SESSION_TOKEN",
      id,
      payload: { forceRefresh },
    });
  });
}

sessionToken.setPuller(requestTokenFromMainThread);

async function analyzeEntityWithModel(
  apiKey: string,
  modelName: string,
  vaultId: string,
  entityId: string,
  content: string,
  availableTargets: { id: string; name: string }[],
  clientManager = aiClientManager,
): Promise<Proposal[]> {
  if (!content.trim() || availableTargets.length === 0) {
    return [];
  }

  const model = await clientManager.getModel(
    apiKey,
    modelName,
    CONNECTION_PROPOSER_SYSTEM_INSTRUCTION,
  );
  const prompt = buildConnectionProposerPrompt({
    entityId,
    content,
    availableTargets,
  });

  const result = await model.generateContent({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: CONNECTIONS_RESPONSE_SCHEMA as any,
    },
  });
  return parseAndResolveProposals(result.response.text(), {
    vaultId,
    sourceId: entityId,
    availableTargets,
    now: () => systemClock.now(),
  });
}

function handleSessionTokenMessage(
  type: string,
  id: string | undefined,
  payload: unknown,
): boolean {
  if (type === "SESSION_TOKEN") {
    sessionToken.setToken((payload as CachedToken | null) ?? null);
    return true;
  }

  if (type === "SESSION_TOKEN_RESPONSE") {
    const resolve = id ? pendingTokenRequests.get(id) : undefined;
    if (resolve) {
      pendingTokenRequests.delete(id!);
      resolve((payload as CachedToken | null) ?? null);
    }
    return true;
  }

  return false;
}

export interface ProposerWorkerHandlerDependencies {
  postMessage?: (message: unknown) => void;
  close?: () => void;
  textGeneration?: Pick<TextGenerationService, "generateToolTurn">;
  clientManager?: typeof aiClientManager;
}

function abortAllToolTurns(controllers: Map<string, AbortController>): void {
  for (const controller of controllers.values()) {
    controller.abort();
  }
  controllers.clear();
}

async function handleToolTurnMessage(
  id: string,
  payload: unknown,
  textGeneration: Pick<TextGenerationService, "generateToolTurn">,
  toolTurnControllers: Map<string, AbortController>,
  postMessage: (message: unknown) => void,
): Promise<void> {
  const controller = new AbortController();
  toolTurnControllers.set(id, controller);
  try {
    if (!textGeneration.generateToolTurn) {
      throw new Error("Proposer vault tools are unavailable");
    }
    const result = await textGeneration.generateToolTurn({
      ...(payload as Omit<TextGenerationToolTurnRequest, "signal">),
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      const error = new Error("Aborted in worker");
      error.name = "AbortError";
      throw error;
    }
    postMessage({ type: "TOOL_TURN_RESULT", payload: result, id });
  } finally {
    if (toolTurnControllers.get(id) === controller) {
      toolTurnControllers.delete(id);
    }
  }
}

async function dispatchWorkerRequest(
  type: string,
  id: string,
  payload: any,
  deps: {
    clientManager: typeof aiClientManager;
    textGeneration: Pick<TextGenerationService, "generateToolTurn">;
    toolTurnControllers: Map<string, AbortController>;
    postMessage: (message: unknown) => void;
  },
): Promise<void> {
  if (type === "ANALYZE") {
    const proposals = await analyzeEntityWithModel(
      payload.apiKey,
      payload.modelName,
      payload.vaultId,
      payload.entityId,
      payload.content,
      payload.availableTargets,
      deps.clientManager,
    );
    deps.postMessage({ type: "ANALYZE_RESULT", payload: proposals, id });
    return;
  }
  if (type === "TOOL_TURN") {
    await handleToolTurnMessage(
      id,
      payload,
      deps.textGeneration,
      deps.toolTurnControllers,
      deps.postMessage,
    );
    return;
  }
  if (type === "CANCEL_TOOL_TURN") {
    deps.toolTurnControllers.get(id)?.abort();
  }
}

function buildWorkerErrorMessage(err: unknown, id: string) {
  const message =
    err && typeof err === "object" && "message" in err
      ? String((err as { message?: unknown }).message ?? err)
      : String(err);
  const name =
    err && typeof err === "object" && "name" in err
      ? (err as { name?: unknown }).name
      : undefined;
  return {
    type: "ERROR",
    payload: message,
    ...(typeof name === "string" && name.length > 0 ? { errorName: name } : {}),
    id,
  };
}

/** Builds the worker message handler with injectable transport and AI service for testing. */
export function createProposerWorkerHandler(
  deps: ProposerWorkerHandlerDependencies = {},
): (event: MessageEvent) => Promise<void> {
  const postMessage =
    deps.postMessage ?? ((message: unknown) => self.postMessage(message));
  const closeWorker = deps.close ?? (() => self.close());
  const clientManager = deps.clientManager ?? aiClientManager;
  const textGeneration =
    deps.textGeneration ?? new DefaultTextGenerationService(clientManager);
  const toolTurnControllers = new Map<string, AbortController>();

  return async (e: MessageEvent) => {
    const data = e.data;
    if (!data || typeof data !== "object") {
      console.warn("ProposerWorker: Received malformed message", data);
      return;
    }
    const { type, payload, id } = data as {
      type?: string;
      payload?: unknown;
      id?: string;
    };

    if (type && handleSessionTokenMessage(type, id, payload)) return;
    if (type === "SHUTDOWN") {
      abortAllToolTurns(toolTurnControllers);
      closeWorker();
      return;
    }
    if (!type || !id) {
      console.warn("ProposerWorker: Received malformed message", data);
      return;
    }

    try {
      await dispatchWorkerRequest(type, id, payload, {
        clientManager,
        textGeneration,
        toolTurnControllers,
        postMessage,
      });
    } catch (err) {
      postMessage(buildWorkerErrorMessage(err, id));
    }
  };
}

if (typeof self !== "undefined") {
  self.onmessage = createProposerWorkerHandler();
}

export {};

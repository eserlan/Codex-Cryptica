/** Offline frozen-input baseline shared by the Adventure effort evaluator. No provider calls. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  applyCompletedTurn,
  buildAdventureOocPrompt,
  createScenarioState,
  type AdventureSession,
  type ScenarioItem,
} from "@codex/adventure-engine";
import type {
  AdventureAIClient,
  AdventureGenerationInfo,
  AdventureTurnGenerationRequest,
} from "../packages/ai-engine/src/adventure-generation.types";
import { AdventureTurnGenerationService } from "@codex/ai-engine";
import { AdventureOocService } from "../packages/ai-engine/src/adventure-ooc.service";
import {
  session as freshSession,
  proposal,
  now,
} from "../packages/adventure-engine/tests/reducer-fixtures";

function matureSession(): AdventureSession {
  let session = freshSession();
  for (let i = 1; i <= 65; i++) {
    const reply = proposal();
    reply.narration =
      "At the market the guide notes a different street and its traders. The city remains peaceful. ".repeat(
        6,
      );
    reply.visiblePatch.knownFacts.add = [
      {
        text: `Market ledger entry ${i}: ${"The traders gather at the gate to record supplies. ".repeat(5)}`,
        source: "provisional",
      },
    ];
    const result = applyCompletedTurn(
      session,
      reply,
      {
        turnId: "turn-" + i,
        inputId: "input-" + i,
        playerAction: "Observe the market",
        now,
      },
      now,
      () => "fact-" + i,
    );
    if (!result.ok) throw new Error("invalid frozen baseline");
    session = result.value;
  }
  const items: ScenarioItem[] = Array.from({ length: 8 }, (_, index) => ({
    ...createScenarioState({
      id: "noise-" + index,
      origin: { kind: "rumour" },
      playerVisible: {
        rumour: "A distant caravan has misplaced its cargo. ".repeat(8).trim(),
        lead: "A distant caravan",
      },
      gmOnly: {
        truth: "The cargo was sent to a different merchant. ".repeat(8).trim(),
      },
    }),
    knowledge: "unheard",
    anchorRefs: [],
    revealedSecretIds: [],
    secretBindings: { truth: "truth-" + index, eventIds: {} },
  }));
  return {
    ...session,
    scenarioCollection: { version: 1, focusedScenarioId: null, items },
  };
}

const capital = {
  recordId: "capital",
  displayName: "Haven",
  content: "Haven is the capital of Aster.",
  role: "anchor" as const,
};
const actions = [
  ["clarification", "What is the capital of Aster?"],
  ["conversation", "Ask the innkeeper about her work."],
  ["scene", "Enter the market square."],
  ["investigation", "Examine the merchant's ledger for a missing shipment."],
  ["travel-rest", "Follow the road and rest at the next inn."],
] as const;

function capturedRequest(input: string, instruction: string, schema: unknown) {
  return {
    inputChars: input.length,
    inputSha256: createHash("sha256").update(input).digest("hex"),
    instructionSha256: createHash("sha256").update(instruction).digest("hex"),
    systemInstructionChars: instruction.length,
    responseSchemaChars: schema ? JSON.stringify(schema).length : 0,
  };
}

function capturingClient(
  captures: ReturnType<typeof capturedRequest>[],
): AdventureAIClient {
  return {
    getModel: async () => {
      throw new Error("Unexpected fallback");
    },
    sendInteraction: async (params) => {
      captures.push(
        capturedRequest(
          params.input,
          params.systemInstruction ?? "",
          params.generationConfig?.responseSchema,
        ),
      );
      return {
        id: "synthetic-" + captures.length,
        text: JSON.stringify(proposal()),
      };
    },
  };
}

function measuredInputChars(
  info: AdventureGenerationInfo | undefined,
): number | undefined {
  return info?.contextDiagnostics?.attempts[0]?.inputChars;
}

function assertMeasurement(actual: number, diagnostic: number | undefined) {
  if (diagnostic !== undefined && actual !== diagnostic)
    throw new Error("measurement mismatch");
}

async function measurePlay(
  request: AdventureTurnGenerationRequest,
  model: string,
  continued: boolean,
) {
  const captures: ReturnType<typeof capturedRequest>[] = [];
  const client = capturingClient(captures);
  const service = new AdventureTurnGenerationService(client);
  if (continued) {
    await service.generate(request, {
      modelName: model,
      reasoningEffort: "low",
    });
    service.confirmInteraction(
      request.session.id,
      request.session.revision + 1,
    );
    request = {
      ...request,
      session: { ...request.session, revision: request.session.revision + 1 },
    };
  }
  const generated = await service.generate(request, {
    modelName: model,
    reasoningEffort: "low",
  });
  const actual = captures.at(-1)!;
  assertMeasurement(
    actual.inputChars,
    measuredInputChars(generated.generationInfo),
  );
  return {
    logicalInputChars: generated.generationInfo?.requestChars,
    ...actual,
    contextMode: continued ? "continued" : "fresh",
  };
}

async function measureOoc(session: AdventureSession) {
  const request = buildAdventureOocPrompt({
    session,
    question: actions[0][1],
    anchors: [capital],
    relevant: [],
  });
  let captured: ReturnType<typeof capturedRequest> | undefined;
  const service = new AdventureOocService({
    async getModel(_key, _model, instruction) {
      return {
        async generateContent(input) {
          const payload = input as {
            contents: Array<{ parts: Array<{ text: string }> }>;
          };
          captured = capturedRequest(
            payload.contents[0]!.parts[0]!.text,
            instruction ?? "",
            undefined,
          );
          return {
            response: {
              text: () => '{"answer":"Haven.","classification":"established"}',
            },
          };
        },
      };
    },
  });
  await service.ask(request);
  if (!captured) throw new Error("Ask GM did not dispatch");
  return {
    logicalInputChars: request.serializedPrompt.length,
    ...captured,
    contextMode: "fresh",
  };
}

export async function writeContextBaseline(
  output: string,
  model: string,
  directorEnabled: boolean,
  imported: AdventureTurnGenerationRequest,
): Promise<void> {
  // No network is used; Bun reports navigator.onLine=false in offline runners.
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine: true },
    configurable: true,
  });
  const mature = matureSession();
  const requests = actions.map(([name, playerAction]) => ({
    name,
    request: {
      session: mature,
      phase: "action" as const,
      playerAction,
      anchors: [capital],
      relevant: [],
      directorEnabled,
    },
  }));
  const roll = {
    ...requests[3]!.request,
    phase: "roll-resolution" as const,
    rollResolution: { kind: "numeric" as const, value: 16 },
  };
  const cases: { name: string; request: AdventureTurnGenerationRequest }[] = [
    ...requests,
    { name: "roll-resolution", request: roll },
    { name: "imported-adventure", request: { ...imported, directorEnabled } },
  ];
  const results = [];
  for (const { name, request } of cases) {
    results.push({
      name,
      turns: request.session.turns.length,
      ...(await measurePlay(request, model, false)),
    });
    results.push({
      name,
      turns: request.session.turns.length,
      ...(await measurePlay(request, model, true)),
    });
  }
  results.push({
    name: "ask-gm-capital",
    turns: mature.turns.length,
    ...(await measureOoc(mature)),
  });
  const report = {
    schemaVersion: 1,
    fixture: "synthetic-65-turn-v1 + frozen effort opening",
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    model,
    directorEnabled,
    providerUsage: "unavailable (mock transport; no provider calls)",
    results,
  };
  await mkdir(output, { recursive: true });
  const path = resolve(output, "context-baseline.json");
  await writeFile(path, JSON.stringify(report, null, 2) + "\n");
  console.log("Wrote " + path);
}

import { expect, test } from "bun:test";
import { proposal } from "../packages/adventure-engine/tests/reducer-fixtures";
import {
  adventureTurnResponseSchema,
  buildAdventureContentInput,
  parseAdventureResponse,
} from "../packages/ai-engine/src/adventure-response-schema";
import type { AdventureAIClient } from "../packages/ai-engine/src/adventure-generation.types";
import { exchangeClient } from "./adventure-exchange-client";
import {
  decodeExchangeInput,
  sparseProposal,
} from "./adventure-exchange-codec";

const instruction =
  "Return JSON\n" + JSON.stringify(adventureTurnResponseSchema);
const input = JSON.stringify({
  stateDelta: { location: null },
  playerAction: "Go east",
});
const output = JSON.stringify(proposal());
const sparse = JSON.stringify(sparseProposal(proposal()));

test("interaction adapter preserves thread and configuration, rehydrates before production parser", async () => {
  let seen:
    | Parameters<NonNullable<AdventureAIClient["sendInteraction"]>>[0]
    | undefined;
  const base: AdventureAIClient = {
    async getModel() {
      throw new Error("unexpected stateless call");
    },
    async sendInteraction(params) {
      seen = params;
      return {
        id: "next",
        text: sparse,
        usage: { inputTokens: 100, outputTokens: 30 },
      };
    },
  };
  const result = await exchangeClient(base, "sparse-output").sendInteraction!({
    model: "luna-fast",
    input,
    systemInstruction: instruction,
    previousInteractionId: "previous",
    generationConfig: {
      responseSchema: adventureTurnResponseSchema,
      responseMimeType: "application/json",
    },
    reasoningEffort: "low",
  });
  expect(seen).toMatchObject({
    input,
    previousInteractionId: "previous",
    reasoningEffort: "low",
  });
  expect(seen?.generationConfig?.responseSchema).not.toEqual(
    adventureTurnResponseSchema,
  );
  expect(parseAdventureResponse(result.text)).toEqual(
    parseAdventureResponse(output),
  );
  expect(result.usage?.outputTokens).toBe(30);
  expect(exchangeClient(base, "baseline")).toBe(base);
});

test("stateless adapter preserves native structured response, input-only arm keeps schema", async () => {
  const payload = buildAdventureContentInput(input);
  for (const arm of ["markdown", "compact-json", "sparse-output"] as const) {
    let seen: typeof payload | undefined;
    let seenInstruction: string | undefined;
    const base: AdventureAIClient = {
      async getModel(_key, _model, system) {
        seenInstruction = system;
        return {
          async generateContent(value) {
            seen = value as typeof payload;
            return {
              response: {
                text: () => (arm === "sparse-output" ? sparse : output),
              },
            };
          },
        };
      },
    };
    const model = await exchangeClient(base, arm).getModel(
      "",
      "luna-fast",
      instruction,
    );
    const result = await model.generateContent(payload);
    expect(seenInstruction).not.toBe(instruction);
    expect(seen!.generationConfig.responseMimeType).toBe("application/json");
    if (arm === "sparse-output") {
      expect(seen!.contents[0]!.parts[0]!.text).toBe(input);
      expect(seen!.generationConfig.responseSchema).not.toEqual(
        adventureTurnResponseSchema,
      );
    } else {
      expect(
        decodeExchangeInput(seen!.contents[0]!.parts[0]!.text, arm),
      ).toEqual(JSON.parse(input));
      expect(seen!.generationConfig.responseSchema).toEqual(
        adventureTurnResponseSchema,
      );
    }
    expect(parseAdventureResponse(result.response.text())).toEqual(
      parseAdventureResponse(output),
    );
  }
});

test("sparse output never changes Ask GM response/schema", async () => {
  const reply = '{"answer":"Haven","classification":"established"}';
  const payload = {
    contents: [{ role: "user", parts: [{ text: input }] }],
    generationConfig: { responseSchema: { type: "object" } },
  };
  let seen: unknown;
  const model = await exchangeClient(
    {
      async getModel(_key, _model, system) {
        expect(system).toBe("Ask GM");
        return {
          async generateContent(value) {
            seen = value;
            return { response: { text: () => reply } };
          },
        };
      },
    },
    "sparse-output",
  ).getModel("", "luna-fast", "Ask GM");
  expect((await model.generateContent(payload)).response.text()).toBe(reply);
  expect(seen).toEqual(payload);
});

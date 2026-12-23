import { afterEach, describe, expect, it, vi } from "vitest";
import {
  // Test-only cross-layer contract import locking prompt marker parity with generator-engine.
  // fallow-ignore-next-line boundary-violation
  buildNpcPrompt,
  buildSettlementPrompt,
} from "../../../../../packages/generator-engine/src/index";
import type { Env } from "../env";
import {
  NAMING_RULE_MARKER,
  bodyContainsNamingRule,
  formatExtraAvoidedNamesLine,
  injectExtraAvoidedNames,
} from "../extra-avoided-names";
import worker from "../index";

const STAGING_ORIGIN = "https://staging.codexcryptica.com";
const PROD_ORIGIN = "https://codexcryptica.com";
const AVOIDED_NAMES = ["Bram", "Oakhill-West", "D'Arcy"];
const EXPECTED_LINE = `Unless the user supplied them, also avoid these names: ${AVOIDED_NAMES.join(", ")}.`;

function makeKv(varsByEnv: Record<"staging" | "prod", unknown>) {
  const get = vi.fn(async (key: string) => {
    if (key === "vars:staging" && varsByEnv.staging !== undefined) {
      return typeof varsByEnv.staging === "string"
        ? varsByEnv.staging
        : JSON.stringify(varsByEnv.staging);
    }
    if (key === "vars:prod" && varsByEnv.prod !== undefined) {
      return typeof varsByEnv.prod === "string"
        ? varsByEnv.prod
        : JSON.stringify(varsByEnv.prod);
    }
    return null;
  });
  return { get };
}

function makeWorkerEnv(
  varsByEnv: Record<"staging" | "prod", unknown> = {
    staging: { extraAvoidedNames: AVOIDED_NAMES },
    prod: undefined,
  },
) {
  const kv = makeKv(varsByEnv);
  const env: Env = {
    GEMINI_API_KEY: "gemini-test-key",
    OPENAI_API_KEY: "openai-test-key",
    FEATURE_FLAGS: kv,
  };
  return { env, kv };
}

function sseResponse(events: unknown[], done = true): Response {
  const chunks = events.map((event) => `data: ${JSON.stringify(event)}\n\n`);
  if (done) chunks.push("data: [DONE]\n\n");
  return new Response(chunks.join(""), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function stubUpstreamFetch(
  responder: (url: string, payload: Record<string, any>) => Response,
) {
  const calls: Array<{ url: string; payload: Record<string, any> }> = [];
  const spy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const payload = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url, payload });
    return responder(url, payload);
  });
  vi.stubGlobal("fetch", spy);
  return { calls, spy };
}

async function sendWorkerPost(
  body: unknown,
  env: Env,
  origin = STAGING_ORIGIN,
  path = "/",
) {
  const request = new Request(`https://oracle-proxy.test${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
    },
    body: JSON.stringify(body),
  });
  return worker.fetch(request, env, {} as ExecutionContext);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("extra-avoided-names helpers", () => {
  it("formats the single-line avoidance clause and detects the naming marker", () => {
    expect(formatExtraAvoidedNamesLine([])).toBe("");
    expect(formatExtraAvoidedNamesLine(AVOIDED_NAMES)).toBe(EXPECTED_LINE);
    expect(
      bodyContainsNamingRule({
        messages: [{ role: "user", content: "Generate a tavern." }],
      }),
    ).toBe(false);
    expect(
      bodyContainsNamingRule({
        messages: [{ role: "system", content: NAMING_RULE_MARKER }],
      }),
    ).toBe(true);
  });

  it("returns the exact input reference when names are empty or marker is absent, and injects only once", () => {
    const original = {
      system_instruction: `${NAMING_RULE_MARKER} Vane.`,
      contents: [{ parts: [{ text: `${NAMING_RULE_MARKER} Elara.` }] }],
    };
    expect(injectExtraAvoidedNames(original, [])).toBe(original);

    const noRule = { contents: [{ parts: [{ text: "Hello" }] }] };
    expect(injectExtraAvoidedNames(noRule, AVOIDED_NAMES)).toBe(noRule);

    const injected = injectExtraAvoidedNames(original, AVOIDED_NAMES);
    expect(injected).not.toBe(original);
    expect(injected.system_instruction).toBe(
      `${NAMING_RULE_MARKER} Vane.\n${EXPECTED_LINE}`,
    );
    expect(injected.contents[0].parts[0].text).toBe(
      `${NAMING_RULE_MARKER} Elara.`,
    );
  });
});

describe("extraAvoidedNames cross-layer worker contract", () => {
  it("injects into real buildNpcPrompt (systemInstruction) across buffered and streaming operation routes for OpenAI and Gemini", async () => {
    const npc = buildNpcPrompt({ role: "Blacksmith" }, "", () => 0.25);
    expect(npc.systemInstruction).toContain(NAMING_RULE_MARKER);

    const { env } = makeWorkerEnv();
    const { calls } = stubUpstreamFetch((url, payload) => {
      if (url.includes("api.openai.com/v1/chat/completions")) {
        if (payload.stream) {
          return sseResponse([
            { choices: [{ delta: { content: "Bramwell" } }] },
          ]);
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Bramwell" } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes(":streamGenerateContent")) {
        return sseResponse([
          { candidates: [{ content: { parts: [{ text: "Bramwell" }] } }] },
        ]);
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "Bramwell" }] } }],
        }),
        { status: 200 },
      );
    });

    const baseMessages = [
      { role: "system", content: npc.systemInstruction },
      { role: "user", content: npc.userMessage },
    ];

    // 1. OpenAI buffered
    const openAiBuffered = await sendWorkerPost(
      { operation: "freeform-generation", messages: baseMessages },
      env,
    );
    expect(openAiBuffered.status).toBe(200);
    expect(calls[0].url).toContain("api.openai.com/v1/chat/completions");
    expect(calls[0].payload.messages[0].content).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );
    expect(calls[0].payload.messages[1].content).toBe(npc.userMessage);

    // 2. OpenAI streaming
    const openAiStream = await sendWorkerPost(
      {
        operation: "freeform-generation",
        stream: true,
        messages: baseMessages,
      },
      env,
    );
    expect(openAiStream.status).toBe(200);
    await openAiStream.text();
    expect(calls[1].payload.messages[0].content).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );

    // 3. Gemini buffered
    const geminiBuffered = await sendWorkerPost(
      {
        operation: "freeform-generation",
        modelKeyOverride: "gemini-flash-lite",
        messages: baseMessages,
      },
      env,
    );
    expect(geminiBuffered.status).toBe(200);
    expect(calls[2].url).toContain(":generateContent");
    expect(calls[2].payload.system_instruction.parts[0].text).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );

    // 4. Gemini streaming
    const geminiStream = await sendWorkerPost(
      {
        operation: "freeform-generation",
        stream: true,
        modelKeyOverride: "gemini-flash-lite",
        messages: baseMessages,
      },
      env,
    );
    expect(geminiStream.status).toBe(200);
    await geminiStream.text();
    expect(calls[3].url).toContain(":streamGenerateContent");
    expect(calls[3].payload.system_instruction.parts[0].text).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );
  });

  it("injects into real buildSettlementPrompt (userMessage) across operation routes for OpenAI and Gemini", async () => {
    const settlement = buildSettlementPrompt({}, "", () => 0.25);
    expect(settlement.userMessage).toContain(NAMING_RULE_MARKER);

    const { env } = makeWorkerEnv();
    const { calls } = stubUpstreamFetch((url) => {
      const jsonText = JSON.stringify({ title: "Tidewatch" });
      if (url.includes("api.openai.com/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: jsonText } }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: jsonText }] } }],
        }),
        { status: 200 },
      );
    });

    const openAiResp = await sendWorkerPost(
      {
        operation: "structured-generation",
        messages: [{ role: "user", content: settlement.userMessage }],
      },
      env,
    );
    expect(openAiResp.status).toBe(200);
    expect(calls[0].payload.messages[0].content).toBe(
      `${settlement.userMessage}\n${EXPECTED_LINE}`,
    );

    const geminiResp = await sendWorkerPost(
      {
        operation: "structured-generation",
        modelKeyOverride: "gemini-flash-lite",
        messages: [{ role: "user", content: settlement.userMessage }],
      },
      env,
    );
    expect(geminiResp.status).toBe(200);
    expect(calls[1].payload.contents[0].parts[0].text).toBe(
      `${settlement.userMessage}\n${EXPECTED_LINE}`,
    );
  });

  it("injects across Interactions API (buffered and streaming) for OpenAI and Gemini", async () => {
    const npc = buildNpcPrompt({}, "", () => 0.25);
    const settlement = buildSettlementPrompt({}, "", () => 0.25);
    const { env } = makeWorkerEnv();
    const { calls } = stubUpstreamFetch((url, payload) => {
      if (url.includes("api.openai.com/v1/responses")) {
        if (payload.stream) {
          return sseResponse([
            { type: "response.output_text.delta", delta: "Done" },
            { type: "response.completed", response: { id: "resp_1" } },
          ]);
        }
        return new Response(
          JSON.stringify({
            id: "resp_1",
            output: [
              {
                type: "message",
                content: [{ type: "output_text", text: "Done" }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (payload.stream) {
        return sseResponse([
          {
            event_type: "step.start",
            index: 0,
            step: {
              type: "model_output",
              content: [{ type: "text", text: "Done" }],
            },
          },
          { event_type: "interaction.completed", interaction: { id: "v1_1" } },
        ]);
      }
      return new Response(
        JSON.stringify({
          id: "v1_1",
          steps: [{ content: [{ text: "Done" }] }],
        }),
        { status: 200 },
      );
    });

    // OpenAI buffered (system_instruction carries rule)
    expect(
      (
        await sendWorkerPost(
          {
            model: "luna-fast",
            system_instruction: npc.systemInstruction,
            input: npc.userMessage,
          },
          env,
        )
      ).status,
    ).toBe(200);
    expect(calls[0].url).toBe("https://api.openai.com/v1/responses");
    expect(calls[0].payload.instructions).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );

    // OpenAI streaming (array input carries rule)
    const openAiStream = await sendWorkerPost(
      {
        model: "luna-fast",
        stream: true,
        input: [
          {
            role: "user",
            content: [{ type: "input_text", text: settlement.userMessage }],
          },
        ],
      },
      env,
    );
    expect(openAiStream.status).toBe(200);
    await openAiStream.text();
    expect(calls[1].payload.input[0].content[0].text).toBe(
      `${settlement.userMessage}\n${EXPECTED_LINE}`,
    );

    // Gemini buffered (systemInstruction carries rule)
    expect(
      (
        await sendWorkerPost(
          {
            model: "gemini-flash-lite",
            systemInstruction: npc.systemInstruction,
            input: npc.userMessage,
          },
          env,
        )
      ).status,
    ).toBe(200);
    expect(calls[2].url).toContain("/v1beta/interactions");
    expect(calls[2].payload.system_instruction).toBe(
      `${npc.systemInstruction}\n${EXPECTED_LINE}`,
    );

    // Gemini streaming (input string carries rule)
    const geminiStream = await sendWorkerPost(
      {
        model: "gemini-flash-lite",
        stream: true,
        input: settlement.userMessage,
      },
      env,
    );
    expect(geminiStream.status).toBe(200);
    await geminiStream.text();
    expect(calls[3].payload.input).toBe(
      `${settlement.userMessage}\n${EXPECTED_LINE}`,
    );
  });

  it("injects into legacy Gemini contents passthrough", async () => {
    const settlement = buildSettlementPrompt({}, "", () => 0.25);
    const { env } = makeWorkerEnv();
    const { calls } = stubUpstreamFetch(
      () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "{}" }] } }],
          }),
          { status: 200 },
        ),
    );

    const res = await sendWorkerPost(
      {
        generationConfig: {
          systemInstruction: "You are an RPG assistant.",
        },
        contents: [
          {
            role: "user",
            parts: [{ text: settlement.userMessage }],
          },
        ],
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(calls[0].payload.contents[0].parts[0].text).toBe(
      `${settlement.userMessage}\n${EXPECTED_LINE}`,
    );
  });

  it("isolates staging vs prod, skips KV when the marker is absent, and leaves empty or corrupt KV lists untouched", async () => {
    const npc = buildNpcPrompt({}, "", () => 0.25);
    const { env, kv } = makeWorkerEnv({
      staging: { extraAvoidedNames: AVOIDED_NAMES },
      prod: undefined,
    });
    const { calls } = stubUpstreamFetch(
      () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Ok" } }],
          }),
          { status: 200 },
        ),
    );

    // 1. Prod stays untouched when only staging has extraAvoidedNames
    await sendWorkerPost(
      {
        operation: "freeform-generation",
        messages: [
          { role: "system", content: npc.systemInstruction },
          { role: "user", content: npc.userMessage },
        ],
      },
      env,
      PROD_ORIGIN,
    );
    expect(calls[0].payload.messages[0].content).toBe(npc.systemInstruction);
    expect(kv.get).toHaveBeenCalledWith("vars:prod");

    // 2. Requests without the naming marker pay zero KV reads
    kv.get.mockClear();
    await sendWorkerPost(
      {
        operation: "utility",
        messages: [{ role: "user", content: "Summarize this scene." }],
      },
      env,
      STAGING_ORIGIN,
    );
    expect(kv.get).not.toHaveBeenCalled();
    expect(calls[1].payload.messages[0].content).toBe("Summarize this scene.");

    // 3. Corrupt KV falls back to [] without breaking generation
    const corrupt = makeWorkerEnv({
      staging: "{not-json",
      prod: { extraAvoidedNames: ["Bad\nName"] },
    });
    await sendWorkerPost(
      {
        operation: "freeform-generation",
        messages: [
          { role: "system", content: npc.systemInstruction },
          { role: "user", content: npc.userMessage },
        ],
      },
      corrupt.env,
      STAGING_ORIGIN,
    );
    expect(calls[2].payload.messages[0].content).toBe(npc.systemInstruction);

    await sendWorkerPost(
      {
        operation: "freeform-generation",
        messages: [
          { role: "system", content: npc.systemInstruction },
          { role: "user", content: npc.userMessage },
        ],
      },
      corrupt.env,
      PROD_ORIGIN,
    );
    expect(calls[3].payload.messages[0].content).toBe(npc.systemInstruction);
  });
});

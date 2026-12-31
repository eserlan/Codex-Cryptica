import { describe, it, expect } from "vitest";
import {
  InteractionExpiredError,
  INTERACTION_MODEL_KEY,
  GENERATOR_INTERACTION_MODEL_KEY,
} from "@codex/ai-engine";
import { ProxyAIGeneratorGateway } from "./ai-generator-gateway";

describe("ProxyAIGeneratorGateway", () => {
  it("prepares the capability session before a no-key completion request", async () => {
    const order: string[] = [];
    const gateway = new ProxyAIGeneratorGateway(
      {
        getModel: async () => {
          order.push("request");
          return {
            generateContent: async () => ({
              response: { text: () => '{"title":"Done"}' },
            }),
          };
        },
      } as never,
      async () => {
        order.push("session");
      },
    );

    await gateway.complete("prompt", "system");

    expect(order).toEqual(["session", "request"]);
  });

  it("prepares the capability session before a no-key streaming request", async () => {
    const order: string[] = [];
    const gateway = new ProxyAIGeneratorGateway(
      {
        getModel: async () => {
          order.push("request");
          return {
            async *generateContentStream() {
              yield { type: "delta", text: '{"title":"Done"}' };
              yield { type: "complete", text: '{"title":"Done"}' };
            },
          };
        },
      } as never,
      async () => {
        order.push("session");
      },
    );

    const events = [];
    for await (const event of gateway.completeStream("prompt", "system")) {
      events.push(event);
    }

    expect(order).toEqual(["session", "request"]);
    expect(events.at(-1)).toMatchObject({ type: "complete" });
  });

  it("preserves an array envelope for downstream shape validation", async () => {
    const gateway = new ProxyAIGeneratorGateway({
      sendInteraction: async () => ({
        id: "interaction-array",
        text: '[{"title":"A"}]',
      }),
      getModel: async () => {
        throw new Error("stateless path should not be used");
      },
    } as never);

    await expect(
      gateway.complete("prompt", "system", {
        interaction: { input: "request" },
      }),
    ).resolves.toMatchObject({ text: '[{"title":"A"}]' });
  });

  it("routes generator interactions through the Luna conversation model", () => {
    expect(GENERATOR_INTERACTION_MODEL_KEY).toBe(INTERACTION_MODEL_KEY);
    expect(INTERACTION_MODEL_KEY).toBe("luna-fast");
  });

  it("uses the Interactions API when interaction options are provided", async () => {
    const client = {
      sendInteraction: async (params: unknown) => {
        expect(params).toEqual(
          expect.objectContaining({
            model: GENERATOR_INTERACTION_MODEL_KEY,
            input: "delta request",
            previousInteractionId: "interaction-1",
            storeConversation: true,
            generationConfig: expect.objectContaining({
              responseMimeType: "application/json",
              maxOutputTokens: 4096,
            }),
          }),
        );
        return {
          id: "interaction-2",
          text: 'Example: {"title":"Wrong"}\n```json\n{"title":"A"}\n```',
        };
      },
      getModel: async () => {
        throw new Error("stateless path should not be used");
      },
    };
    const gateway = new ProxyAIGeneratorGateway(client as never);

    await expect(
      gateway.complete("full prompt", "system", {
        interaction: {
          input: "delta request",
          previousInteractionId: "interaction-1",
          store: true,
          replayPrompt: "full replay",
        },
      }),
    ).resolves.toEqual({
      text: '{"title":"A"}',
      interactionId: "interaction-2",
      usedInteraction: true,
    });
  });

  it("replays the full prompt once when the interaction id expired", async () => {
    const calls: unknown[] = [];
    const client = {
      sendInteraction: async (params: unknown) => {
        calls.push(params);
        if (calls.length === 1) {
          throw new InteractionExpiredError("expired");
        }
        return { id: "fresh", text: '{"title":"Replay"}' };
      },
      getModel: async () => {
        throw new Error("stateless path should not be used");
      },
    };
    const gateway = new ProxyAIGeneratorGateway(client as never);

    const result = await gateway.complete("full prompt", "system", {
      interaction: {
        input: "delta request",
        previousInteractionId: "stale",
        replayPrompt: "full replay",
      },
    });

    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(
      expect.objectContaining({
        model: GENERATOR_INTERACTION_MODEL_KEY,
        input: "full replay",
        previousInteractionId: null,
        generationConfig: expect.objectContaining({
          responseMimeType: "application/json",
        }),
      }),
    );
    expect(result).toEqual({
      text: '{"title":"Replay"}',
      interactionId: "fresh",
      usedInteraction: true,
      replayed: true,
    });
  });

  it("applies per-request decoding overrides to stateless generation", async () => {
    const generateContent = async (request: unknown) => {
      expect(request).toEqual(
        expect.objectContaining({
          generationConfig: {
            temperature: 0.35,
            topP: 0.8,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
          },
        }),
      );
      return { response: { text: () => '{"title":"Stable"}' } };
    };
    const client = {
      getModel: async () => ({ generateContent }),
    };
    const gateway = new ProxyAIGeneratorGateway(client as never);

    await expect(
      gateway.complete("full prompt", "system", {
        generationConfig: {
          temperature: 0.35,
          topP: 0.8,
          maxOutputTokens: 8192,
        },
      }),
    ).resolves.toBe('{"title":"Stable"}');
  });

  it("forwards an abort signal to stateless generation", async () => {
    const controller = new AbortController();
    let requestSignal: AbortSignal | undefined;
    const client = {
      getModel: async () => ({
        generateContent: async (
          _request: unknown,
          options?: { signal?: AbortSignal },
        ) => {
          requestSignal = options?.signal;
          return { response: { text: () => '{"title":"Stable"}' } };
        },
      }),
    };
    const gateway = new ProxyAIGeneratorGateway(client as never);

    await gateway.complete("full prompt", "system", {
      signal: controller.signal,
    });

    expect(requestSignal).toBe(controller.signal);
  });

  describe("completeStream", () => {
    async function collect(
      gen: AsyncGenerator<import("generator-engine").GenerationEvent>,
    ) {
      const events: import("generator-engine").GenerationEvent[] = [];
      for await (const event of gen) events.push(event);
      return events;
    }

    it("re-emits delta events, interleaves field events as JSON completes, and parses the final buffer on complete", async () => {
      const chunks = [
        '{"name": "Ma',
        'w of the Uncounted", "summary": "A wagon-sized aberration"}',
      ];
      const generateContentStream = async function* () {
        for (const text of chunks) {
          yield { type: "delta", text };
        }
        yield { type: "complete", text: "" };
      };
      const client = {
        getModel: async () => ({ generateContentStream }),
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);

      const events = await collect(gateway.completeStream("prompt", "system"));

      expect(events).toEqual([
        { type: "delta", text: chunks[0] },
        {
          type: "field",
          key: "name",
          value: "Maw of the Uncounted",
        },
        {
          type: "field",
          key: "summary",
          value: "A wagon-sized aberration",
        },
        { type: "delta", text: chunks[1] },
        {
          type: "complete",
          text: chunks.join(""),
          usage: undefined,
        },
      ]);
    });

    it("degrades to a single started/complete pair for an interaction-backed request", async () => {
      const client = {
        sendInteraction: async () => ({
          id: "interaction-1",
          text: '{"title":"A"} trailing',
        }),
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);

      const events = await collect(
        gateway.completeStream("prompt", "system", {
          interaction: { input: "delta request" },
        }),
      );

      expect(events).toEqual([
        { type: "started" },
        {
          type: "complete",
          text: '{"title":"A"}',
          interactionId: "interaction-1",
        },
      ]);
    });

    it("forwards replayed:true when the interaction id had expired and was replayed (#2423)", async () => {
      const calls: unknown[] = [];
      const client = {
        sendInteraction: async (params: unknown) => {
          calls.push(params);
          if (calls.length === 1) throw new InteractionExpiredError("expired");
          return { id: "fresh", text: '{"title":"Replay"}' };
        },
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);

      const events = await collect(
        gateway.completeStream("prompt", "system", {
          interaction: {
            input: "delta request",
            previousInteractionId: "stale",
            replayPrompt: "full replay",
          },
        }),
      );

      expect(calls).toHaveLength(2);
      expect(events).toEqual([
        { type: "started" },
        {
          type: "complete",
          text: '{"title":"Replay"}',
          interactionId: "fresh",
          replayed: true,
        },
      ]);
    });

    it("forwards options.signal into the interaction-backed sendInteraction call (#2423 cancel support)", async () => {
      const calls: unknown[] = [];
      const client = {
        sendInteraction: async (params: unknown) => {
          calls.push(params);
          return { id: "interaction-1", text: "{}" };
        },
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);
      const controller = new AbortController();

      await collect(
        gateway.completeStream("prompt", "system", {
          interaction: { input: "delta request" },
          signal: controller.signal,
        }),
      );

      expect(calls).toEqual([
        expect.objectContaining({ signal: controller.signal }),
      ]);
    });

    it("yields an error event when the underlying stream call rejects", async () => {
      // eslint-disable-next-line require-yield
      const generateContentStream = async function* () {
        throw new Error("network down");
      };
      const client = {
        getModel: async () => ({ generateContentStream }),
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);

      await expect(
        collect(gateway.completeStream("prompt", "system")),
      ).rejects.toThrow("network down");
    });
  });

  describe("startChat", () => {
    it("prepares the proxy session before resolving the chat model", async () => {
      const calls: string[] = [];
      const client = {
        getModel: async () => {
          calls.push("model");
          return {
            startChat: () => ({
              sendMessageStream: async () => ({
                stream: (async function* () {})(),
              }),
            }),
          };
        },
      };
      const gateway = new ProxyAIGeneratorGateway(client as never, async () => {
        calls.push("session");
      });

      await gateway.startChat("system instruction");

      expect(calls).toEqual(["session", "model"]);
    });

    it("opens one session and lets multiple turns share it, extracting JSON from each reply", async () => {
      const responses = [
        '{"title":"Foundation"} trailing garbage',
        '{"possiblePaths":"paths"}',
      ];
      let call = 0;
      const sendMessageStream = async (message: string) => {
        expect(message).toBeTruthy();
        const text = responses[call++];
        return {
          stream: (async function* () {
            yield { text: () => text };
          })(),
        };
      };
      const chatSession = { sendMessageStream };
      const client = {
        getModel: async () => ({
          startChat: () => chatSession,
        }),
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);

      const chat = await gateway.startChat("system instruction");
      const first = await chat.send("foundation turn");
      const second = await chat.send("paths turn");

      expect(JSON.parse(first)).toEqual({ title: "Foundation" });
      expect(JSON.parse(second)).toEqual({ possiblePaths: "paths" });
    });

    describe("sendStream", () => {
      async function collect(
        gen: AsyncGenerator<import("generator-engine").GenerationEvent>,
      ) {
        const events: import("generator-engine").GenerationEvent[] = [];
        for await (const event of gen) events.push(event);
        return events;
      }

      it("re-emits delta events, interleaves field events, and yields one complete event per turn", async () => {
        const chunks = ['{"title": "Fo', 'undation"}'];
        const sendMessageStream = async () => ({
          stream: (async function* () {
            for (const text of chunks) yield { text: () => text };
          })(),
        });
        const client = {
          getModel: async () => ({ startChat: () => ({ sendMessageStream }) }),
        };
        const gateway = new ProxyAIGeneratorGateway(client as never);

        const chat = await gateway.startChat("system instruction");
        const events = await collect(chat.sendStream!("turn one"));

        expect(events).toEqual([
          { type: "started" },
          { type: "delta", text: chunks[0] },
          { type: "field", key: "title", value: "Foundation" },
          { type: "delta", text: chunks[1] },
          { type: "complete", text: chunks.join("") },
        ]);
      });

      it("scopes the field scanner to one turn — a second turn re-emits the same key", async () => {
        let call = 0;
        const replies = ['{"title": "A"}', '{"title": "B"}'];
        const sendMessageStream = async () => {
          const text = replies[call++];
          return {
            stream: (async function* () {
              yield { text: () => text };
            })(),
          };
        };
        const client = {
          getModel: async () => ({ startChat: () => ({ sendMessageStream }) }),
        };
        const gateway = new ProxyAIGeneratorGateway(client as never);

        const chat = await gateway.startChat("system instruction");
        const firstEvents = await collect(chat.sendStream!("turn one"));
        const secondEvents = await collect(chat.sendStream!("turn two"));

        expect(firstEvents).toContainEqual({
          type: "field",
          key: "title",
          value: "A",
        });
        expect(secondEvents).toContainEqual({
          type: "field",
          key: "title",
          value: "B",
        });
      });

      it("yields an error event without throwing when the underlying stream call rejects", async () => {
        const sendMessageStream = async () => {
          throw new Error("network down");
        };
        const client = {
          getModel: async () => ({ startChat: () => ({ sendMessageStream }) }),
        };
        const gateway = new ProxyAIGeneratorGateway(client as never);

        const chat = await gateway.startChat("system instruction");
        const events = await collect(chat.sendStream!("turn one"));

        expect(events).toEqual([
          { type: "started" },
          { type: "error", error: "network down" },
        ]);
      });

      it("forwards an AbortSignal into the underlying sendMessageStream call", async () => {
        const calls: unknown[] = [];
        const sendMessageStream = async (
          _query: string,
          options?: { signal?: AbortSignal },
        ) => {
          calls.push(options);
          return { stream: (async function* () {})() };
        };
        const client = {
          getModel: async () => ({ startChat: () => ({ sendMessageStream }) }),
        };
        const gateway = new ProxyAIGeneratorGateway(client as never);
        const controller = new AbortController();

        const chat = await gateway.startChat("system instruction");
        await collect(chat.sendStream!("turn one", controller.signal));

        expect(calls).toEqual([{ signal: controller.signal }]);
      });
    });

    it("forwards { signal } into sendMessageStream on chat.send", async () => {
      const calls: unknown[] = [];
      const sendMessageStream = async (
        _query: string,
        options?: { signal?: AbortSignal },
      ) => {
        calls.push(options);
        return {
          stream: (async function* () {
            yield { text: () => '{"title":"Foundation"}' };
          })(),
        };
      };
      const client = {
        getModel: async () => ({ startChat: () => ({ sendMessageStream }) }),
      };
      const gateway = new ProxyAIGeneratorGateway(client as never);
      const controller = new AbortController();

      const chat = await gateway.startChat("system instruction");
      await chat.send("turn one", controller.signal);

      expect(calls).toEqual([{ signal: controller.signal }]);
    });
  });

  describe("local vault tool calling (#5654)", () => {
    it("resolves vault tool calls during complete() when an active vault is provided", async () => {
      let turn = 0;
      const client = {
        getModel: async () => ({
          generateContent: async () => {
            turn += 1;
            if (turn === 1) {
              return {
                response: {
                  text: () => "",
                  candidates: [
                    {
                      content: {
                        parts: [
                          {
                            functionCall: {
                              name: "search_vault",
                              args: { query: "Cinder" },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              };
            }
            return {
              response: {
                text: () => '{"title":"Harbour Watch"}',
              },
            };
          },
        }),
      };

      const gateway = new ProxyAIGeneratorGateway(
        client as never,
        async () => {},
        () => ({
          vault: {
            activeVaultId: "vault-1",
            entities: {
              "loc-1": {
                id: "loc-1",
                title: "Port Cinder",
                type: "Location",
                content: "Fog-bound port",
              } as never,
            },
          },
        }),
      );

      const result = await gateway.complete("Generate a faction", "system");
      expect(result).toBe('{"title":"Harbour Watch"}');
      expect(turn).toBe(2);
    });

    it("omits tools on no-vault / public generator calls", async () => {
      const capturedRequests: unknown[] = [];
      const client = {
        getModel: async () => ({
          generateContent: async (req: unknown) => {
            capturedRequests.push(req);
            return {
              response: { text: () => '{"title":"Public NPC"}' },
            };
          },
        }),
      };

      const gateway = new ProxyAIGeneratorGateway(
        client as never,
        async () => {},
        () => null,
      );

      const result = await gateway.complete("Generate an NPC", "system");
      expect(result).toBe('{"title":"Public NPC"}');
      expect(
        (capturedRequests[0] as { tools?: unknown[] }).tools,
      ).toBeUndefined();
    });

    it("uses the bounded tool loop in completeStream() when a vault is active", async () => {
      let turn = 0;
      const client = {
        getModel: async () => ({
          generateContent: async () => {
            turn += 1;
            if (turn === 1) {
              return {
                response: {
                  text: () => "",
                  candidates: [
                    {
                      content: {
                        parts: [
                          {
                            functionCall: {
                              name: "get_entity",
                              args: { id: "loc-1" },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              };
            }
            return {
              response: { text: () => '{"title":"Streamed via Tools"}' },
            };
          },
        }),
      };

      const gateway = new ProxyAIGeneratorGateway(
        client as never,
        async () => {},
        () => ({
          vault: {
            activeVaultId: "vault-1",
            entities: {
              "loc-1": {
                id: "loc-1",
                title: "Port Cinder",
                type: "Location",
                content: "Fog-bound port",
              } as never,
            },
          },
        }),
      );

      const events = [];
      for await (const event of gateway.completeStream(
        "Generate an NPC",
        "system",
      )) {
        events.push(event);
      }

      expect(events).toEqual([
        { type: "started" },
        {
          type: "complete",
          text: '{"title":"Streamed via Tools"}',
          interactionId: undefined,
          replayed: undefined,
        },
      ]);
      expect(turn).toBe(2);
    });

    it("skips the vault tool loop when disableVaultTools is true even with live vault deps, while omitting it still runs the loop", async () => {
      const capturedRequests: Array<{ tools?: unknown[] }> = [];
      let turn = 0;
      const client = {
        getModel: async () => ({
          generateContent: async (req: { tools?: unknown[] }) => {
            capturedRequests.push(req);
            turn += 1;
            if (req.tools && turn === 1) {
              return {
                response: {
                  text: () => "",
                  candidates: [
                    {
                      content: {
                        parts: [
                          {
                            functionCall: {
                              name: "search_vault",
                              args: { query: "Cinder" },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              };
            }
            return {
              response: { text: () => '{"title":"No Tools Used"}' },
            };
          },
          generateContentStream: async function* () {
            yield { type: "delta", text: '{"title":"Streamed Direct"}' };
            yield { type: "complete", text: '{"title":"Streamed Direct"}' };
          },
        }),
      };

      const searchCalls: string[] = [];
      let vaultToolDepsReads = 0;
      const gateway = new ProxyAIGeneratorGateway(
        client as never,
        async () => {},
        () => {
          vaultToolDepsReads += 1;
          return {
            vault: {
              activeVaultId: "vault-1",
              entities: {
                "loc-1": {
                  id: "loc-1",
                  title: "Port Cinder",
                  type: "Location",
                  content: "Fog-bound port",
                  lore: "GM_SECRET_LORE",
                } as never,
              },
            },
            searchService: {
              search: async (query: string) => {
                searchCalls.push(query);
                return [{ id: "loc-1", score: 1 }];
              },
            } as never,
          };
        },
      );

      const disabledResult = await gateway.complete(
        "Generate a one-shot",
        "system",
        { disableVaultTools: true },
      );
      expect(disabledResult).toBe('{"title":"No Tools Used"}');
      expect(turn).toBe(1);
      expect(capturedRequests[0]?.tools).toBeUndefined();
      expect(searchCalls).toEqual([]);
      expect(vaultToolDepsReads).toBe(0);

      const streamEvents = [];
      for await (const event of gateway.completeStream(
        "Stream a one-shot",
        "system",
        { disableVaultTools: true },
      )) {
        streamEvents.push(event);
      }
      expect(streamEvents.at(-1)).toMatchObject({
        type: "complete",
        text: '{"title":"Streamed Direct"}',
      });
      expect(vaultToolDepsReads).toBe(0);

      turn = 0;
      const enabledResult = await gateway.complete(
        "Generate a faction",
        "system",
      );
      expect(enabledResult).toBe('{"title":"No Tools Used"}');
      expect(turn).toBe(2);
      expect(capturedRequests[1]?.tools).toBeDefined();
      expect(searchCalls).toEqual(["Cinder"]);
      expect(vaultToolDepsReads).toBe(1);
    });
  });
});

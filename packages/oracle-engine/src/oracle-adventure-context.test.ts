import { describe, expect, it, vi } from "vitest";
import { entityContentHash } from "./lore-delta";
import { resolveAdventurePlayContext } from "./oracle-adventure-context";
import type {
  AdventurePlayContextResult,
  OracleExecutionContext,
} from "./types";

function makeContext(
  overrides: Partial<OracleExecutionContext> = {},
): OracleExecutionContext {
  return {
    modelName: "model",
    vault: {},
    uiStore: {},
    chatHistory: {},
    ...overrides,
  };
}

describe("Oracle Adventure Play context", () => {
  it.each([
    [{ vault: { isGuest: true }, isDemoMode: true }, "guest-mode"],
    [{ isGuestMode: true }, "guest-mode"],
    [{ isDemoMode: true }, "demo-mode"],
  ] as const)(
    "blocks context for %j without calling its getter",
    async (overrides, blockedReason) => {
      const getter = vi.fn().mockResolvedValue("secret context");
      expect(
        await resolveAdventurePlayContext(
          makeContext({ ...overrides, getAdventurePlayContext: getter }),
        ),
      ).toEqual({
        diagnostic: {
          included: false,
          sessionIds: [],
          charCount: 0,
          blockedReason,
        },
      });
      expect(getter).not.toHaveBeenCalled();
    },
  );

  it("reports a missing getter as disabled", async () => {
    expect(
      (await resolveAdventurePlayContext(makeContext())).diagnostic
        .blockedReason,
    ).toBe("disabled");
  });

  it.each([undefined, "", "  \n  "])(
    "omits an empty projection %j",
    async (raw) => {
      expect(
        await resolveAdventurePlayContext(
          makeContext({ getAdventurePlayContext: async () => raw }),
        ),
      ).toEqual({
        diagnostic: {
          included: false,
          sessionIds: [],
          charCount: 0,
          blockedReason: "empty",
        },
      });
    },
  );

  it("trims string projections and hashes their exact model context", async () => {
    const result = await resolveAdventurePlayContext(
      makeContext({
        getAdventurePlayContext: async () => "  Scene: Dockyard\n ",
      }),
    );
    expect(result).toEqual({
      text: "Scene: Dockyard",
      contextKey: entityContentHash("Scene: Dockyard"),
      diagnostic: {
        included: true,
        sessionIds: [],
        charCount: "Scene: Dockyard".length,
      },
    });
  });

  it("retains selected session identity, mode and session ids", async () => {
    const raw: AdventurePlayContextResult = {
      text: " Scene ",
      contextKey: "selected-session",
      mode: "custom",
      sessionIds: ["session-1"],
    };
    const context = makeContext({ getAdventurePlayContext: async () => raw });
    expect(await resolveAdventurePlayContext(context)).toEqual({
      text: "Scene",
      contextKey: "selected-session",
      diagnostic: {
        included: true,
        mode: "custom",
        sessionIds: ["session-1"],
        charCount: 5,
      },
    });
    raw.contextKey = "";
    raw.sessionIds = undefined;
    expect(await resolveAdventurePlayContext(context)).toMatchObject({
      contextKey: entityContentHash("Scene"),
      diagnostic: { sessionIds: [] },
    });
  });

  it.each([
    [{ mode: "off" }, "disabled"],
    [{ mode: "auto", text: " " }, "empty"],
    [
      {
        mode: "custom",
        blockedReason: "missing-session",
        sessionIds: ["deleted"],
      },
      "missing-session",
    ],
  ] as const)(
    "preserves omission details for %j",
    async (raw, blockedReason) => {
      const context = makeContext({
        getAdventurePlayContext: async () => ({
          ...raw,
          sessionIds: "sessionIds" in raw ? [...raw.sessionIds] : undefined,
        }),
      });
      const result = await resolveAdventurePlayContext(context);
      expect(result.text).toBeUndefined();
      expect(result.contextKey).toBeUndefined();
      expect(result.diagnostic).toEqual({
        included: false,
        mode: raw.mode,
        sessionIds: "sessionIds" in raw ? [...raw.sessionIds] : [],
        charCount: 0,
        blockedReason,
      });
    },
  );

  it("propagates a getter failure", async () => {
    const failure = new Error("Cannot read adventure");
    await expect(
      resolveAdventurePlayContext(
        makeContext({
          getAdventurePlayContext: vi.fn().mockRejectedValue(failure),
        }),
      ),
    ).rejects.toBe(failure);
  });
});

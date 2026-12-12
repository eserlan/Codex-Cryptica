import { describe, expect, it, vi } from "vitest";
import type { Entity, StatSheetField } from "schema";
import { ESSER_CHARACTER_TEMPLATE_ID } from "@codex/stat-sheet-engine";
import { AdventureManager } from "../adventure-manager.svelte";
import {
  EsserCheckService,
  type EsserCheckRunResult,
} from "#lib/services/esser/esser-check-service.js";
import {
  createAdventureEsserPort,
  inactiveAdventureEsserPort,
  type AdventureEsserPortDependencies,
} from "#lib/services/adventure/adventure-esser-port.js";
import { completeProposal, dependencies } from "./adventure-fixtures";

const num = (id: string, value: number): StatSheetField => ({
  id,
  label: id,
  type: "number",
  value,
});

function sheet(strikes = 0): NonNullable<Entity["statSheet"]> {
  return {
    templateId: ESSER_CHARACTER_TEMPLATE_ID,
    fields: [
      num("might", 0),
      num("agility", 1),
      num("mind", 1),
      num("charm", 0),
      {
        id: "strikes",
        label: "Strikes",
        type: "counter",
        value: strikes,
        max: 3,
      } as StatSheetField,
    ],
  } as NonNullable<Entity["statSheet"]>;
}

/** A real EsserCheckService with the d20 fixed; nothing else is mocked. */
function checkService(d20: number) {
  return new EsserCheckService({
    rollD20: () =>
      ({
        total: d20,
        parts: [{ type: "dice", sides: 20, rolls: [d20], value: d20 }],
      }) as never,
    recordRoll: async () => {},
    vttEnabled: () => false,
    sendToVtt: () => {},
    notify: () => {},
  });
}

function harness(opts: { d20: number; active?: boolean; strikes?: number }) {
  const state = { failWrites: false, published: 0 };
  let current = sheet(opts.strikes ?? 0);
  const writes: NonNullable<Entity["statSheet"]>[] = [];
  const service = checkService(opts.d20);
  const portDeps: AdventureEsserPortDependencies = {
    isActive: () => opts.active ?? true,
    getPlayerEntity: () =>
      ({ id: "pc-1", statSheet: current }) as unknown as Entity,
    writeSheet: async (_id, next) => {
      if (state.failWrites) throw new Error("write failed");
      current = next;
      writes.push(next);
    },
    runCheck: async (request, options): Promise<EsserCheckRunResult> => {
      const run = await service.run(request, options);
      if (!run.ok || !run.publish) return run;
      const publish = run.publish;
      return {
        ...run,
        publish: async () => {
          state.published += 1;
          return publish();
        },
      };
    },
  };
  return {
    state,
    port: createAdventureEsserPort(portDeps),
    writes,
    strikes: () =>
      current.fields.find((f) => f.id === "strikes")?.value as number,
  };
}

const esserRoll = {
  kind: "roll-required" as const,
  setupNarration: "The guard turns.",
  uncertainty: "Will Mara slip past?",
  stakes: "Being caught",
  // A model that adds dice anyway is ignored for an ESSER check.
  dice: { expression: "1d20+99", outcomeBands: [{ id: "r", label: "Result" }] },
  esserCheck: {
    mode: "opposed" as const,
    attribute: "Agility",
    label: "Slip past the guard",
    opponent: { name: "Guard", bonus: 3 },
  },
  sourceRecordIds: [],
};

const startInput = {
  vaultId: "vault-1",
  title: "Road",
  premise: "Find the road",
  playerCharacter: {
    kind: "canonical" as const,
    recordId: "pc-1",
    name: "Mara",
  },
};

function managerFor(
  port: ReturnType<typeof harness>["port"] | typeof inactiveAdventureEsserPort,
  resolution: unknown,
) {
  const requests: any[] = [];
  const deps: any = dependencies();
  deps.esser = port;
  deps.generation = {
    async generate(request: any) {
      requests.push(request);
      if (request.phase === "opening") return completeProposal;
      if (request.phase === "action") return esserRoll;
      return resolution;
    },
  };
  return { manager: new AdventureManager(deps), requests };
}

const strikeOnPlayer = {
  ...completeProposal,
  narration: "The guard's counter lands.",
  esserStrikes: [
    {
      target: "player" as const,
      action: "strike" as const,
      reason: "Caught mid-step.",
    },
  ],
};

describe("native ESSER adjudication (cross-layer)", () => {
  it("rolls in the app, resolves with the kernel, and applies a Strike once", async () => {
    const h = harness({ d20: 4 });
    const { manager, requests } = managerFor(h.port, strikeOnPlayer);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");

    // The pending roll is an ESSER check with no dice from the model.
    expect(manager.session?.pendingRoll?.esserCheck?.mode).toBe("opposed");
    expect(manager.session?.pendingRoll?.dice).toBeUndefined();

    await manager.rollEsserCheck();

    // 4 + Agility 1 = 5 against 4 + 3 = 7: Turned, a risk of a Strike.
    const resolution = requests.at(-1);
    expect(resolution.phase).toBe("roll-resolution");
    expect(resolution.rollResolution.esser).toMatchObject({
      outcome: "turned",
      total: 5,
      opponentTotal: 7,
      margin: -2,
      strikeRisk: true,
      mayInflictStrike: false,
    });
    // The model saw the rules and sheet, never a bonus to trust.
    expect(resolution.esserContext).toContain("Agility +1");
    expect(manager.session?.pendingRoll).toBeNull();

    // The declared Strike went onto the sheet exactly once.
    expect(h.strikes()).toBe(1);
    expect(h.writes).toHaveLength(1);
    expect(manager.session?.esserLedger).toMatchObject([
      { action: "strike", status: "applied", note: "Strikes now 1." },
    ]);

    // Resuming the saved session, or settling again, never double-applies.
    await manager.open("vault-1", manager.session!.id);
    await manager.open("vault-1", manager.session!.id);
    expect(h.strikes()).toBe(1);
    expect(h.writes).toHaveLength(1);
  });

  it("announces the roll only after the result is saved", async () => {
    const h = harness({ d20: 4 });
    const { manager } = managerFor(h.port, strikeOnPlayer);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    expect(h.state.published).toBe(0);
    await manager.rollEsserCheck();
    expect(h.state.published).toBe(1);
  });

  it("keeps a Strike pending when the sheet write fails, then applies it once on retry", async () => {
    const h = harness({ d20: 4 });
    h.state.failWrites = true;
    const { manager } = managerFor(h.port, strikeOnPlayer);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    await manager.rollEsserCheck();

    expect(h.strikes()).toBe(0);
    expect(manager.session?.esserLedger?.[0]?.status).toBe("pending");
    expect(manager.errorMessage).toBeTruthy();

    h.state.failWrites = false;
    await manager.open("vault-1", manager.session!.id);
    expect(h.strikes()).toBe(1);
    expect(manager.session?.esserLedger?.[0]?.status).toBe("applied");
  });

  it("does not apply a Strike after a win without confirmation", async () => {
    // 20 + 1 = 21 against a +0 opponent's 20 is a narrow win: no Strike risk.
    const h = harness({ d20: 20 });
    const weak = {
      ...esserRoll,
      esserCheck: {
        ...esserRoll.esserCheck,
        opponent: { name: "Guard", bonus: 0 },
      },
    };
    const requests: any[] = [];
    const deps: any = dependencies();
    deps.esser = h.port;
    deps.generation = {
      async generate(request: any) {
        requests.push(request);
        if (request.phase === "opening") return completeProposal;
        if (request.phase === "action") return weak;
        return strikeOnPlayer;
      },
    };
    const manager = new AdventureManager(deps);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    await manager.rollEsserCheck();

    expect(requests.at(-1).rollResolution.esser.strikeRisk).toBe(false);
    expect(h.strikes()).toBe(0);
    expect(manager.session?.esserLedger?.[0]?.status).toBe(
      "needs-confirmation",
    );

    const id = manager.session!.esserLedger![0]!.id;
    await manager.confirmEsserStrike(id);
    expect(h.strikes()).toBe(1);
    expect(manager.session?.esserLedger?.[0]?.status).toBe("applied");
    // Dismissing or confirming it again changes nothing.
    await manager.confirmEsserStrike(id);
    await manager.dismissEsserStrike(id);
    expect(h.strikes()).toBe(1);
  });

  it("records a rest once and clamps at no Strikes", async () => {
    const h = harness({ d20: 10, strikes: 1 });
    const { manager } = managerFor(h.port, completeProposal);
    await manager.start(startInput);
    await manager.takeEsserRest();
    expect(h.strikes()).toBe(0);
    await manager.takeEsserRest();
    expect(h.strikes()).toBe(0);
    expect(manager.session?.esserLedger?.map((e) => e.status)).toEqual([
      "applied",
      "applied",
    ]);
    expect(manager.session?.esserLedger?.[1]?.note).toMatch(/No Strikes/);
  });

  it("leaves neutral vaults untouched: dice stay, no rules, no ledger", async () => {
    const { manager, requests } = managerFor(
      inactiveAdventureEsserPort,
      strikeOnPlayer,
    );
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    expect(manager.session?.pendingRoll?.esserCheck).toBeUndefined();
    expect(manager.session?.pendingRoll?.dice?.expression).toBe("1d20+99");
    expect(requests.every((r) => r.esserContext === undefined)).toBe(true);
    await manager.recordRollOutcome({ kind: "numeric", value: 12 });
    expect(manager.session?.esserLedger).toBeUndefined();
  });

  it("reports an unusable check instead of inventing a result", async () => {
    const h = harness({ d20: 10 });
    const bad = {
      ...esserRoll,
      esserCheck: { ...esserRoll.esserCheck, attribute: "Strength" },
    };
    const deps: any = dependencies();
    deps.esser = h.port;
    deps.generation = {
      async generate(request: any) {
        return request.phase === "opening" ? completeProposal : bad;
      },
    };
    const manager = new AdventureManager(deps);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    await manager.rollEsserCheck();
    expect(manager.errorMessage).toMatch(/not an ESSER attribute/);
    expect(manager.session?.pendingRoll?.suppliedOutcome).toBeUndefined();
  });

  it("ignores a repeat press and a result for a roll that was dismissed", async () => {
    const h = harness({ d20: 10 });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = {
      ...h.port,
      runCheck: async (...args: Parameters<typeof h.port.runCheck>) => {
        await gate;
        return h.port.runCheck(...args);
      },
    };
    const { manager } = managerFor(slow, completeProposal);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    const first = manager.rollEsserCheck();
    const second = manager.rollEsserCheck();
    await manager.dismissRoll();
    release();
    await Promise.all([first, second]);
    expect(manager.session?.pendingRoll).toBeNull();
    expect(manager.session?.turns).toHaveLength(1);
  });
  it("runs no check in a read-only session, so no roll is lost", async () => {
    const run = vi.fn();
    const h = harness({ d20: 4 });
    const port = { ...h.port, runCheck: run };
    const { manager } = managerFor(port, strikeOnPlayer);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    manager.readOnly = true;
    await manager.rollEsserCheck();
    expect(run).not.toHaveBeenCalled();
    expect(manager.session?.pendingRoll?.suppliedOutcome).toBeUndefined();
  });

  it("settles waiting Strikes once a read-only session takes control", async () => {
    const h = harness({ d20: 4 });
    const { manager } = managerFor(h.port, strikeOnPlayer);
    await manager.start(startInput);
    await manager.submitAction("Slip past the guard");
    h.state.failWrites = true;
    await manager.rollEsserCheck();
    expect(manager.session?.esserLedger?.[0]?.status).toBe("pending");

    // Reopened read-only elsewhere, then control is taken: the Strike lands.
    h.state.failWrites = false;
    manager.readOnly = true;
    expect(await manager.tryTakeControl()).toBe(true);
    expect(h.strikes()).toBe(1);
    expect(manager.session?.esserLedger?.[0]?.status).toBe("applied");
  });
});

vi.setConfig({ testTimeout: 15_000 });

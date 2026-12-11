/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StatSheetField } from "schema";
import type { RollResult } from "dice-engine";

vi.mock("#lib/services/esser/esser-check-service.default.js", () => ({
  esserCheckService: { run: vi.fn() },
}));

import EsserCheckPanel from "./EsserCheckPanel.svelte";
import {
  EsserCheckService,
  type EsserCheckDependencies,
} from "#lib/services/esser/esser-check-service.js";

const CHARACTER = "builtin-esser-character";
const NPC = "builtin-esser-npc";

const characterFields = (): StatSheetField[] => [
  { id: "might", label: "Might", type: "number", value: 0 },
  { id: "agility", label: "Agility", type: "number", value: 2 },
  { id: "mind", label: "Mind", type: "number", value: 1 },
  { id: "charm", label: "Charm", type: "number", value: 0 },
  {
    id: "skills",
    label: "Skills",
    type: "item-table",
    rows: [
      { skill: "Stealth", tier: 3, attribute: "Agility" },
      { skill: "Interface", alias: "Hacking", tier: 2, attribute: "Charm" },
    ],
  },
  { id: "strikes", label: "Strikes taken", type: "counter", value: 0, max: 3 },
];

const npcFields = (): StatSheetField[] => [
  { id: "tier", label: "Tier", type: "text", value: "Elite" },
  { id: "bonus", label: "Bonus", type: "number", value: 5 },
  {
    id: "trait",
    label: "Trait",
    type: "longtext",
    value: "Ties count as wins when defending.",
  },
];

let rolls: number[];
let deps: EsserCheckDependencies;
let service: EsserCheckService;

function d20(value: number): RollResult {
  return {
    total: value,
    formula: "1d20",
    timestamp: 0,
    parts: [{ type: "dice", sides: 20, rolls: [value], value }],
  };
}

const T = "esser-check";
const byId = (suffix: string) => screen.getByTestId(`${T}-${suffix}`);

async function roll() {
  await fireEvent.click(byId("roll"));
  await vi.waitFor(() =>
    expect(
      screen.queryByTestId(`${T}-result`) ?? screen.queryByTestId(`${T}-error`),
    ).toBeTruthy(),
  );
}

describe("EsserCheckPanel (#5839)", () => {
  beforeEach(() => {
    rolls = [];
    deps = {
      rollD20: vi.fn(() => d20(rolls.shift() ?? 10)),
      recordRoll: vi.fn(async () => {}),
      vttEnabled: () => false,
      sendToVtt: vi.fn(),
      notify: vi.fn(),
    };
    service = new EsserCheckService(deps);
  });

  it("rolls skill + the skill's usual attribute and shows the band", async () => {
    rolls = [9];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.change(byId("skill"), { target: { value: "0" } });
    expect((byId("attribute") as HTMLSelectElement).value).toBe("agility");
    expect(byId("roll").textContent).toContain("Stealth + Agility (+5)");
    await roll();
    expect(byId("outcome").textContent).toBe("Success with Cost");
    expect(byId("totals").textContent).toMatch(/9\s*\+5 = 14/);
  });

  it("rolls untrained as attribute + 0", async () => {
    rolls = [12];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.change(byId("attribute"), { target: { value: "mind" } });
    expect(byId("roll").textContent).toContain("Untrained + Mind (+1)");
    await roll();
    expect(byId("totals").textContent).toMatch(/= 13/);
  });

  it("pairs Interface with Mind and notes it if changed", async () => {
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.change(byId("skill"), { target: { value: "1" } });
    expect((byId("attribute") as HTMLSelectElement).value).toBe("mind");
    expect(screen.queryByTestId(`${T}-interface-note`)).toBeNull();
    await fireEvent.change(byId("attribute"), { target: { value: "charm" } });
    expect(byId("interface-note").textContent).toContain("Mind");
  });

  it("clears an earlier result when the next entry is rejected", async () => {
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.input(byId("typed"), { target: { value: "20" } });
    await fireEvent.click(byId("roll"));
    await vi.waitFor(() =>
      expect(screen.queryByTestId(`${T}-result`)).toBeTruthy(),
    );
    await fireEvent.input(byId("typed"), { target: { value: "0" } });
    await fireEvent.click(byId("roll"));
    await vi.waitFor(() =>
      expect(byId("error").textContent).toMatch(/1 to 20/),
    );
    expect(screen.queryByTestId(`${T}-result`)).toBeNull();
    expect(deps.rollD20).not.toHaveBeenCalled();
  });

  it("uses a typed d20 and rejects one outside 1-20 without rolling", async () => {
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.input(byId("typed"), { target: { value: "21" } });
    await roll();
    expect(byId("error").textContent).toMatch(/1 to 20/);
    expect(deps.rollD20).not.toHaveBeenCalled();
    expect(screen.queryByTestId(`${T}-result`)).toBeNull();

    await fireEvent.input(byId("typed"), { target: { value: "20" } });
    await fireEvent.click(byId("roll"));
    await vi.waitFor(() =>
      expect(screen.queryByTestId(`${T}-result`)).toBeTruthy(),
    );
    expect(byId("outcome").textContent).toBe("Epic Success");
    expect(deps.rollD20).not.toHaveBeenCalled();
  });

  it("a tie is a stalemate with no Apply button", async () => {
    rolls = [10, 12];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
      onApplyStrike: vi.fn(),
    });
    await fireEvent.click(byId("mode-opposed"));
    await fireEvent.input(byId("opponent-bonus"), { target: { value: "0" } });
    await fireEvent.change(byId("attribute"), { target: { value: "agility" } });
    await roll();
    expect(byId("outcome").textContent).toBe("Stalemate");
    expect(screen.queryByTestId(`${T}-apply-strike`)).toBeNull();
  });

  it("a loss offers Apply 1 Strike, which works once", async () => {
    rolls = [3];
    const onApplyStrike = vi.fn(() => ({
      value: 1,
      out: false,
      clamped: false,
    }));
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
      onApplyStrike,
    });
    await fireEvent.click(byId("mode-opposed"));
    await fireEvent.click(byId("opponent-total-mode"));
    await fireEvent.input(byId("opponent-total"), { target: { value: "15" } });
    await roll();
    expect(byId("outcome").textContent).toBe("Turned");
    expect(byId("totals").textContent).toMatch(/3 vs 15, margin -12/);
    const apply = byId("apply-strike") as HTMLButtonElement;
    await fireEvent.click(apply);
    await fireEvent.click(apply);
    expect(onApplyStrike).toHaveBeenCalledOnce();
    expect(apply.disabled).toBe(true);
    expect(byId("applied").textContent).toContain("1 Strike taken.");
  });

  it("keeps Apply live and says why when the sheet has no Strikes counter", async () => {
    rolls = [3];
    const onApplyStrike = vi.fn(() => null);
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
      onApplyStrike,
    });
    await fireEvent.click(byId("mode-opposed"));
    await fireEvent.click(byId("opponent-total-mode"));
    await fireEvent.input(byId("opponent-total"), { target: { value: "15" } });
    await roll();
    const apply = byId("apply-strike") as HTMLButtonElement;
    await fireEvent.click(apply);
    expect(apply.disabled).toBe(false);
    expect(apply.textContent).toContain("Apply 1 Strike");
    expect(byId("applied").textContent).toContain("no Strikes counter");
    await fireEvent.click(apply);
    expect(onApplyStrike).toHaveBeenCalledTimes(2);
  });

  it("shows the result with a warning when saving the roll fails", async () => {
    rolls = [9];
    deps.recordRoll = vi.fn(async () => {
      throw new Error("IndexedDB closed");
    });
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await roll();
    expect(byId("outcome").textContent).toBeTruthy();
    expect(byId("warning").textContent).toMatch(/couldn't be saved/);
  });

  it("shows an inline error if the check service throws", async () => {
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service: { run: vi.fn(async () => Promise.reject(new Error("boom"))) },
    });
    await fireEvent.click(byId("roll"));
    await vi.waitFor(() =>
      expect(byId("error").textContent).toMatch(/couldn't be rolled/),
    );
    expect((byId("roll") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByTestId(`${T}-result`)).toBeNull();
  });

  it("reports the clamp when the strike can't be applied", async () => {
    rolls = [1];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
      onApplyStrike: () => ({
        value: 3,
        out: true,
        clamped: true,
        reason: "Already out: 3 of 3 Strikes taken.",
      }),
    });
    await fireEvent.click(byId("mode-opposed"));
    await fireEvent.input(byId("opponent-bonus"), { target: { value: "4" } });
    await roll();
    await fireEvent.click(byId("apply-strike"));
    expect(byId("applied").textContent).toContain("Already out");
  });

  it("shows no Apply button for read-only viewers", async () => {
    rolls = [2, 18];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.click(byId("mode-opposed"));
    await roll();
    expect(byId("outcome").textContent).toBe("Turned");
    expect(screen.queryByTestId(`${T}-apply-strike`)).toBeNull();
  });

  it("a decisive win says it may inflict a strike", async () => {
    rolls = [18, 2];
    render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await fireEvent.click(byId("mode-opposed"));
    await roll();
    expect(byId("outcome").textContent).toBe("Decisive");
    expect(byId("may-inflict")).toBeTruthy();
  });

  it("an NPC uses its single bonus and shows its trait", async () => {
    rolls = [10];
    render(EsserCheckPanel, {
      fields: npcFields(),
      templateId: NPC,
      title: "Starfighter Ace",
      service,
    });
    expect(screen.queryByTestId(`${T}-skill`)).toBeNull();
    expect(byId("npc-bonus").textContent).toContain("+5");
    await roll();
    expect(byId("totals").textContent).toMatch(/10\s*\+5 = 15/);
    expect(byId("trait").textContent).toContain("Ties count as wins");
    expect(deps.notify).toHaveBeenCalledWith(
      "Starfighter Ace (+5): 10 +5 = 15, Full Success",
    );
  });

  it("keeps a chosen attribute when the sheet saves after a prefill", async () => {
    const { rerender } = render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
      prefill: { skillKey: "0", nonce: 1 },
    });
    await fireEvent.change(byId("attribute"), { target: { value: "charm" } });
    const saved = characterFields();
    saved[5] = { ...saved[5], value: 1 };
    await rerender({ fields: saved });
    expect((byId("attribute") as HTMLSelectElement).value).toBe("charm");
    expect((byId("skill") as HTMLSelectElement).value).toBe("0");
  });

  it("applies a row shortcut's prefill", async () => {
    const { rerender } = render(EsserCheckPanel, {
      fields: characterFields(),
      templateId: CHARACTER,
      service,
    });
    await rerender({ prefill: { skillKey: "0", nonce: 1 } });
    expect((byId("skill") as HTMLSelectElement).value).toBe("0");
    expect((byId("attribute") as HTMLSelectElement).value).toBe("agility");
  });
});

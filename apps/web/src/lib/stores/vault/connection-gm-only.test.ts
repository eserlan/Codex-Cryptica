import { describe, expect, it, vi } from "vitest";
import { isPrivateConnection, type Connection } from "schema";
import { setConnectionGmOnly } from "./connection-gm-only";

const link = (extra: Partial<Connection> = {}): Connection => ({
  target: "b",
  type: "related_to",
  label: "leads to",
  strength: 1,
  ...extra,
});

function setup(connections: Connection[], saves = true) {
  const entities: Record<string, { connections: Connection[] }> = {
    a: { connections },
  };
  const updateEntity = vi.fn(
    async (id: string, updates: { connections?: Connection[] }) => {
      if (saves) entities[id] = { connections: updates.connections ?? [] };
      return saves;
    },
  );
  const privacy = () => entities.a!.connections.map(isPrivateConnection);
  return { vault: { entities, updateEntity }, updateEntity, privacy };
}

describe("setConnectionGmOnly", () => {
  it("leaves every link that differs in target, type or label private", async () => {
    const { vault, privacy } = setup([
      link({ gmOnly: true }),
      link({ gmOnly: true, label: "requires: the seal" }),
      link({ gmOnly: true, label: undefined }),
      link({ gmOnly: true, type: "enemy" }),
      link({ gmOnly: true, target: "c" }),
    ]);
    expect(await setConnectionGmOnly(vault, "a", link(), false)).toBe(true);
    expect(privacy()).toEqual([false, true, true, true, true]);
  });

  it("marks every copy of the same link, so none stays public", async () => {
    const { vault, privacy } = setup([link(), link({ strength: 2 })]);
    expect(await setConnectionGmOnly(vault, "a", link(), true)).toBe(true);
    expect(privacy()).toEqual([true, true]);
  });

  it("keeps a link private when it is also hidden", async () => {
    const { vault, privacy } = setup([link({ gmOnly: true, hidden: true })]);
    await setConnectionGmOnly(vault, "a", link(), false);
    expect(privacy()).toEqual([true]);
  });

  it("reports a missing link or a failed save", async () => {
    const missing = setup([link({ label: "other" })]);
    expect(await setConnectionGmOnly(missing.vault, "a", link(), true)).toBe(
      false,
    );
    expect(missing.updateEntity).not.toHaveBeenCalled();
    const failed = setup([link()], false);
    expect(await setConnectionGmOnly(failed.vault, "a", link(), true)).toBe(
      false,
    );
  });
});

import { describe, expect, it } from "vitest";
import {
  findEntityById,
  getAllEntities,
  hasAnyKey,
  resolveLiveEntity,
} from "./vault-tool-entities";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault tool entity lookup", () => {
  it("prefers the existing snapshot array and falls back to the map when it is empty", () => {
    const entity = makeEntity({});
    const vault = makeVault([entity]);
    expect(getAllEntities(vault)).toBe(vault.allEntities);
    vault.allEntities = [];
    expect(getAllEntities(vault)).toEqual([entity]);
    vault.entities = {};
    expect(getAllEntities(vault)).toBe(vault.allEntities);
    Reflect.deleteProperty(vault, "entities");
    Reflect.deleteProperty(vault, "allEntities");
    expect(getAllEntities(vault)).toEqual([]);
  });

  it("does not resurrect host records missing from the authoritative map, but supports guest snapshots", () => {
    const removed = makeEntity({ id: "removed" });
    const live = makeEntity({ id: "live" });
    const vault = makeVault([removed, live]);
    delete vault.entities.removed;
    expect(findEntityById(vault, "removed")).toBeUndefined();
    expect(findEntityById({ ...vault, isGuest: true }, "removed")).toBe(
      removed,
    );
    expect(findEntityById(vault, "live")).toBe(live);
    expect(findEntityById(vault, "toString")).toBeUndefined();
    expect(findEntityById(makeVault([]), "missing")).toBeUndefined();
  });

  it("refreshes the guest ID map when its snapshot array grows and resolves current map records", () => {
    const first = makeEntity({ id: "first" });
    const vault = makeVault([first], { isGuest: true });
    vault.entities = {};
    expect(findEntityById(vault, "first")).toBe(first);
    const second = makeEntity({ id: "second" });
    vault.allEntities!.push(second);
    expect(findEntityById(vault, "second")).toBe(second);
    expect(resolveLiveEntity(first, vault)).toBe(first);
    const updated = { ...first, title: "Changed" };
    vault.entities.first = updated;
    expect(resolveLiveEntity(first, vault)).toBe(updated);
  });

  it("only counts own keys", () => {
    expect(hasAnyKey(undefined)).toBe(false);
    expect(hasAnyKey(Object.create({ inherited: true }))).toBe(false);
    expect(hasAnyKey({ own: undefined })).toBe(true);
  });
});

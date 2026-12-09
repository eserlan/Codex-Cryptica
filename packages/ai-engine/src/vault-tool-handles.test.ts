import { describe, expect, it } from "vitest";
import {
  createVaultToolHandleRegistry,
  resolveToolId,
  toToolId,
} from "./vault-tool-handles";
import { makeVault } from "./vault-tools.test-fixtures";

describe("vault tool handles", () => {
  it("passes through bounded IDs and resolves distinct long IDs losslessly", () => {
    const registry = createVaultToolHandleRegistry();
    const first = "a".repeat(257);
    const second = `${first}b`;
    expect(registry.toHandle("a".repeat(256))).toBe("a".repeat(256));
    expect(registry.toHandle(first)).toMatch(/^vt-ref-1-[a-f0-9]{8}$/);
    expect(registry.toHandle(first)).not.toBe(registry.toHandle(second));
    expect(registry.resolveId(registry.toHandle(first))).toBe(first);
    expect(registry.resolveId("unknown")).toBe("unknown");
  });

  it("evicts the least recently used mapping from both directions", () => {
    const registry = createVaultToolHandleRegistry(2);
    const first = "a".repeat(300);
    const second = "b".repeat(300);
    const firstHandle = registry.toHandle(first);
    const secondHandle = registry.toHandle(second);
    expect(registry.toHandle(first)).toBe(firstHandle);
    registry.toHandle("c".repeat(300));
    expect(registry.resolveId(firstHandle)).toBe(first);
    expect(registry.resolveId(secondHandle)).toBe(secondHandle);
    expect(registry.toHandle(second)).not.toBe(secondHandle);
  });

  it("shares fallback handles across calls for a vault and honours an injected registry", () => {
    const vault = makeVault([]);
    const id = "long".repeat(100);
    const handle = toToolId(id, { vault });
    expect(resolveToolId(handle, { vault })).toBe(id);
    expect(resolveToolId(handle, { vault: makeVault([]) })).toBe(handle);
    const idHandles = createVaultToolHandleRegistry();
    const explicitHandle = toToolId(id, { vault, idHandles });
    expect(resolveToolId(explicitHandle, { vault, idHandles })).toBe(id);
  });
});

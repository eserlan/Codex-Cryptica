import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  cloudBackupShardOf,
  hashCloudBackupEntity,
} from "./cloud-backup-content";

describe("cloud backup content identity", () => {
  it("sorts nested object keys without sorting arrays or retaining undefined properties", () => {
    expect(
      canonicalJson({
        z: null,
        b: [3, { z: false, a: 0 }, undefined],
        a: undefined,
      }),
    ).toBe('{"b":[3,{"a":0,"z":false},null],"z":null}');
    expect(canonicalJson({ toJSON: () => ({ z: 1, a: 2 }) })).toBe(
      '{"a":2,"z":1}',
    );
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it("retains JSON serialization failures", async () => {
    const cycle: { self?: unknown } = {};
    cycle.self = cycle;
    expect(() => canonicalJson(cycle)).toThrow();
    await expect(hashCloudBackupEntity(1n)).rejects.toThrow(TypeError);
  });

  it("preserves shard assignments and custom shard padding", () => {
    expect(cloudBackupShardOf("")).toBe("05");
    expect(cloudBackupShardOf("a")).toBe("44");
    expect(cloudBackupShardOf("a", 128)).toBe("044");
    expect(cloudBackupShardOf("anything", 1)).toBe("0");
  });

  it("keeps the canonical SHA-256 content identity", async () => {
    expect(await hashCloudBackupEntity({})).toBe(
      "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
    );
    expect(await hashCloudBackupEntity({ b: 2, a: 1 })).toBe(
      await hashCloudBackupEntity({ a: 1, b: 2 }),
    );
    expect(await hashCloudBackupEntity({ a: 2 })).not.toBe(
      await hashCloudBackupEntity({ a: 1 }),
    );
  });
});

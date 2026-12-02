import { describe, expect, it, vi } from "vitest";
import { AdventureControlCoordinator } from "./adventure-control-coordinator";
import type {
  AdventureControlAuthority,
  AdventureControlLease,
} from "./adventure-control-lease";

const lease: AdventureControlLease = {
  vaultId: "vault-1",
  sessionId: "session-1",
  ownerId: "owner-1",
  fencingToken: 1,
  expiresAt: Date.now() + 10_000,
};

function makeCoordinator(release: AdventureControlAuthority["release"]) {
  const authority = {
    release,
    renew: vi.fn(),
  } as unknown as AdventureControlAuthority;
  return new AdventureControlCoordinator(authority, () => null);
}

describe("AdventureControlCoordinator.stop", () => {
  it("clears the in-memory lease when release fails, so a retry does not repeat it", async () => {
    const release = vi
      .fn()
      .mockRejectedValueOnce(new Error("release transaction failed"));
    const coordinator = makeCoordinator(release);
    coordinator.start(lease);

    await expect(coordinator.stop()).rejects.toThrow(
      "release transaction failed",
    );
    await expect(coordinator.stop()).resolves.toBeUndefined();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the lease once on success", async () => {
    const release = vi.fn(async () => {});
    const coordinator = makeCoordinator(release);
    coordinator.start(lease);

    await expect(coordinator.stop()).resolves.toBeUndefined();
    await expect(coordinator.stop()).resolves.toBeUndefined();
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(lease);
  });
});

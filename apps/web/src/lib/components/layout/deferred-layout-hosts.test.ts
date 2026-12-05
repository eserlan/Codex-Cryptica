import { describe, expect, it } from "vitest";
import { loadGuestSessionBootstrapOrdered } from "./deferred-layout-hosts";

describe("loadGuestSessionBootstrapOrdered", () => {
  it("loads guest bootstrap before evaluating GuestSessionBootstrap component", async () => {
    const order: string[] = [];
    const FakeComponent = { name: "GuestSessionBootstrap" };

    const result = await loadGuestSessionBootstrapOrdered(
      async () => {
        order.push("guest-bootstrap:start");
        await Promise.resolve();
        order.push("guest-bootstrap:done");
      },
      async () => {
        order.push("guest-component:start");
        return { default: FakeComponent };
      },
    );

    expect(result).toBe(FakeComponent);
    expect(order).toEqual([
      "guest-bootstrap:start",
      "guest-bootstrap:done",
      "guest-component:start",
    ]);
  });

  it("does not load GuestSessionBootstrap component if guest bootstrap fails", async () => {
    const order: string[] = [];

    await expect(
      loadGuestSessionBootstrapOrdered(
        async () => {
          order.push("guest-bootstrap:fail");
          throw new Error("bootstrap failed");
        },
        async () => {
          order.push("guest-component:start");
          return { default: {} };
        },
      ),
    ).rejects.toThrow("bootstrap failed");

    expect(order).toEqual(["guest-bootstrap:fail"]);
  });
});

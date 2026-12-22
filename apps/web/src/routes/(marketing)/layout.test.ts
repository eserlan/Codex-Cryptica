import { render, screen } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import Layout from "./+layout.svelte";

// jsdom has no Web Animations API, which the toast's fade needs.
vi.mock("svelte/transition", () => ({ fade: () => ({ duration: 0 }) }));

describe("public page layout", () => {
  afterEach(() => notificationStore.clearNotification());

  it("shows error messages, so a failed share isn't silent", async () => {
    render(Layout, {
      props: {
        children: createRawSnippet(() => ({ render: () => "<p>Page</p>" })),
      } as never,
    });
    expect(screen.queryByRole("alert")).toBeNull();

    notificationStore.notify("Could not create a share link.", "error");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not create a share link.",
    );
  });
});

/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, expect, it, vi } from "vitest";
import ShareButton from "./ShareButton.svelte";

// Stub Element.prototype.animate for JSDOM / Svelte 5 transitions compatibility.
if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () => {
    const anim = {
      cancel: () => {},
      finish: () => {
        anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent);
      },
      pause: () => {},
      play: () => {},
      reverse: () => {},
      onfinish: null as ((ev: AnimationPlaybackEvent) => void) | null,
      finished: Promise.resolve(),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    queueMicrotask(() =>
      anim.onfinish?.(new Event("finish") as AnimationPlaybackEvent),
    );
    return anim as any;
  };
}

const props = {
  url: "https://codexcryptica.com/answers/how-do-you-track-faction-turns-between-rpg-sessions",
  title: "How do you track faction turns between RPG sessions?",
  text: "A five-step framework for resolving off-screen faction activity.",
};

describe("ShareButton", () => {
  it("uses navigator.share with the canonical url and title when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const onShareClicked = vi.fn();
    const onShareCompleted = vi.fn();
    const onLinkCopied = vi.fn();

    render(ShareButton, {
      props: {
        ...props,
        nav: { share },
        onShareClicked,
        onShareCompleted,
        onLinkCopied,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Share this article" }),
    );

    expect(onShareClicked).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({
      title: props.title,
      text: props.text,
      url: props.url,
    });
    // navigator.share's promise resolving is the reliable completion signal.
    await Promise.resolve();
    await Promise.resolve();
    expect(onShareCompleted).toHaveBeenCalledTimes(1);
    expect(onLinkCopied).not.toHaveBeenCalled();
  });

  it("does not report completion when the user cancels the native share sheet", async () => {
    const abortError = Object.assign(new Error("cancelled"), {
      name: "AbortError",
    });
    const share = vi.fn().mockRejectedValue(abortError);
    const onShareCompleted = vi.fn();

    render(ShareButton, {
      props: { ...props, nav: { share }, onShareCompleted },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Share this article" }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(onShareCompleted).not.toHaveBeenCalled();
  });

  it("opens a modal when prepareShare is provided", async () => {
    const prepareShare = vi
      .fn()
      .mockResolvedValue({ url: props.url, title: props.title });

    render(ShareButton, {
      props: {
        ...props,
        prepareShare,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy link to this article" }),
    );
    await tick();

    // Modal should be visible
    expect(screen.getByTestId("share-confirm-button")).toBeTruthy();
  });

  it("keeps the share modal open across a re-render that changes prepareShare's identity", async () => {
    // Regression test: callers pass an inline arrow function for
    // prepareShare (e.g. `prepareShare={() => onPrepareShare!(entity)}`),
    // a new reference on every re-render. The share flow must be created
    // once per component instance rather than recreated whenever that
    // reference changes, or the modal opens and instantly disappears.
    const prepareShare1 = vi
      .fn()
      .mockResolvedValue({ url: props.url, title: props.title });

    const { rerender } = render(ShareButton, {
      props: { ...props, prepareShare: prepareShare1 },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy link to this article" }),
    );
    await tick();
    expect(screen.getByTestId("share-confirm-button")).toBeTruthy();

    const prepareShare2 = vi
      .fn()
      .mockResolvedValue({ url: props.url, title: props.title });
    await rerender({ ...props, prepareShare: prepareShare2 });
    await tick();

    expect(screen.getByTestId("share-confirm-button")).toBeTruthy();
  });

  it("creates the share modal when prepareShare becomes available after mount", async () => {
    const prepareShare = vi
      .fn()
      .mockResolvedValue({ url: props.url, title: props.title });
    const writeText = vi.fn().mockResolvedValue(undefined);

    const { rerender } = render(ShareButton, {
      props: { ...props, nav: undefined, clipboard: { writeText } },
    });

    await rerender({ ...props, nav: undefined, prepareShare });
    await tick();
    await fireEvent.click(
      screen.getByRole("button", { name: "Copy link to this article" }),
    );
    await tick();

    expect(screen.getByTestId("share-confirm-button")).toBeTruthy();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("falls back to copying when the native share sheet fails", async () => {
    const share = vi.fn().mockRejectedValue(new Error("activation lost"));
    const writeText = vi.fn().mockResolvedValue(undefined);
    const onLinkCopied = vi.fn();

    render(ShareButton, {
      props: {
        ...props,
        nav: { share },
        clipboard: { writeText },
        onLinkCopied,
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Share this article" }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith(props.url);
    expect(onLinkCopied).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Copied!")).toBeTruthy();
  });

  it("falls back to copying the link when navigator.share is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const onShareClicked = vi.fn();
    const onLinkCopied = vi.fn();
    const onShareCompleted = vi.fn();

    render(ShareButton, {
      props: {
        ...props,
        nav: undefined,
        clipboard: { writeText },
        onShareClicked,
        onLinkCopied,
        onShareCompleted,
      },
    });

    const button = screen.getByRole("button", {
      name: "Copy link to this article",
    });
    await fireEvent.click(button);
    await Promise.resolve();
    await Promise.resolve();

    expect(onShareClicked).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(props.url);
    expect(onLinkCopied).toHaveBeenCalledTimes(1);
    expect(onShareCompleted).not.toHaveBeenCalled();
    expect(screen.getByText("Copied!")).toBeTruthy();
  });

  it("gives accessible copy-success feedback via an aria-live region, not colour alone", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    render(ShareButton, {
      props: { ...props, nav: undefined, clipboard: { writeText } },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy link to this article" }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByText("Link copied to clipboard")).toBeTruthy();
  });

  it("ignores a second click while a share/copy is still in flight", async () => {
    let resolveShare: () => void = () => {};
    const share = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveShare = resolve;
        }),
    );
    const onShareClicked = vi.fn();

    render(ShareButton, {
      props: { ...props, nav: { share }, onShareClicked },
    });

    const button = screen.getByRole("button", { name: "Share this article" });
    await fireEvent.click(button);
    await fireEvent.click(button);
    await fireEvent.click(button);

    expect(onShareClicked).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);

    resolveShare();
    await Promise.resolve();
    await Promise.resolve();
    await tick();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows accessible failure feedback when the copy fails entirely", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    render(ShareButton, {
      props: {
        ...props,
        nav: undefined,
        // No documentRef is passed, so the execCommand fallback also can't
        // run — copyTextToClipboard resolves to false.
        clipboard: { writeText },
      },
    });

    await fireEvent.click(
      screen.getByRole("button", { name: "Copy link to this article" }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.getByRole("alert").textContent).toContain(
      "Couldn't copy the link",
    );
    expect(screen.queryByText("Copied!")).toBeNull();
  });

  it("re-announces the aria-live region on a repeat copy within the feedback window", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    render(ShareButton, {
      props: { ...props, nav: undefined, clipboard: { writeText } },
    });

    const button = screen.getByRole("button", {
      name: "Copy link to this article",
    });

    await fireEvent.click(button);
    await Promise.resolve();
    await Promise.resolve();
    await tick();
    expect(screen.getByText("Link copied to clipboard")).toBeTruthy();

    await fireEvent.click(button);
    await Promise.resolve();
    await Promise.resolve();
    await tick();

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Link copied to clipboard")).toBeTruthy();
  });

  it("keeps public gallery opt-in unchecked by default, resets on reopen, and forwards isPublic", async () => {
    const prepareShare = vi
      .fn()
      .mockResolvedValue({ url: props.url, title: props.title });

    render(ShareButton, {
      props: {
        ...props,
        nav: undefined,
        prepareShare,
      },
    });

    const trigger = screen.getByRole("button", {
      name: "Copy link to this article",
    });

    // 1. Open -> checkbox starts unchecked -> Cancel resets state cleanly
    await fireEvent.click(trigger);
    await tick();
    const checkbox1 = screen.getByRole("checkbox", {
      name: /List in the public community gallery/i,
    }) as HTMLInputElement;
    expect(checkbox1.checked).toBe(false);

    await fireEvent.click(checkbox1);
    expect(checkbox1.checked).toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await tick();
    expect(prepareShare).not.toHaveBeenCalled();

    // 2. Reopen -> checkbox is reset to unchecked -> Confirm passes { isPublic: false }
    await fireEvent.click(trigger);
    await tick();
    const checkbox2 = screen.getByRole("checkbox", {
      name: /List in the public community gallery/i,
    }) as HTMLInputElement;
    expect(checkbox2.checked).toBe(false);
    await fireEvent.click(screen.getByTestId("share-confirm-button"));
    await tick();
    expect(prepareShare).toHaveBeenNthCalledWith(1, { isPublic: false });

    // Close ready modal
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await tick();

    // 3. Reopen -> opt in -> Confirm passes { isPublic: true }
    await fireEvent.click(trigger);
    await tick();
    const checkbox3 = screen.getByRole("checkbox", {
      name: /List in the public community gallery/i,
    }) as HTMLInputElement;
    await fireEvent.click(checkbox3);
    await fireEvent.click(screen.getByTestId("share-confirm-button"));
    await tick();
    expect(prepareShare).toHaveBeenNthCalledWith(2, { isPublic: true });
  });

  it("shows Browse the public gallery only for public approved shares and omits it for unlisted, pending, or hidden", async () => {
    const prepareShare = vi
      .fn()
      .mockResolvedValueOnce({
        url: "https://codexcryptica.com/share/npc-1",
        title: "Mara Venn",
        isPublic: true,
        moderationStatus: "approved",
        generatorId: "npc",
      })
      .mockResolvedValueOnce({
        url: "https://codexcryptica.com/share/generic-2",
        title: "Generic",
        isPublic: true,
      })
      .mockResolvedValueOnce({
        url: "https://codexcryptica.com/share/unlisted-3",
        title: "Unlisted",
        isPublic: false,
        moderationStatus: "none",
        generatorId: "npc",
      })
      .mockResolvedValueOnce({
        url: "https://codexcryptica.com/share/pending-4",
        title: "Pending",
        isPublic: true,
        moderationStatus: "pending",
        generatorId: "npc",
      })
      .mockResolvedValueOnce({
        url: "https://codexcryptica.com/share/hidden-5",
        title: "Hidden",
        isPublic: true,
        moderationStatus: "hidden",
        generatorId: "npc",
      });

    render(ShareButton, {
      props: {
        ...props,
        nav: undefined,
        prepareShare,
      },
    });

    const trigger = screen.getByRole("button", {
      name: "Copy link to this article",
    });

    // 1. Public approved with generatorId -> /shares?generator=npc
    await fireEvent.click(trigger);
    await tick();
    await fireEvent.click(screen.getByTestId("share-confirm-button"));
    const link1 = await screen.findByTestId("share-gallery-link");
    expect(link1.getAttribute("href")).toBe("/shares?generator=npc");
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await tick();

    // 2. Public with omitted moderationStatus and generatorId -> /shares
    await fireEvent.click(trigger);
    await tick();
    await fireEvent.click(screen.getByTestId("share-confirm-button"));
    const link2 = await screen.findByTestId("share-gallery-link");
    expect(link2.getAttribute("href")).toBe("/shares");
    await fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await tick();

    // 3-5. Unlisted, pending, hidden -> no gallery link
    for (let i = 0; i < 3; i += 1) {
      await fireEvent.click(trigger);
      await tick();
      await fireEvent.click(screen.getByTestId("share-confirm-button"));
      await screen.findByTestId("share-open-link");
      expect(screen.queryByTestId("share-gallery-link")).toBeNull();
      await fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await tick();
    }
  });

  it("keeps the ready modal open after navigator.share resolves for public approved shares, and closes it for unlisted shares", async () => {
    const originalShareDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "share",
    );
    const nativeShareMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: nativeShareMock,
    });

    try {
      const prepareShare = vi
        .fn()
        .mockResolvedValueOnce({
          url: "https://codexcryptica.com/share/public-1",
          title: "Public Share",
          text: "Summary",
          isPublic: true,
          moderationStatus: "approved",
          generatorId: "tavern",
        })
        .mockResolvedValueOnce({
          url: "https://codexcryptica.com/share/unlisted-2",
          title: "Unlisted Share",
          text: "Summary",
          isPublic: false,
          moderationStatus: "none",
          generatorId: "tavern",
        });

      render(ShareButton, {
        props: {
          ...props,
          prepareShare,
        },
      });

      const trigger = screen.getByRole("button", {
        name: "Share this article",
      });

      // Public approved: modal stays open with gallery link after navigator.share resolves
      await fireEvent.click(trigger);
      await tick();
      await fireEvent.click(screen.getByTestId("share-confirm-button"));
      const galleryLink = await screen.findByTestId("share-gallery-link");
      expect(galleryLink.getAttribute("href")).toBe("/shares?generator=tavern");
      expect(nativeShareMock).toHaveBeenCalledTimes(1);

      await fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await tick();

      // Unlisted: modal auto-closes after navigator.share resolves
      await fireEvent.click(trigger);
      await tick();
      await fireEvent.click(screen.getByTestId("share-confirm-button"));
      expect(nativeShareMock).toHaveBeenCalledTimes(2);
      await waitFor(() =>
        expect(screen.queryByTestId("share-open-link")).toBeNull(),
      );
    } finally {
      if (originalShareDescriptor) {
        Object.defineProperty(navigator, "share", originalShareDescriptor);
      } else {
        delete (navigator as { share?: unknown }).share;
      }
    }
  });
});

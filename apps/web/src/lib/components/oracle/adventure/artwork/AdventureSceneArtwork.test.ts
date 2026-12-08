import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import AdventureSceneArtwork from "./AdventureSceneArtwork.svelte";

describe("adventure scene illustration", () => {
  it("shows a modest illustration without a visible attribution", async () => {
    const release = vi.fn();
    const load = vi.fn(async () => ({ url: "blob:scene", release }));
    const { unmount } = render(AdventureSceneArtwork, {
      props: {
        subjectKey: "one",
        alt: "A forest road",
        credit: "Codex Cryptica",
        load,
      },
    });
    expect(
      (await screen.findByAltText("A forest road")).getAttribute("src"),
    ).toBe("blob:scene");
    expect(screen.queryByTestId("adventure-scene-artwork-caption")).toBeNull();
    expect(screen.queryByText(/AI illustration/)).toBeNull();
    expect(screen.queryByText(/Codex Cryptica/)).toBeNull();
    unmount();
    expect(release).toHaveBeenCalledOnce();
  });
  it("ignores and releases an image returned after the subject changes", async () => {
    let complete!: (value: { url: string; release: () => void }) => void;
    const release = vi.fn();
    const first = vi.fn(
      () =>
        new Promise<{ url: string; release: () => void }>((resolve) => {
          complete = resolve;
        }),
    );
    const second = vi.fn(async () => null);
    const view = render(AdventureSceneArtwork, {
      props: { subjectKey: "one", alt: "First", credit: "Credit", load: first },
    });
    await waitFor(() => expect(first).toHaveBeenCalledOnce());
    await view.rerender({
      subjectKey: "two",
      alt: "Second",
      credit: "Credit",
      load: second,
    });
    complete({ url: "blob:stale", release });
    await waitFor(() => expect(release).toHaveBeenCalledOnce());
    expect(screen.queryByAltText("First")).toBeNull();
  });
  it("removes a failed image without affecting the rest of play", async () => {
    const release = vi.fn();
    const { unmount } = render(AdventureSceneArtwork, {
      props: {
        subjectKey: "one",
        alt: "Forest",
        credit: "Credit",
        load: async () => ({ url: "blob:broken", release }),
      },
    });
    await fireEvent.error(await screen.findByAltText("Forest"));
    expect(screen.queryByAltText("Forest")).toBeNull();
    expect(release).toHaveBeenCalledOnce();
    unmount();
    expect(release).toHaveBeenCalledOnce();
  });
});

it("reports load outcomes only when the preview actually settles or the image loads", async () => {
  const onDisplayStatus = vi.fn();
  const view = render(AdventureSceneArtwork, {
    props: {
      subjectKey: "place:one",
      alt: "Forest",
      load: async () => ({ url: "blob:forest", release: vi.fn() }),
      onDisplayStatus,
    },
  });
  const image = await screen.findByAltText("Forest");
  expect(onDisplayStatus.mock.calls).toEqual([["pending"]]);
  await fireEvent.load(image);
  expect(onDisplayStatus).toHaveBeenLastCalledWith("loaded");
  await fireEvent.error(image);
  expect(onDisplayStatus).toHaveBeenLastCalledWith("failed");
  await view.rerender({
    subjectKey: "place:two",
    alt: "Ruins",
    load: async () => null,
    onDisplayStatus,
  });
  await waitFor(() =>
    expect(onDisplayStatus).toHaveBeenLastCalledWith("failed"),
  );
});

it("applies compact narrow-viewport bounds when compact is enabled", async () => {
  render(AdventureSceneArtwork, {
    props: {
      subjectKey: "place:bridge",
      alt: "A mossy bridge",
      compact: true,
      load: async () => ({ url: "blob:bridge", release: vi.fn() }),
    },
  });
  await screen.findByAltText("A mossy bridge");
  const figure = screen.getByTestId("adventure-scene-artwork-compact");
  expect(figure.className).toContain("max-w-[260px]");
  const frame = figure.firstElementChild;
  expect(frame?.className).toContain("max-h-36");
  expect(frame?.className).toContain("sm:max-h-48");
});

/** @vitest-environment jsdom */
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import PortraitImage from "./PortraitImage.svelte";

afterEach(cleanup);

describe("PortraitImage", () => {
  const props = { src: "blob:one", alt: "Mira Vale" };

  it("shows a placeholder until the picture loads, and again for a new one", async () => {
    const { getByRole, queryByText, rerender } = render(PortraitImage, props);
    expect(queryByText("Resolving Neural Visual...")).toBeTruthy();

    await fireEvent.load(getByRole("img"));
    expect(queryByText("Resolving Neural Visual...")).toBeNull();

    await rerender({ ...props, src: "blob:two" });
    expect(queryByText("Resolving Neural Visual...")).toBeTruthy();
  });

  it("drops the placeholder when the picture fails to load", async () => {
    const { getByRole, queryByText } = render(PortraitImage, props);

    await fireEvent.error(getByRole("img"));

    expect(queryByText("Resolving Neural Visual...")).toBeNull();
  });
});

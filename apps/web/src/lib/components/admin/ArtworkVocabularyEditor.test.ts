import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import ArtworkVocabularyEditor from "./ArtworkVocabularyEditor.svelte";
import { AdminConsoleError } from "#lib/services/admin/admin-console.js";
import {
  makeDraft,
  makeService,
  wordRow,
} from "./artwork-vocabulary-test-utils.js";

function setup(draft = makeDraft(), reviewer = "Mira") {
  const service = makeService();
  const onchanged = vi.fn();
  render(ArtworkVocabularyEditor, {
    props: { service, token: "admin", draft, reviewer, onchanged },
  });
  return { service, onchanged };
}

const field = (name: RegExp | string) => screen.getByLabelText(name);

describe("vocabulary editor: add", () => {
  it("adds a feature word with a synonym and reloads the draft", async () => {
    const { service, onchanged } = setup();
    const save = vi
      .spyOn(service, "saveWord")
      .mockResolvedValue({ word: "scarred", draftRevision: 4 });
    await fireEvent.input(field("New word"), { target: { value: "scarred" } });
    await fireEvent.change(field("Kind of word"), {
      target: { value: "feature" },
    });
    await fireEvent.input(field(/^Synonyms \(separate/), {
      target: { value: "scar-faced" },
    });
    await fireEvent.click(screen.getByRole("button", { name: /Add word/ }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith("admin", "scarred", {
      facets: ["feature"],
      synonyms: ["scar-faced"],
      reviewer: "Mira",
    });
  });

  it("shows why a synonym that is already a word is refused, and does not send", async () => {
    const { service } = setup();
    const save = vi.spyOn(service, "saveWord");
    await fireEvent.input(field("New word"), { target: { value: "scarred" } });
    await fireEvent.input(field(/^Synonyms \(separate/), {
      target: { value: "forest" },
    });
    expect((await screen.findByRole("alert")).textContent).toContain(
      'Synonym "forest" is also a word',
    );
    const button = screen.getByRole("button", {
      name: /Add word/,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it("shows the Worker's refusal and keeps the form", async () => {
    const { service, onchanged } = setup();
    vi.spyOn(service, "saveWord").mockRejectedValue(
      new AdminConsoleError("Changed by someone else", 409),
    );
    await fireEvent.input(field("New word"), { target: { value: "scarred" } });
    await fireEvent.click(screen.getByRole("button", { name: /Add word/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Changed by someone else",
    );
    expect((field("New word") as HTMLInputElement).value).toBe("scarred");
    expect(onchanged).not.toHaveBeenCalled();
  });

  it("asks for a name before any change", () => {
    setup(makeDraft(), "");
    expect(screen.getByText(/Enter your name above/)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /Add word/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});

describe("vocabulary editor: change", () => {
  const rowFor = (name: string) =>
    screen
      .getAllByTestId("word-row")
      .find((row) => within(row).queryByText(name, { selector: "td" }))!;

  it("renames with the old word kept as a synonym and the row revision", async () => {
    const draft = makeDraft({
      words: [
        wordRow({
          word: "forest",
          origin: "bundled",
          facets: ["setting"],
          revision: 5,
        }),
      ],
    });
    const { service, onchanged } = setup(draft);
    const rename = vi
      .spyOn(service, "renameWord")
      .mockResolvedValue({ word: "forest", draftRevision: 4 });
    await fireEvent.click(
      within(rowFor("forest")).getByRole("button", { name: "Rename" }),
    );
    await fireEvent.input(screen.getByLabelText(/New word for forest/), {
      target: { value: "woods" },
    });
    await fireEvent.click(
      within(screen.getByTestId("word-actions")).getByRole("button", {
        name: "Rename",
      }),
    );
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(rename).toHaveBeenCalledWith("admin", "forest", {
      to: "woods",
      keepAsSynonym: true,
      reviewer: "Mira",
      expectedRevision: 5,
    });
  });

  it("asks for the asset count before retiring, and sends it", async () => {
    const draft = makeDraft();
    const target = draft.entries.find(
      (e) =>
        e.usage > 1 &&
        !e.facets.includes("ancestry") &&
        ![
          "human",
          "interior",
          "exterior",
          "urban",
          "rural",
          "wilderness",
          "village",
          "town",
          "city",
          "sunlit",
          "moonlit",
          "day",
          "creature",
        ].includes(e.word),
    )!;
    const { service, onchanged } = setup(draft);
    const retire = vi
      .spyOn(service, "retireWord")
      .mockResolvedValue({ word: target.word, draftRevision: 4 });
    await fireEvent.click(
      within(rowFor(target.word)).getByRole("button", { name: "Retire" }),
    );
    expect(
      screen.getByText(new RegExp(`is on ${target.usage} assets`)),
    ).toBeTruthy();
    await fireEvent.click(
      screen.getByRole("button", {
        name: `Retire and remove from ${target.usage} assets`,
      }),
    );
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(retire).toHaveBeenCalledWith("admin", target.word, {
      confirmRemoveFrom: target.usage,
      reviewer: "Mira",
      expectedRevision: undefined,
    });
  });

  it("refuses to retire a rule word and an ancestry still in use, with reasons", async () => {
    const draft = makeDraft();
    const ancestry = draft.entries.find(
      (e) => e.facets.includes("ancestry") && e.usage > 0 && e.word !== "human",
    )!;
    const { service } = setup(draft);
    const retire = vi.spyOn(service, "retireWord");
    await fireEvent.click(
      within(rowFor("town")).getByRole("button", { name: "Retire" }),
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "used by the matching rules",
    );
    expect(
      (
        within(screen.getByTestId("word-actions")).getByRole("button", {
          name: /^Retire/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await fireEvent.click(
      within(rowFor(ancestry.word)).getByRole("button", { name: "Retire" }),
    );
    expect(screen.getByRole("alert").textContent).toContain("Retag them first");
    expect(retire).not.toHaveBeenCalled();
  });

  it("asks again with the new count when the Worker says the count moved", async () => {
    const draft = makeDraft();
    const target = draft.entries.find(
      (e) =>
        e.usage > 1 &&
        !e.facets.includes("ancestry") &&
        ![
          "human",
          "interior",
          "exterior",
          "urban",
          "rural",
          "wilderness",
          "village",
          "town",
          "city",
          "sunlit",
          "moonlit",
          "day",
          "creature",
        ].includes(e.word),
    )!;
    const { service } = setup(draft);
    vi.spyOn(service, "retireWord").mockRejectedValue(
      new AdminConsoleError("Still tagged", 400, {
        code: "retired-in-use",
        count: 99,
      }),
    );
    await fireEvent.click(
      within(rowFor(target.word)).getByRole("button", { name: "Retire" }),
    );
    await fireEvent.click(
      screen.getByRole("button", {
        name: `Retire and remove from ${target.usage} assets`,
      }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Retire and remove from 99 assets",
      }),
    ).toBeTruthy();
  });

  it("reinstates a retired word", async () => {
    const draft = makeDraft({
      entries: makeDraft().entries.filter((e) => e.word !== "forest"),
      words: [
        wordRow({
          word: "forest",
          origin: "bundled",
          status: "retired",
          facets: ["setting"],
          revision: 4,
        }),
      ],
    });
    const { service, onchanged } = setup(draft);
    const reinstate = vi
      .spyOn(service, "reinstateWord")
      .mockResolvedValue({ word: "forest", draftRevision: 4 });
    expect(screen.getByText("Retired")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Reinstate" }));
    await vi.waitFor(() => expect(onchanged).toHaveBeenCalled());
    expect(reinstate).toHaveBeenCalledWith("admin", "forest", {
      reviewer: "Mira",
      expectedRevision: 4,
    });
  });

  it("filters words by search", async () => {
    setup();
    await fireEvent.input(screen.getByLabelText("Search words"), {
      target: { value: "forest" },
    });
    expect(screen.getAllByTestId("word-row").length).toBeLessThan(5);
  });
});

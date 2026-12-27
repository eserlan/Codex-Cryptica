/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import AdventureComposer from "./AdventureComposer.svelte";
import type { AdventureRecoveryPorts } from "./adventure-composer-recovery.js";

function manager(
  phase: "ready" | "generating" | "awaiting-roll" | "ready-to-resolve",
) {
  return {
    phase,
    draft: "Cross the flooded causeway",
    readOnly: false,
    suggestedActions: [],
    errorMessage: null,
    submitAction: vi.fn(),
    submitSuggestedAction: vi.fn(),
    cancel: vi.fn(),
  } as any;
}

describe("AdventureComposer", () => {
  it("shows a compact labelled phone mode selector in the input row and opens an explicit menu", async () => {
    const m = manager("ready");
    m.composerMode = "play";
    m.setComposerMode = vi.fn();
    render(AdventureComposer, { props: { manager: m, phone: true } });

    const row = screen.getByTestId("adventure-free-action");
    const modes = screen.getByTestId("adventure-mobile-mode-switch");
    const trigger = screen.getByTestId("adventure-mobile-mode-trigger");

    expect(row.contains(modes)).toBe(true);
    expect(modes.className).not.toBe("hidden");
    expect(screen.getByTestId("adventure-composer-mode-bar").className).toBe(
      "hidden",
    );
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-label")).toBe(
      "Composer mode: Play (in character)",
    );
    expect(trigger.textContent?.trim()).toBe("Play");
    expect(trigger.className).toContain("min-h-[50px]");
    expect(trigger.className).toContain("min-w-11");
    expect(
      trigger.querySelector(".icon-\\[lucide--chevron-down\\]"),
    ).toBeTruthy();
    expect(modes.querySelector("select")).toBeNull();
    expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull();

    const field = screen.getByLabelText(
      "What do you do?",
    ) as HTMLTextAreaElement;
    expect(row.contains(field)).toBe(true);
    expect(field.placeholder).toBe("Your action…");
    expect(field.className).toContain("border-theme-text/75");
    expect(field.className).not.toContain("border-theme-primary");
    expect(row.contains(screen.getByTestId("adventure-submit-button"))).toBe(
      true,
    );

    // Opening the menu reveals both choices with the active option checked and never cycles or submits.
    await fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const menu = screen.getByTestId("adventure-mobile-mode-menu");
    expect(menu.getAttribute("role")).toBe("menu");
    const play = screen.getByTestId("adventure-mobile-mode-play");
    const ask = screen.getByTestId("adventure-mobile-mode-ooc");
    expect(play.getAttribute("role")).toBe("menuitemradio");
    expect(ask.getAttribute("role")).toBe("menuitemradio");
    expect(play.getAttribute("aria-checked")).toBe("true");
    expect(ask.getAttribute("aria-checked")).toBe("false");
    expect(m.setComposerMode).not.toHaveBeenCalled();
    expect(m.submitAction).not.toHaveBeenCalled();

    // Escape from a focused option is cancelled by the menu before a phone surface can act on it.
    const playOption = screen.getByTestId("adventure-mobile-mode-play");
    playOption.focus();
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    playOption.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
    expect(m.setComposerMode).not.toHaveBeenCalled();
    expect(m.submitAction).not.toHaveBeenCalled();

    // Dismissing via backdrop click also leaves mode unchanged and restores focus.
    await fireEvent.click(trigger);
    await fireEvent.click(
      screen.getByRole("button", { name: "Close mode menu" }),
    );
    await waitFor(() => {
      expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    });
    expect(m.setComposerMode).not.toHaveBeenCalled();
    expect(m.submitAction).not.toHaveBeenCalled();

    // Clicking the trigger again closes without cycling or submitting.
    await fireEvent.click(trigger);
    expect(screen.getByTestId("adventure-mobile-mode-menu")).toBeTruthy();
    await fireEvent.click(trigger);
    expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull();
    expect(m.setComposerMode).not.toHaveBeenCalled();
    expect(m.submitAction).not.toHaveBeenCalled();
  });

  it("supports keyboard navigation between Play and Ask GM options", async () => {
    const m = manager("ready");
    m.composerMode = "play";
    m.setComposerMode = vi.fn();
    render(AdventureComposer, {
      props: { manager: m, phone: true },
    });

    const trigger = screen.getByTestId("adventure-mobile-mode-trigger");
    await fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const play = screen.getByTestId("adventure-mobile-mode-play");
    const ask = screen.getByTestId("adventure-mobile-mode-ooc");
    await waitFor(() => expect(document.activeElement).toBe(play));

    const menu = screen.getByTestId("adventure-mobile-mode-menu");
    await fireEvent.keyDown(menu, { key: "ArrowDown" });
    await waitFor(() => expect(document.activeElement).toBe(ask));

    await fireEvent.keyDown(menu, { key: "Home" });
    await waitFor(() => expect(document.activeElement).toBe(play));

    await fireEvent.keyDown(menu, { key: "End" });
    await waitFor(() => expect(document.activeElement).toBe(ask));

    const textarea = screen.getByLabelText("What do you do?");
    await fireEvent.keyDown(play, { key: "Tab" });
    await waitFor(() =>
      expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toBe(textarea));
    expect(m.setComposerMode).not.toHaveBeenCalled();
  });

  it("preserves phone drafts, keeps mode label visible, updates placeholder/border, and routes Ask GM submissions", async () => {
    const m = manager("ready");
    m.composerMode = "play";
    m.oocDraft = "What do the marks mean?";
    m.setComposerMode = vi.fn();
    m.submitOocQuestion = vi.fn();
    const { rerender } = render(AdventureComposer, {
      props: { manager: m, phone: true },
    });

    const playField = screen.getByLabelText("What do you do?");
    await fireEvent.input(playField, {
      target: { value: "Inspect the grain ledger" },
    });
    expect(m.draft).toBe("Inspect the grain ledger");
    expect(
      screen.getByTestId("adventure-mobile-mode-trigger").textContent?.trim(),
    ).toBe("Play");

    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-trigger"));
    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-ooc"));
    expect(m.setComposerMode).toHaveBeenCalledWith("ooc");
    const oocManager = { ...m, composerMode: "ooc" };
    await rerender({ manager: oocManager, phone: true });

    const oocField = screen.getByLabelText(
      "Ask the GM a question (out of character)…",
    ) as HTMLTextAreaElement;
    expect(oocField.value).toBe("What do the marks mean?");
    expect(oocField.placeholder).toBe("Ask the GM…");
    expect(oocField.className).toContain("border-theme-primary");
    await waitFor(() => expect(document.activeElement).toBe(oocField));

    const trigger = screen.getByTestId("adventure-mobile-mode-trigger");
    expect(trigger.textContent?.trim()).toBe("Ask GM");
    expect(trigger.getAttribute("aria-label")).toBe(
      "Composer mode: Ask GM (out of character)",
    );

    await fireEvent.click(trigger);
    expect(
      screen
        .getByTestId("adventure-mobile-mode-ooc")
        .getAttribute("aria-checked"),
    ).toBe("true");
    await fireEvent.keyDown(window, { key: "Escape" });

    await fireEvent.input(oocField, {
      target: { value: "Is that board public knowledge?" },
    });
    expect(oocManager.oocDraft).toBe("Is that board public knowledge?");
    expect(oocManager.draft).toBe("Inspect the grain ledger");
    expect(trigger.textContent?.trim()).toBe("Ask GM");

    // A plain-object test double needs a prop refresh after a draft mutation.
    const updated = { ...oocManager };
    await rerender({ manager: updated, phone: true });
    const submit = screen.getByRole("button", {
      name: "Submit question to GM",
    });
    await fireEvent.click(submit);
    expect(m.submitOocQuestion).toHaveBeenCalledWith(
      "Is that board public knowledge?",
    );
    expect(m.submitAction).not.toHaveBeenCalled();

    await fireEvent.click(trigger);
    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-play"));
    expect(m.setComposerMode).toHaveBeenCalledWith("play");
    await rerender({
      manager: { ...updated, composerMode: "play" },
      phone: true,
    });
    const restored = screen.getByLabelText("What do you do?");
    expect((restored as HTMLTextAreaElement).value).toBe(
      "Inspect the grain ledger",
    );
    expect(updated.oocDraft).toBe("Is that board public knowledge?");
  });

  it("keeps mode selector available with the keyboard while hiding suggestions", async () => {
    const m = manager("ready");
    m.composerMode = "play";
    m.suggestedActions = ["Look around"];
    render(AdventureComposer, {
      props: { manager: m, phone: true, keyboardOpen: true },
    });

    const suggestions = screen.getByTestId("adventure-suggested-actions");
    const modes = screen.getByTestId("adventure-mobile-mode-switch");
    expect(suggestions.className).toBe("hidden");
    expect(modes.className).not.toBe("hidden");
    const field = screen.getByLabelText("What do you do?");
    await fireEvent.focus(field);
    expect(suggestions.className).toBe("hidden");
    expect(screen.getByTestId("adventure-mobile-mode-trigger")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit action" })).toBeTruthy();
  });

  it("matches the mobile mode trigger, textarea, and submit button baseline height on phone", async () => {
    const m = manager("ready");
    render(AdventureComposer, { props: { manager: m, phone: true } });

    const trigger = screen.getByTestId("adventure-mobile-mode-trigger");
    const field = screen.getByLabelText("What do you do?");
    const send = screen.getByTestId("adventure-submit-button");

    expect(trigger.className).toContain("min-h-[50px]");
    expect(field.className).toContain("min-h-[50px]");
    expect(send.className).toContain("min-h-[50px]");
    expect(send.className).toContain("min-w-[50px]");
    expect(field.className).toContain("sm:min-h-11");
    expect(send.className).toContain("sm:min-h-11");
  });

  it("recalculates the textarea baseline when resizing from phone to desktop", async () => {
    const { rerender } = render(AdventureComposer, {
      props: { manager: manager("ready"), phone: true },
    });
    const field = screen.getByLabelText(
      "What do you do?",
    ) as HTMLTextAreaElement;

    await waitFor(() => expect(field.style.height).toBe("50px"));
    await rerender({ manager: manager("ready"), phone: false });
    await waitFor(() => expect(field.style.height).toBe("44px"));
  });

  it("preserves desktop mode controls without showing the phone menu", () => {
    const m = manager("ready");
    m.composerMode = "play";
    render(AdventureComposer, { props: { manager: m, phone: false } });

    const desktop = screen.getByTestId("adventure-composer-mode-bar");
    const phone = screen.getByTestId("adventure-mobile-mode-switch");
    expect(desktop.className).not.toBe("hidden");
    expect(phone.className).toBe("hidden");
    expect(screen.getByTestId("adventure-mode-play")).toBeTruthy();
    expect(screen.getByTestId("adventure-mode-ooc")).toBeTruthy();
  });

  it("allows Ask GM during a roll and closes/hides the menu when read-only", async () => {
    const m = manager("awaiting-roll");
    m.composerMode = "play";
    m.oocDraft = "What does this saving throw represent?";
    m.setComposerMode = vi.fn();
    const { rerender } = render(AdventureComposer, {
      props: { manager: m, phone: true },
    });

    const modes = screen.getByTestId("adventure-mobile-mode-switch");
    expect(modes.className).not.toBe("hidden");
    const playField = screen.getByLabelText(
      "What do you do?",
    ) as HTMLTextAreaElement;
    expect(playField.disabled).toBe(true);

    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-trigger"));
    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-ooc"));
    const oocManager = { ...m, composerMode: "ooc" };
    await rerender({ manager: oocManager, phone: true });
    const askField = screen.getByLabelText(
      "Ask the GM a question (out of character)…",
    ) as HTMLTextAreaElement;
    expect(askField.disabled).toBe(false);

    await fireEvent.click(screen.getByTestId("adventure-mobile-mode-trigger"));
    expect(screen.getByTestId("adventure-mobile-mode-menu")).toBeTruthy();

    await rerender({
      manager: { ...oocManager, readOnly: true },
      phone: true,
    });
    expect(modes.className).toBe("hidden");
    expect(screen.queryByTestId("adventure-mobile-mode-menu")).toBeNull();
    expect(askField.disabled).toBe(true);
  });

  it("starts at one line and expands the composer without native resize", async () => {
    render(AdventureComposer, { props: { manager: manager("ready") } });
    const textarea = screen.getByLabelText(
      "What do you do?",
    ) as HTMLTextAreaElement;
    expect(textarea.rows).toBe(1);
    expect(textarea.className).toContain("resize-none");
    expect(textarea.className).toContain("text-base");
    expect(screen.getByTestId("adventure-action-dock").className).toContain(
      "max-h-[55%]",
    );
    await waitFor(() => expect(textarea.style.height).not.toBe(""));
  });

  it("keeps the composer and Send outside the scrollable extras", () => {
    const m = manager("ready");
    m.suggestedActions = ["Ask the innkeeper"];
    render(AdventureComposer, { props: { manager: m } });

    const dock = screen.getByTestId("adventure-action-dock");
    const extras = screen.getByTestId("adventure-dock-extras");
    const field = screen.getByLabelText("What do you do?");
    const send = screen.getByRole("button", { name: "Submit action" });
    expect(dock.className).toContain("overflow-hidden");
    expect(extras.className).toContain("overflow-y-auto");
    const suggestions = screen.getByTestId("adventure-suggested-actions");
    expect(extras.contains(suggestions)).toBe(true);
    expect(extras.contains(field)).toBe(false);
    expect(extras.contains(send)).toBe(false);
    expect(dock.contains(field)).toBe(true);
    expect(dock.contains(send)).toBe(true);
  });

  it("hides phone suggestions while typing without clearing the draft", async () => {
    const m = manager("ready");
    m.suggestedActions = ["Ask the innkeeper"];
    render(AdventureComposer, { props: { manager: m, phone: true } });
    const suggestions = screen.getByTestId("adventure-suggested-actions");
    const field = screen.getByLabelText(
      "What do you do?",
    ) as HTMLTextAreaElement;
    expect(suggestions.className).not.toBe("hidden");
    expect(field.value).toBe("Cross the flooded causeway");

    await fireEvent.focus(field);
    expect(suggestions.className).toBe("hidden");
    expect(field.value).toBe("Cross the flooded causeway");
    expect(m.draft).toBe("Cross the flooded causeway");
    expect(screen.getByRole("button", { name: "Submit action" })).toBeTruthy();

    await fireEvent.blur(field);
    expect(suggestions.className).not.toBe("hidden");
  });

  it("hides suggestions with a phone keyboard open", () => {
    const m = manager("ready");
    m.suggestedActions = ["Ask the innkeeper"];
    render(AdventureComposer, {
      props: { manager: m, phone: true, keyboardOpen: true },
    });
    const suggestions = screen.getByTestId("adventure-suggested-actions");
    expect(suggestions.className).toBe("hidden");
    expect(screen.getByLabelText("What do you do?")).toBeTruthy();
  });

  it("keeps free action visible beside a compact pill trigger for suggested actions", () => {
    const m = manager("ready");
    m.suggestedActions = [
      "Steady the shutter as Sela lifts it.",
      "Ask Sela something before helping.",
      "Decline or turn your attention elsewhere.",
    ];
    render(AdventureComposer, { props: { manager: m } });

    const suggestions = screen.getByTestId("adventure-suggested-actions");
    expect(suggestions.tagName).toBe("DIV");
    expect(suggestions.querySelector("details")).toBeNull();
    const toggle = screen.getByTestId("adventure-suggested-actions-toggle");
    expect(toggle.textContent).toContain("3 suggested actions");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-haspopup")).toBe("dialog");
    expect(
      screen.queryByTestId("adventure-suggested-actions-sheet"),
    ).toBeNull();
    expect(screen.getByLabelText("What do you do?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit action" })).toBeTruthy();
    expect(screen.getByTestId("adventure-action-dock")).toBeTruthy();
  });

  it("opens phone suggestions in a bounded bottom sheet and trims dead phone padding", async () => {
    const m = manager("ready");
    m.suggestedActions = [
      "Look over the storehouse account board and compare the grain tallies.",
      "Ask the people weighing grain about ordinary village business and recent visitors.",
      "Follow the path past the storehouse to see who is arriving at the village.",
    ];
    render(AdventureComposer, { props: { manager: m, phone: true } });

    const extras = screen.getByTestId("adventure-dock-extras");
    expect(extras.className).not.toContain("pb-2");

    await fireEvent.click(
      screen.getByTestId("adventure-suggested-actions-toggle"),
    );

    const sheet = screen.getByTestId("adventure-suggested-actions-sheet");
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.className).toContain("max-h-[65%]");
    const list = screen.getByTestId("adventure-suggested-actions-list");
    expect(list.className).toContain("overflow-y-auto");

    const actions = list.querySelectorAll("button");
    expect(actions).toHaveLength(3);
    for (const action of actions) {
      expect(action.className).toContain("min-h-11");
      expect(action.className).toContain("whitespace-normal");
      expect(action.className).toContain("break-words");
      expect(action.className).not.toContain("truncate");
      expect(action.className).not.toContain("line-clamp");
    }

    await fireEvent.click(actions[2]);
    expect(m.submitSuggestedAction).toHaveBeenCalledExactlyOnceWith(
      m.suggestedActions[2],
    );
    expect(
      screen.queryByTestId("adventure-suggested-actions-sheet"),
    ).toBeNull();

    // The free-text input remains outside the extras pane.
    const freeAction = screen.getByLabelText("What do you do?");
    expect(extras.contains(freeAction)).toBe(false);
  });

  it("shows a Cancel affordance and the selected action while generating", () => {
    const m = manager("generating");
    render(AdventureComposer, { props: { manager: m } });

    expect(
      screen.getByText("Playing: Cross the flooded causeway"),
    ).toBeTruthy();

    // The field stays mounted (just hidden) so a focused element is never
    // yanked out from under the user — see the comment in the component for
    // why: removing it mid-interaction silently exits native fullscreen.
    expect(screen.getByLabelText("What do you do?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("cancels the pending request", async () => {
    const m = manager("generating");
    render(AdventureComposer, { props: { manager: m } });

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(m.cancel).toHaveBeenCalledOnce();
  });

  it("shows the action form when the player can act", () => {
    render(AdventureComposer, { props: { manager: manager("ready") } });

    expect(screen.getByLabelText("What do you do?")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Submit action" })).toBeTruthy();
  });

  it("submits the drafted action", async () => {
    const m = manager("ready");
    render(AdventureComposer, { props: { manager: m } });

    await fireEvent.click(
      screen.getByRole("button", { name: "Submit action" }),
    );

    expect(m.submitAction).toHaveBeenCalledWith("Cross the flooded causeway");
  });

  it("submits on Ctrl+Enter and ignores plain Enter or empty/disabled drafts", async () => {
    const m = manager("ready");
    render(AdventureComposer, { props: { manager: m } });
    const textarea = screen.getByLabelText("What do you do?");

    await fireEvent.keyDown(textarea, { key: "Enter" });
    expect(m.submitAction).not.toHaveBeenCalled();

    await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
    expect(m.submitAction).toHaveBeenCalledTimes(1);
    expect(m.submitAction).toHaveBeenCalledWith("Cross the flooded causeway");

    const blank = manager("ready");
    blank.draft = "   ";
    const second = render(AdventureComposer, { props: { manager: blank } });
    const blankTextarea = second.container.querySelector("textarea")!;
    await fireEvent.keyDown(blankTextarea, { key: "Enter", ctrlKey: true });
    expect(blank.submitAction).not.toHaveBeenCalled();
  });

  it("renders suggested actions and submits the chosen one", async () => {
    const m = manager("ready");
    m.suggestedActions = ["Search the wreckage"];
    render(AdventureComposer, { props: { manager: m } });

    await fireEvent.click(
      screen.getByTestId("adventure-suggested-actions-toggle"),
    );
    expect(
      screen.getByTestId("adventure-suggested-actions-sheet"),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole("button", { name: "Search the wreckage" }),
    );

    expect(m.submitSuggestedAction).toHaveBeenCalledOnce();
    expect(m.submitSuggestedAction).toHaveBeenCalledWith("Search the wreckage");
    expect(
      screen.queryByTestId("adventure-suggested-actions-sheet"),
    ).toBeNull();
  });

  it("shows a control retry without allowing read-only actions", async () => {
    const m = manager("ready");
    m.readOnly = true;
    m.session = { status: "active" };
    m.suggestedActions = ["Steady the shutter"];
    m.tryTakeControl = vi.fn().mockResolvedValue(true);
    render(AdventureComposer, { props: { manager: m } });

    expect(screen.getByText(/Another tab may be controlling/)).toBeTruthy();
    const submit = screen.getByRole("button", { name: "Submit action" });
    expect(submit.hasAttribute("disabled")).toBe(true);

    // Trigger stays enabled so choices remain readable, while choices stay disabled.
    const toggle = screen.getByTestId(
      "adventure-suggested-actions-toggle",
    ) as HTMLButtonElement;
    expect(toggle.disabled).toBe(false);
    await fireEvent.click(toggle);
    const choice = screen.getByRole("button", {
      name: "Steady the shutter",
    }) as HTMLButtonElement;
    expect(choice.disabled).toBe(true);
    await fireEvent.click(choice);
    expect(m.submitSuggestedAction).not.toHaveBeenCalled();

    const retry = screen.getByRole("button", { name: "Try to take control" });
    await fireEvent.click(retry);
    expect(m.tryTakeControl).toHaveBeenCalledOnce();
    expect(m.submitSuggestedAction).not.toHaveBeenCalled();
  });

  it("explains the wait, blocks double clicks, then reports a live holder", async () => {
    const m = manager("ready");
    m.readOnly = true;
    m.session = { status: "active" };
    let finish!: (value: boolean) => void;
    m.tryTakeControl = vi.fn(
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    render(AdventureComposer, { props: { manager: m } });

    await fireEvent.click(
      screen.getByRole("button", { name: "Try to take control" }),
    );
    expect(screen.getByTestId("control-retry-waiting").textContent).toContain(
      "This may take around 11 seconds.",
    );
    const busy = screen.getByRole("button", { name: "Checking…" });
    expect(busy.hasAttribute("disabled")).toBe(true);
    await fireEvent.click(busy);
    expect(m.tryTakeControl).toHaveBeenCalledOnce();

    finish(false);
    expect(await screen.findByText(/still in use elsewhere/)).toBeTruthy();
    expect(screen.queryByTestId("control-retry-waiting")).toBeNull();
  });

  it.each(["awaiting-roll", "ready-to-resolve"] as const)(
    "hides competing action controls while a roll is %s",
    async (phase) => {
      const m = manager(phase);
      m.suggestedActions = ["Hold the sea wall"];
      m.setComposerMode = vi.fn();
      render(AdventureComposer, { props: { manager: m } });

      expect(screen.getByTestId("adventure-suggested-actions").className).toBe(
        "hidden",
      );
      expect(screen.getByTestId("adventure-free-action").className).toBe(
        "flex min-w-0 items-end gap-2",
      );
      expect(
        screen.getByTestId("adventure-free-action-controls").className,
      ).toBe("hidden");
      expect(
        screen.getByTestId("adventure-composer-mode-bar").className,
      ).not.toBe("hidden");
      await fireEvent.click(screen.getByTestId("adventure-mode-ooc"));
      expect(m.setComposerMode).toHaveBeenCalledWith("ooc");
    },
  );

  it("keeps phone trigger and desktop chip mounted in DOM once generating starts", async () => {
    const m = manager("ready");
    m.suggestedActions = ["Search the wreckage"];
    const { rerender, unmount } = render(AdventureComposer, {
      props: { manager: m, phone: true },
    });

    const generating = manager("generating");
    generating.suggestedActions = ["Search the wreckage"];
    m.submitSuggestedAction = vi.fn(() => {
      void rerender({ manager: generating, phone: true });
    });

    const toggle = screen.getByTestId("adventure-suggested-actions-toggle");
    await fireEvent.click(toggle);
    await fireEvent.click(
      screen.getByRole("button", { name: "Search the wreckage" }),
    );

    // The trigger must stay mounted in the DOM (merely hidden), not torn out.
    expect(document.body.contains(toggle)).toBe(true);
    expect(screen.getByTestId("adventure-suggested-actions").className).toBe(
      "hidden",
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Cancel" }),
      ),
    );
    unmount();

    const desktopReady = manager("ready");
    desktopReady.suggestedActions = ["Search the wreckage"];
    const desktop = render(AdventureComposer, {
      props: { manager: desktopReady, suggestionChips: true },
    });
    const chipButton = screen.getByRole("button", {
      name: "Search the wreckage",
    });
    chipButton.focus();
    expect(document.activeElement).toBe(chipButton);

    await desktop.rerender({
      manager: { ...generating },
      suggestionChips: true,
    });
    expect(document.body.contains(chipButton)).toBe(true);
  });
});

it("offers retry for an incomplete opening and invokes the existing manager", async () => {
  const m = manager("ready");
  m.session = { turns: [], pendingRoll: null };
  m.errorMessage = "Unable to load world context. Please retry.";
  m.retryOpening = vi.fn(async () => {});
  render(AdventureComposer, { props: { manager: m } });
  await fireEvent.click(screen.getByRole("button", { name: "Retry opening" }));
  expect(m.retryOpening).toHaveBeenCalledOnce();
});

it("keeps an opening retry unavailable in read-only play", () => {
  const m = manager("ready");
  m.session = { turns: [], pendingRoll: null };
  m.readOnly = true;
  m.errorMessage = "Unable to load world context. Please retry.";
  render(AdventureComposer, { props: { manager: m } });
  expect(screen.queryByRole("button", { name: "Retry opening" })).toBeNull();
});

it("offers opening recovery after reload even without a stored error", () => {
  const m = manager("ready");
  m.session = { turns: [], pendingRoll: null };
  m.retryOpening = vi.fn(async () => {});
  render(AdventureComposer, { props: { manager: m } });
  expect(
    (screen.getByRole("button", { name: "Retry opening" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  expect(
    (screen.getByRole("button", { name: "Submit action" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

describe("AdventureComposer layout and chips", () => {
  it("keeps the input column bounded and lets suggestions use wide screens", () => {
    const m = manager("ready");
    m.suggestedActions = ["Ask the innkeeper"];
    render(AdventureComposer, { props: { manager: m } });
    const extras = screen.getByTestId("adventure-dock-extras");
    const form = screen.getByTestId("adventure-free-action").closest("form")!;
    expect(extras.className).toContain("max-w-none");
    expect(extras.className).toContain("mx-auto");
    expect(form.className).toContain("max-w-3xl");
    expect(form.className).toContain("mx-auto");
  });

  it("allows suggestion chips to expand on wide screens while keeping the input bounded", () => {
    const m = manager("ready");
    m.suggestedActions = ["Ask the innkeeper"];
    render(AdventureComposer, { props: { manager: m, suggestionChips: true } });
    const extras = screen.getByTestId("adventure-dock-extras");
    expect(extras.className).toContain("max-w-none");
    expect(extras.className).toContain("mx-auto");
    expect(extras.className).not.toContain("max-w-6xl");
    expect(
      screen.getByRole("button", { name: "Ask the innkeeper" }).className,
    ).toContain("xl:flex-1");
    expect(
      screen.getByTestId("adventure-free-action").closest("form")!.className,
    ).toContain("max-w-3xl");
  });

  describe("suggestion chips", () => {
    it("shows every suggestion as a visible chip, not a collapsed list", async () => {
      const m = manager("ready");
      m.suggestedActions = ["Search the wreckage", "Call out to the ferryman"];
      render(AdventureComposer, {
        props: { manager: m, suggestionChips: true },
      });
      const group = screen.getByTestId("adventure-suggested-actions");
      expect(group.tagName).toBe("DIV");
      expect(group.querySelector("summary")).toBeNull();
      expect(group.className).not.toContain("hidden");
      await fireEvent.click(
        screen.getByRole("button", { name: "Call out to the ferryman" }),
      );
      expect(m.submitSuggestedAction).toHaveBeenCalledWith(
        "Call out to the ferryman",
      );
    });

    it("keeps the compact pill trigger on phones and for the default", () => {
      const m = manager("ready");
      m.suggestedActions = ["Search the wreckage"];
      render(AdventureComposer, { props: { manager: m, phone: true } });
      const group = screen.getByTestId("adventure-suggested-actions");
      expect(group.tagName).toBe("DIV");
      expect(group.querySelector("details")).toBeNull();
      const toggle = screen.getByTestId("adventure-suggested-actions-toggle");
      expect(toggle.textContent).toContain("1 suggested action");
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
    });

    it("disables chips when read-only and hides them while a roll is pending", () => {
      const readOnly = manager("ready");
      readOnly.readOnly = true;
      readOnly.suggestedActions = ["Search the wreckage"];
      const { unmount } = render(AdventureComposer, {
        props: { manager: readOnly, suggestionChips: true },
      });
      expect(
        (
          screen.getByRole("button", {
            name: "Search the wreckage",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      unmount();

      const rolling = manager("awaiting-roll");
      rolling.suggestedActions = ["Search the wreckage"];
      render(AdventureComposer, {
        props: { manager: rolling, suggestionChips: true },
      });
      expect(screen.getByTestId("adventure-suggested-actions").className).toBe(
        "hidden",
      );
    });

    it("lets the player collapse and re-expand suggestion chips", async () => {
      const m = manager("ready");
      m.suggestedActions = ["Search the wreckage", "Call out to the ferryman"];
      render(AdventureComposer, {
        props: { manager: m, suggestionChips: true },
      });

      const toggle = screen.getByTestId("adventure-suggested-actions-toggle");
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(
        screen.getByRole("button", { name: "Search the wreckage" }),
      ).toBeTruthy();

      await fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(
        screen.queryByRole("button", { name: "Search the wreckage" }),
      ).toBeNull();

      await fireEvent.click(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(
        screen.getByRole("button", { name: "Search the wreckage" }),
      ).toBeTruthy();
    });
  });

  describe("package-unavailable", () => {
    function unavailable(otherVersionAvailable: boolean | null) {
      const m = manager("ready");
      m.phase = "package-unavailable";
      m.readOnly = true;
      m.session = { status: "active", turns: [{}] };
      m.packageUnavailable = { otherVersionAvailable };
      m.retryPackageCheck = vi.fn(async () => false);
      m.tryTakeControl = vi.fn();
      m.close = vi.fn();
      return m;
    }

    it("shows the copy, disables the composer and offers Retry and Leave", async () => {
      const m = unavailable(false);
      render(AdventureComposer, { props: { manager: m } });
      expect(screen.getByText(/package isn't in this Vault/)).toBeTruthy();
      expect(
        (screen.getByLabelText("What do you do?") as HTMLTextAreaElement)
          .disabled,
      ).toBe(true);
      expect(
        screen.queryByRole("button", { name: "Try to take control" }),
      ).toBeNull();
      expect(screen.queryByTestId("package-other-version")).toBeNull();

      await fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(m.retryPackageCheck).toHaveBeenCalledOnce();
      await waitFor(() =>
        expect(screen.getByText(/still unavailable/)).toBeTruthy(),
      );
      await fireEvent.click(
        screen.getByRole("button", { name: "Leave session" }),
      );
      expect(m.close).toHaveBeenCalledOnce();
    });

    it("does not hide the alternate-version notice when the check is inconclusive", async () => {
      const m = unavailable(null);
      render(AdventureComposer, { props: { manager: m } });
      expect(screen.getByTestId("package-other-version").textContent).toMatch(
        /may be in this Vault/,
      );
    });

    it("shows the other-version line only when flagged", () => {
      render(AdventureComposer, { props: { manager: unavailable(true) } });
      expect(screen.getByTestId("package-other-version")).toBeTruthy();
    });
  });

  describe("inline AI recovery", () => {
    function makePorts(
      overrides: {
        aiDisabled?: boolean;
        apiKey?: string | null;
        connectionMode?: "system-proxy" | "custom-key";
        online?: boolean;
      } = {},
    ): AdventureRecoveryPorts {
      const policy = {
        aiDisabled: overrides.aiDisabled ?? false,
        toggleAiDisabled: vi.fn((enabled: boolean) => {
          policy.aiDisabled = enabled;
        }),
      };
      let apiKey = overrides.apiKey ?? null;
      let connectionMode = overrides.connectionMode ?? "system-proxy";
      return {
        policy,
        settings: {
          get apiKey() {
            return apiKey;
          },
          get effectiveApiKey() {
            return apiKey;
          },
          get connectionMode() {
            return connectionMode;
          },
          setKey: vi.fn(async (key: string) => {
            apiKey = key;
            connectionMode = "custom-key";
          }),
          clearKey: vi.fn(async () => {
            apiKey = null;
            connectionMode = "system-proxy";
          }),
        },
        isOnline: () => overrides.online ?? true,
      };
    }

    it("renders ai-disabled recovery and enables AI without clearing the draft", async () => {
      const m = manager("ready");
      m.phase = "error";
      m.session = { turns: [{}], pendingRoll: null };
      m.errorMessage = "AI disabled";
      const ports = makePorts({ aiDisabled: true });
      render(AdventureComposer, {
        props: { manager: m, recoveryPorts: ports },
      });

      expect(screen.getByTestId("adventure-recovery").textContent).toContain(
        "AI is turned off",
      );
      await fireEvent.click(screen.getByTestId("adventure-recovery-enable-ai"));
      expect(ports.policy.toggleAiDisabled).toHaveBeenCalledWith(false);
      expect(m.errorMessage).toBeNull();
      expect(m.phase).toBe("ready");
      expect(m.draft).toBe("Cross the flooded causeway");
    });

    it("renders credentials recovery with inline API key validation, error handling, and save", async () => {
      const m = manager("ready");
      m.phase = "error";
      m.session = { turns: [{}], pendingRoll: null };
      m.errorMessage = "401 unauthorized";
      const ports = makePorts();
      render(AdventureComposer, {
        props: { manager: m, recoveryPorts: ports },
      });

      const keyInput = screen.getByTestId(
        "adventure-recovery-api-key-input",
      ) as HTMLInputElement;
      const form = keyInput.closest("form")!;

      // Blank submission validates locally.
      await fireEvent.submit(form);
      expect(screen.getByText("Enter a valid API key.")).toBeTruthy();
      expect(ports.settings.setKey).not.toHaveBeenCalled();

      // Failing persistence displays safe error and stops saving spinner.
      vi.mocked(ports.settings.setKey).mockRejectedValueOnce(new Error("idb"));
      await fireEvent.input(keyInput, { target: { value: "sk-valid-key" } });
      await fireEvent.click(screen.getByTestId("adventure-recovery-save-key"));
      await waitFor(() =>
        expect(
          screen.getByText(
            "Couldn't save your API key on this device. Try again.",
          ),
        ).toBeTruthy(),
      );

      await fireEvent.click(screen.getByTestId("adventure-recovery-save-key"));
      await waitFor(() => expect(m.errorMessage).toBeNull());
      expect(ports.settings.setKey).toHaveBeenCalledWith("sk-valid-key");
      expect(m.phase).toBe("ready");
    });

    it("offers Use free shared AI on rate-limit when a personal key exists", async () => {
      const m = manager("ready");
      m.phase = "error";
      m.errorMessage = "429 rate limit";
      const ports = makePorts({
        apiKey: "sk-personal",
        connectionMode: "custom-key",
      });
      render(AdventureComposer, {
        props: { manager: m, recoveryPorts: ports },
      });

      await fireEvent.click(
        screen.getByTestId("adventure-recovery-use-shared-ai"),
      );
      await waitFor(() => expect(m.errorMessage).toBeNull());
      expect(ports.settings.clearKey).toHaveBeenCalledOnce();
    });

    it("renders offline recovery and retries the drafted action", async () => {
      const m = manager("ready");
      m.phase = "offline";
      render(AdventureComposer, {
        props: { manager: m, recoveryPorts: makePorts() },
      });

      expect(screen.getByTestId("adventure-recovery").textContent).toContain(
        "You are offline",
      );
      await fireEvent.click(screen.getByTestId("adventure-recovery-retry"));
      expect(m.submitAction).toHaveBeenCalledWith("Cross the flooded causeway");
    });

    it("reloads the latest story on revision-conflict while preserving drafts and composer mode", async () => {
      const m = manager("ready");
      m.phase = "error";
      m.errorMessage = "revision-conflict";
      m.oocDraft = "Unsent OOC";
      m.composerMode = "ooc";
      m.setComposerMode = vi.fn();
      m.session = { vaultId: "vault-1", id: "session-1", turns: [{}] };
      m.close = vi.fn(async () => {
        m.draft = "";
        m.oocDraft = "";
      });
      m.open = vi.fn(async () => {});
      render(AdventureComposer, {
        props: { manager: m, recoveryPorts: makePorts() },
      });

      await fireEvent.click(screen.getByTestId("adventure-recovery-reload"));
      await waitFor(() =>
        expect(m.open).toHaveBeenCalledWith("vault-1", "session-1"),
      );
      expect(m.draft).toBe("Cross the flooded causeway");
      expect(m.oocDraft).toBe("Unsent OOC");
      expect(m.setComposerMode).toHaveBeenCalledWith("ooc");
    });

    it("renders inline OOC recovery when only oocErrorMessage is set, and avoids duplicate key forms when both fail", () => {
      const oocOnly = manager("ready");
      oocOnly.oocErrorMessage = "429 rate limit";
      const first = render(AdventureComposer, {
        props: { manager: oocOnly, recoveryPorts: makePorts() },
      });
      const oocRoot = screen.getByTestId("adventure-ooc-error");
      expect(oocRoot.textContent).toContain("Rate limit reached");
      expect(screen.getByTestId("adventure-ooc-recovery-retry")).toBeTruthy();
      first.unmount();

      const both = manager("ready");
      both.phase = "error";
      both.errorMessage = "401 unauthorized";
      both.oocErrorMessage = "OOC request failed";
      render(AdventureComposer, {
        props: { manager: both, recoveryPorts: makePorts() },
      });
      expect(
        screen.getAllByTestId("adventure-recovery-api-key-input"),
      ).toHaveLength(1);
      expect(screen.queryByTestId("adventure-ooc-recovery-retry")).toBeNull();
      expect(screen.getByTestId("adventure-ooc-error").textContent).toContain(
        "OOC request failed",
      );
    });

    it("suppresses mutating actions when readOnly and hides recovery on package-unavailable", () => {
      const readOnly = manager("ready");
      readOnly.readOnly = true;
      readOnly.phase = "error";
      readOnly.session = { status: "active", turns: [{}] };
      readOnly.errorMessage = "401 unauthorized";
      const first = render(AdventureComposer, {
        props: { manager: readOnly, recoveryPorts: makePorts() },
      });
      expect(screen.getByTestId("adventure-recovery")).toBeTruthy();
      expect(
        screen.queryByTestId("adventure-recovery-api-key-input"),
      ).toBeNull();
      expect(screen.queryByTestId("adventure-recovery-retry")).toBeNull();
      expect(
        screen.getByRole("button", { name: "Try to take control" }),
      ).toBeTruthy();
      first.unmount();

      const pkg = manager("ready");
      pkg.phase = "package-unavailable";
      pkg.readOnly = true;
      pkg.session = { status: "active", turns: [{}] };
      pkg.packageUnavailable = { otherVersionAvailable: false };
      pkg.errorMessage = "401 unauthorized";
      pkg.oocErrorMessage = "429 rate limit";
      render(AdventureComposer, {
        props: { manager: pkg, recoveryPorts: makePorts() },
      });
      expect(screen.queryByTestId("adventure-recovery")).toBeNull();
      expect(screen.queryByTestId("adventure-ooc-error")).toBeNull();
      expect(screen.getByText(/package isn't in this Vault/)).toBeTruthy();
    });
  });

  it("cancels the whole start while the opening is being written", async () => {
    const starting = manager("generating");
    starting.starting = true;
    starting.cancelStart = vi.fn();
    const { unmount } = render(AdventureComposer, {
      props: { manager: starting },
    });
    await fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(starting.cancelStart).toHaveBeenCalledOnce();
    expect(starting.cancel).not.toHaveBeenCalled();
    unmount();

    const turn = manager("generating");
    turn.starting = false;
    turn.cancelStart = vi.fn();
    render(AdventureComposer, { props: { manager: turn } });
    await fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(turn.cancel).toHaveBeenCalledOnce();
    expect(turn.cancelStart).not.toHaveBeenCalled();
  });
});

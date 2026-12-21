/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const timelineStoreMock = vi.hoisted(() => ({
  isLoading: false,
  filteredCalendarEntries: [] as unknown[],
  hasActiveFilters: false,
  activeYear: 1024,
  activeMonth: 3,
  viewMode: "calendar" as "calendar" | "agenda" | "vertical" | "horizontal",
  calendarMonthView: { title: "Month 3, 1024", days: [] },
  agendaSections: [],
  init: vi.fn(),
  clearFilters: vi.fn(),
  previousMonth: vi.fn(),
  nextMonth: vi.fn(),
}));

const modalUIStoreMock = vi.hoisted(() => ({
  openGeneratorWorkflow: vi.fn(),
  openZenMode: vi.fn(),
}));

const sessionModeStoreMock = vi.hoisted(() => ({
  isGuestMode: false,
}));

vi.mock("#lib/stores/timeline.svelte.js", () => ({
  timelineStore: timelineStoreMock,
}));

vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: { init: vi.fn() },
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    selectedEntityId: null,
    entities: {},
    updateEntity: vi.fn(),
  },
}));

vi.mock("#lib/stores/calendar.svelte.js", () => ({
  calendarStore: { init: vi.fn(() => Promise.resolve()) },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: modalUIStoreMock,
}));

vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: { rightSidebarWidth: 360 },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: sessionModeStoreMock,
}));

vi.mock("#lib/components/timeline/TimelineFilterBar.svelte", () => ({
  default: function TimelineFilterBarMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/TimelineLayoutToggle.svelte", () => ({
  default: function TimelineLayoutToggleMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/CalendarMonthView.svelte", () => ({
  default: function CalendarMonthViewMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/CalendarAgendaView.svelte", () => ({
  default: function CalendarAgendaViewMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/VerticalTimeline.svelte", () => ({
  default: function VerticalTimelineMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/HorizontalTimeline.svelte", () => ({
  default: function HorizontalTimelineMock() {
    return {};
  },
}));

vi.mock("#lib/components/timeline/YearWheelPicker.svelte", () => ({
  default: function YearWheelPickerMock() {
    return {};
  },
}));

import TimelinePage from "./+page.svelte";

describe("timeline/+page", () => {
  beforeEach(() => {
    timelineStoreMock.isLoading = false;
    timelineStoreMock.filteredCalendarEntries = [];
    timelineStoreMock.hasActiveFilters = false;
    timelineStoreMock.activeYear = 1024;
    timelineStoreMock.activeMonth = 3;
    timelineStoreMock.clearFilters.mockClear();
    modalUIStoreMock.openGeneratorWorkflow.mockClear();
    sessionModeStoreMock.isGuestMode = false;
  });

  it("renders EmptyState with a working 'Create dated event' action when no events exist", async () => {
    render(TimelinePage);

    expect(screen.getByText("No dated events yet")).toBeTruthy();
    const cta = screen.getByTestId("timeline-empty-cta");
    expect(cta.textContent?.trim()).toBe("Create dated event");

    await fireEvent.click(cta);
    expect(modalUIStoreMock.openGeneratorWorkflow).toHaveBeenCalledWith(
      "event",
      { year: 1024, month: 3, day: 1 },
    );
  });

  it("renders EmptyState with 'Clear filters' primary action and 'Create dated event' secondary action when filters hide all events", async () => {
    timelineStoreMock.hasActiveFilters = true;

    render(TimelinePage);

    expect(screen.getByText("No matching events")).toBeTruthy();
    const primaryCta = screen.getByTestId("timeline-empty-cta");
    expect(primaryCta.textContent?.trim()).toBe("Clear filters");

    await fireEvent.click(primaryCta);
    expect(timelineStoreMock.clearFilters).toHaveBeenCalledTimes(1);

    const secondaryCta = screen.getByTestId("empty-state-secondary-cta");
    expect(secondaryCta.textContent?.trim()).toBe("Create dated event");

    await fireEvent.click(secondaryCta);
    expect(modalUIStoreMock.openGeneratorWorkflow).toHaveBeenCalledWith(
      "event",
      { year: 1024, month: 3, day: 1 },
    );
  });

  it("does not render EmptyState while loading or when events are present", () => {
    timelineStoreMock.isLoading = true;
    const { unmount } = render(TimelinePage);
    expect(screen.queryByTestId("timeline-empty-cta")).toBeNull();
    unmount();

    timelineStoreMock.isLoading = false;
    timelineStoreMock.filteredCalendarEntries = [{ entityId: "evt-1" }];
    render(TimelinePage);
    expect(screen.queryByTestId("timeline-empty-cta")).toBeNull();
  });

  it("announces whether the year picker dialog is open", async () => {
    timelineStoreMock.filteredCalendarEntries = [{ entityId: "evt-1" }];
    render(TimelinePage);

    const trigger = screen.getByRole("button", { name: "Month 3, 1024" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    await fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("omits the create CTA in guest mode while keeping Clear filters when filtered", async () => {
    sessionModeStoreMock.isGuestMode = true;
    const { unmount } = render(TimelinePage);

    expect(screen.getByText("No dated events yet")).toBeTruthy();
    expect(screen.queryByTestId("timeline-empty-cta")).toBeNull();
    expect(screen.queryByTestId("empty-state-secondary-cta")).toBeNull();
    unmount();

    timelineStoreMock.hasActiveFilters = true;
    render(TimelinePage);

    expect(screen.getByText("No matching events")).toBeTruthy();
    const clearCta = screen.getByTestId("timeline-empty-cta");
    expect(clearCta.textContent?.trim()).toBe("Clear filters");
    expect(screen.queryByTestId("empty-state-secondary-cta")).toBeNull();

    await fireEvent.click(clearCta);
    expect(timelineStoreMock.clearFilters).toHaveBeenCalledTimes(1);
  });
});

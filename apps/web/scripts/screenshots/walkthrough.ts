/**
 * Scripted task walkthrough for the #5424 navigation baseline (#5431).
 *
 * Each task from docs/ia/navigation-baseline.md is described as the steps a
 * user takes in today's product, per form factor, and what proves it worked.
 * The runner counts taps and records the evidence; it never fixes a path that
 * is missing, because a missing path is exactly what the baseline records.
 *
 * Pure (no Playwright, no DOM).
 */

export const FORM_FACTORS = { phone: 360, desktop: 1440 } as const;
export type FormFactor = keyof typeof FORM_FACTORS;

/** How a step finds its control. */
export type Target =
  | { testId: string }
  | { label: string }
  | { text: string }
  | { role: "button" | "link"; name: string; within?: string };

export type Step =
  /** A tap or click. Counts as one. */
  | { tap: Target; note?: string }
  /** Typing into the focused field. Counts as one step, as agreed in #5430. */
  | { type: string };

/** What must be true after the last step for the task to count as done. */
export type Success =
  | { url: RegExp }
  | { visibleTestId: string }
  | { dialogName: RegExp }
  /** Text visible anywhere on the page (for panels that are not a dialog). */
  | { text: RegExp }
  | { entitySelected: true }
  /** Any one of these, for a task that ends differently per mode. */
  | { anyOf: readonly Success[] };

export interface Task {
  id: string;
  title: string;
  /** The view the user starts on (a path), as in the paper test. */
  start: string;
  steps: Record<FormFactor, readonly Step[]>;
  success: Success;
}

const utilities: Step = { tap: { testId: "activity-bar-utilities" } };
const tap = (testId: string): Step => ({ tap: { testId } });
// Phones: the four activity slots, and the World switcher on World views (#5458).
const prepare = tap("phone-bar-prepare");
const play = tap("phone-bar-play");
const switcher = (id: string): Step => tap(`world-switcher-${id}`);
const bar = (id: string): Step => ({ tap: { testId: `activity-bar-${id}` } });

export const TASKS: readonly Task[] = [
  {
    id: "T1",
    title: "Find an entity",
    start: "/table",
    steps: {
      phone: [
        { tap: { testId: "mobile-search-button" } },
        { type: "Mira" },
        { tap: { text: "mira-vale.md" }, note: "the search result" },
      ],
      desktop: [
        { tap: { testId: "search-input" } },
        { type: "Mira" },
        { tap: { text: "mira-vale.md" }, note: "the search result" },
      ],
    },
    success: { entitySelected: true },
  },
  {
    id: "T2",
    title: "Create an entity",
    start: "/table",
    steps: {
      // Create sits in the header at every width (#5454).
      phone: [{ tap: { testId: "header-create-button" } }],
      desktop: [{ tap: { testId: "header-create-button" } }],
    },
    success: { dialogName: /create|new/i },
  },
  {
    id: "T3a",
    title: "Prepare content: generator",
    start: "/table",
    steps: {
      phone: [prepare, tap("prepare-generators")],
      desktop: [bar("generators")],
    },
    success: { dialogName: /generat/i },
  },
  {
    id: "T3b",
    title: "Prepare content: random table",
    start: "/table",
    steps: {
      phone: [
        prepare,
        tap("prepare-tables"),
        { tap: { testId: "table-list-item" }, note: "open the seeded table" },
      ],
      desktop: [
        bar("random"),
        { tap: { testId: "table-list-item" }, note: "open the seeded table" },
      ],
    },
    success: { visibleTestId: "table-use-view" },
  },
  {
    id: "T4",
    title: "Open a map or the VTT",
    start: "/table",
    steps: { phone: [switcher("map")], desktop: [bar("map")] },
    success: { url: /\/map$/ },
  },
  {
    id: "T5",
    title: "Start or resume solo play",
    start: "/table",
    steps: {
      phone: [play],
      desktop: [bar("adventure")],
    },
    success: { visibleTestId: "play-workspace" },
  },
  {
    id: "T6",
    title: "Start or resume AI GM play",
    start: "/table",
    steps: {
      phone: [play, { tap: { testId: "play-adventure-mode" } }],
      desktop: [bar("adventure"), { tap: { testId: "play-adventure-mode" } }],
    },
    // With AI off the task ends on the reason Play gives.
    success: {
      anyOf: [
        { url: /\/adventure/ },
        { text: /off because ai is disabled\. solo sessions still work/i },
      ],
    },
  },
  {
    id: "T7",
    title: "Ask Cif for help",
    start: "/table",
    steps: {
      // Cif is in Utilities on a phone (#5459).
      phone: [utilities, { tap: { testId: "utility-cif" } }],
      desktop: [{ tap: { testId: "help-assistant-button" } }],
    },
    // With AI off the task ends on the reason Utilities gives.
    success: { text: /codex guide|off because ai is disabled/i },
  },
  {
    id: "T8",
    title: "Ask the Lore Oracle a question",
    start: "/table",
    steps: { phone: [switcher("oracle")], desktop: [bar("oracle")] },
    success: { visibleTestId: "oracle-sidebar-panel" },
  },
  {
    id: "T9",
    title: "Find Settings",
    start: "/table",
    steps: {
      phone: [utilities, { tap: { testId: "utility-settings" } }],
      desktop: [{ tap: { testId: "settings-button" } }],
    },
    success: { text: /active archive/i },
  },
  {
    id: "T10",
    title: "Roll dice",
    start: "/table",
    steps: {
      // A GM rolls from Play at every width (#5456, #5458).
      phone: [play, { tap: { testId: "play-die-20" } }],
      desktop: [bar("adventure"), { tap: { testId: "play-die-20" } }],
    },
    success: { text: /^\s*d20 → \d+/ },
  },
];

export function tapCount(steps: readonly Step[]): number {
  return steps.length;
}

export type Outcome = "done" | "not-done" | "step-failed";

export interface WalkthroughResult {
  task: string;
  formFactor: FormFactor;
  width: number;
  aiOff: boolean;
  taps: number;
  outcome: Outcome;
  /** Index of the first step that could not be performed, if any. */
  failedStep?: number;
  /** What the runner saw: the URL, the open dialog name, or the error. */
  evidence: string;
}

/** Looks a task up by id. Throws on an unknown id so a typo cannot silently skip a task. */
export function taskById(id: string): Task {
  const task = TASKS.find((t) => t.id === id);
  if (!task) {
    throw new Error(
      `Unknown task: ${id}. Allowed: ${TASKS.map((t) => t.id).join(", ")}`,
    );
  }
  return task;
}

export function renderWalkthrough(
  results: readonly WalkthroughResult[],
): string {
  const rows = results.map((r) => {
    const title = taskById(r.task).title;
    const taps =
      r.outcome === "step-failed" ? `${r.taps} (stopped)` : String(r.taps);
    return `| ${r.task} ${title} | ${r.formFactor} | ${r.aiOff ? "off" : "on"} | ${taps} | ${r.outcome} | ${r.evidence.replace(/\|/g, "/")} |`;
  });
  return [
    "| Task | Form | AI | Taps | Outcome | Evidence |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
}

import { describe, expect, it } from "vitest";
import { QIRRU_CORRECTED, QIRRU_ORIGINAL } from "./alien-race-prose.fixtures";
import {
  generateAlienRaceStaged,
  type AlienRaceStagedStats,
} from "./alien-race-staged";
import {
  BIOLOGY_SECTIONS,
  PLAY_SECTIONS,
  SOCIETY_SECTIONS,
} from "./alien-race-staged-prompts";
import type { StagedProgressStep } from "./staged-progress";

function sectionsOf(draft: { content: string; lore: string }) {
  const out: Record<string, string> = {};
  for (const chunk of `${draft.content}\n${draft.lore}`
    .split(/^## /m)
    .slice(1)) {
    const newline = chunk.indexOf("\n");
    out[chunk.slice(0, newline).trim()] = chunk.slice(newline + 1).trim();
  }
  return out;
}

const CLEAN = sectionsOf(QIRRU_CORRECTED);
const HEDGED = sectionsOf(QIRRU_ORIGINAL);
const pick = (all: Record<string, string>, names: readonly string[]) =>
  Object.fromEntries(names.map((n) => [n, all[n]]));

const CUES = [
  "chitinous-exoskeleton",
  "six-limbs",
  "four-forward-manipulator-arms",
  "two-rear-swimming-paddles",
  "flank-gill-combs-beneath-plates",
  "ocean-world-reefs",
];

function biologyReply(all = CLEAN, title = "Qirru") {
  return JSON.stringify({
    title,
    summary: "Qirru pass unfinished questions between generations.",
    sections: pick(all, BIOLOGY_SECTIONS),
    visualCues: CUES,
  });
}
const societyReply = (all = CLEAN) =>
  JSON.stringify({ sections: pick(all, SOCIETY_SECTIONS) });
const playReply = (all = CLEAN) =>
  JSON.stringify({
    labels: ["ocean-world", "post-collapse-salvage"],
    connections: [],
    sections: pick(all, PLAY_SECTIONS),
  });
const NO_ISSUES = JSON.stringify({ issues: [] });

/** A stub model that answers from a queue and records every message. */
function scripted(replies: Array<string | (() => string)>) {
  const messages: string[] = [];
  return {
    messages,
    complete: async (_system: string, message: string) => {
      messages.push(message);
      const next = replies.shift();
      if (next === undefined) throw new Error("unexpected model call");
      return typeof next === "function" ? next() : next;
    },
  };
}

async function run(
  replies: Array<string | (() => string)>,
  extra: { signal?: AbortSignal; avoidNames?: string[] } = {},
) {
  const model = scripted(replies);
  let stats: AlienRaceStagedStats | undefined;
  let steps: StagedProgressStep[] = [];
  const output = await generateAlienRaceStaged(
    { genre: "Space Opera", avoidNames: extra.avoidNames },
    {
      complete: model.complete,
      signal: extra.signal,
      onStats: (s) => (stats = s),
      onProgress: (s) => (steps = s),
    },
  );
  return { output, stats: stats!, steps, messages: model.messages };
}

describe("generateAlienRaceStaged", () => {
  it("writes the species in three stages and a review, with no repair when clean", async () => {
    const { output, stats, steps, messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      NO_ISSUES,
    ]);
    expect(output?.title).toBe("Qirru");
    expect(output?.content).toContain("## Culture & Social Structure");
    expect(output?.lore).toContain("Tsi'ahlo");
    expect(output?.labels).toEqual([
      "alien-race",
      "ocean-world",
      "post-collapse-salvage",
    ]);
    expect(output?.visualCues).toEqual(CUES);
    expect(stats).toMatchObject({
      outcome: "staged",
      aiCalls: 4,
      coherenceRepaired: false,
      remainingFindings: [],
    });
    expect(steps.map((s) => s.status)).toEqual([
      "done",
      "done",
      "done",
      "done",
    ]);
    expect(messages).toHaveLength(4);
  });

  it("gives later stages the earlier sections as fixed facts", async () => {
    const { messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      NO_ISSUES,
    ]);
    const overview = CLEAN.Overview!.slice(0, 60);
    expect(messages[0]).not.toContain(overview);
    expect(messages[1]).toContain(overview);
    expect(messages[2]).toContain(CLEAN["Technology"]!.slice(0, 60));
    expect(messages[2]).toContain("Name: Qirru");
  });

  it("retries stage 3 when Adventure Hooks has fewer than three list items", async () => {
    const oneHook = {
      ...CLEAN,
      "Adventure Hooks": `${"A sufficiently developed hook premise. ".repeat(12)}\n- One hook`,
    };
    const { output, messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(oneHook),
      playReply(),
      NO_ISSUES,
    ]);
    expect(messages[3]).toContain("at least three list items");
    expect(
      sectionsOf(output!)["Adventure Hooks"].match(/^[-*+]\s/gm),
    ).toHaveLength(4);
  });

  it("does not count list-shaped lines inside fenced code as hooks", async () => {
    const oneHookWithCode = {
      ...CLEAN,
      "Adventure Hooks": `${"A sufficiently developed hook premise. ".repeat(12)}\n- One hook\n\n\`\`\`text\n- Example one\n- Example two\n\`\`\``,
    };
    const { output, messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(oneHookWithCode),
      playReply(),
      NO_ISSUES,
    ]);
    expect(messages[3]).toContain("at least three list items");
    expect(
      sectionsOf(output!)["Adventure Hooks"].match(/^[-*+]\s/gm),
    ).toHaveLength(4);
  });

  it("drops an Adventure Hooks repair whose fenced code supplies fake list items", async () => {
    const originalHooks = CLEAN["Adventure Hooks"]!;
    const fakeHooks = `${"A sufficiently developed hook premise. ".repeat(12)}\n- One hook\n\n\`\`\`text\n- Example one\n- Example two\n\`\`\``;
    const repair = JSON.stringify({
      sections: { "Adventure Hooks": fakeHooks },
    });
    const { output, stats } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      JSON.stringify({
        issues: [{ section: "Adventure Hooks", problem: "add hooks" }],
      }),
      repair,
      repair,
    ]);
    expect(stats.coherenceRepaired).toBe(false);
    expect(sectionsOf(output!)["Adventure Hooks"]).toBe(originalHooks);
  });

  it("repairs a hedged draft once and keeps the repair when it has fewer findings", async () => {
    const repair = JSON.stringify({
      sections: pick(CLEAN, [...SOCIETY_SECTIONS, ...PLAY_SECTIONS]),
    });
    const { output, stats, messages } = await run([
      biologyReply(CLEAN),
      societyReply(HEDGED),
      playReply(HEDGED),
      NO_ISSUES,
      repair,
    ]);
    expect(messages[3]).toMatch(/civilization|defensible|example names/);
    expect(messages[4]).toContain("Fix these problems");
    expect(stats.coherenceRepaired).toBe(true);
    expect(stats.aiCalls).toBe(5);
    expect(stats.remainingFindings).toEqual([]);
    expect(output?.lore).toContain("Tsi'ahlo");
  });

  it("passes review issues on named sections to the repair, and drops unknown sections", async () => {
    const review = JSON.stringify({
      issues: [
        {
          section: "Relations with Outsiders",
          problem: "How do they know the claim?",
        },
        { section: "Not A Section", problem: "ignored" },
      ],
    });
    const repair = JSON.stringify({
      sections: {
        "Relations with Outsiders": CLEAN["Relations with Outsiders"],
      },
    });
    const { stats, messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      review,
      repair,
    ]);
    expect(messages[4]).toContain(
      "[Relations with Outsiders] How do they know the claim?",
    );
    expect(messages[4]).not.toContain("ignored");
    expect(stats.coherenceRepaired).toBe(true);
  });

  it.each([
    ["not JSON", "not json"],
    [
      "an unknown section",
      JSON.stringify({ sections: { "Not A Section": "x" } }),
    ],
    ["an empty body", JSON.stringify({ sections: { Technology: "  " } })],
    [
      "a nonempty but too-short section",
      JSON.stringify({ sections: { Technology: "The machines sing." } }),
    ],
    [
      "a runaway section",
      JSON.stringify({ sections: { Technology: "word ".repeat(1200) } }),
    ],
    ["sections as an array", JSON.stringify({ sections: ["Technology"] })],
    ["no sections key", JSON.stringify({ fixes: {} })],
  ])("keeps the draft when the repair is %s", async (_case, reply) => {
    const { output, stats } = await run([
      biologyReply(),
      societyReply(HEDGED),
      playReply(),
      NO_ISSUES,
      reply,
      reply,
    ]);
    expect(stats.coherenceRepaired).toBe(false);
    expect(stats.remainingFindings).toContain("us-spelling");
    expect(output?.content).toContain("civilization");
  });

  it("drops a repair that adds findings", async () => {
    const worse = JSON.stringify({
      sections: {
        Overview: `${CLEAN.Overview} Their civilization and armor and honor.`,
      },
    });
    const { stats } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      JSON.stringify({ issues: [{ section: "Overview", problem: "tighten" }] }),
      worse,
    ]);
    expect(stats.coherenceRepaired).toBe(false);
    expect(stats.remainingFindings).toEqual([]);
  });

  it("still finishes when the review is unreadable", async () => {
    const { output, stats } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      "nonsense",
      "still nonsense",
    ]);
    expect(output?.title).toBe("Qirru");
    expect(stats.reviewSkipped).toBe(true);
  });

  it("retries a banned title once with the reason", async () => {
    const { output, messages } = await run(
      [
        biologyReply(CLEAN, "Zed"),
        biologyReply(),
        societyReply(),
        playReply(),
        NO_ISSUES,
      ],
      { avoidNames: ["Zed"] },
    );
    expect(messages[1]).toContain('"Zed" is a banned name');
    expect(output?.title).toBe("Qirru");
  });

  it("returns null and skips the later steps when a stage fails twice", async () => {
    const short = JSON.stringify({ sections: { Technology: "Too short." } });
    const { output, stats, steps, messages } = await run([
      biologyReply(),
      short,
      short,
    ]);
    expect(output).toBeNull();
    expect(stats).toMatchObject({
      outcome: "fell-back",
      stoppedAt: "alien-society",
    });
    expect(steps.map((s) => s.status)).toEqual([
      "done",
      "fallback",
      "skipped",
      "skipped",
    ]);
    expect(messages[2]).toContain(
      '"Culture & Social Structure" is missing or too short',
    );
  });

  it("strips a heading the model repeats inside a section body", async () => {
    const withHeading = JSON.stringify({
      sections: {
        ...pick(CLEAN, SOCIETY_SECTIONS),
        Technology: `## Technology\n${CLEAN.Technology}`,
      },
    });
    const { output } = await run([
      biologyReply(),
      withHeading,
      playReply(),
      NO_ISSUES,
    ]);
    expect(output?.content.match(/## Technology/g)).toHaveLength(1);
  });

  it("does not list the shared banned names as campaign names", async () => {
    const { messages } = await run([
      biologyReply(),
      societyReply(),
      playReply(),
      NO_ISSUES,
    ]);
    expect(messages[0]).not.toContain("campaign-specific names");
  });

  it("says why a stage gave up when showReasons is on", async () => {
    const model = scripted([biologyReply(), "nope", "nope"]);
    let steps: StagedProgressStep[] = [];
    await generateAlienRaceStaged(
      { genre: "Space Opera" },
      {
        complete: model.complete,
        showReasons: true,
        onProgress: (s) => (steps = s),
      },
    );
    expect(steps[1]).toMatchObject({
      status: "fallback",
      detail: expect.stringContaining("not a usable JSON object"),
    });
  });

  it("throws on cancellation and returns nothing partial", async () => {
    const controller = new AbortController();
    const promise = run(
      [
        biologyReply(),
        () => {
          controller.abort();
          return societyReply();
        },
      ],
      { signal: controller.signal },
    );
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });
});

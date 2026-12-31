import { isRecordFieldGmOnly } from "../reference-contract";
import type { SourceReference, Visibility } from "../schema";
import {
  escapeEntryText,
  formatFencedCodeBlock,
  formatInlineCode,
} from "./labels-and-ids";
import type {
  MaterialisedClue,
  MaterialisedEncounter,
  MaterialisedGmBriefing,
  MaterialisedScene,
} from "./types";

const esc = escapeEntryText;
const ic = formatInlineCode;
const fcb = formatFencedCodeBlock;

export type VisRec = {
  visibility?: Visibility;
  fieldVisibility?: Partial<Record<string, Visibility>>;
};

export type WorldMeta = VisRec & {
  aliases: string[];
  labels: string[];
  sourceRef?: SourceReference;
  unknownFields?: Record<string, unknown>;
};

export const isFieldGmOnly = (rec: VisRec, field: string) =>
  isRecordFieldGmOnly(rec, field);

export const optLine = (cond: unknown, fn: () => string) => (cond ? fn() : "");

export const mdKv = (label: string, val: string | undefined) =>
  val ? `**${label}:** ${esc(val)}` : "";

export const mdJoin = (parts: readonly string[]) =>
  parts.filter(Boolean).join("\n\n");

export const mdSec = (h: string, lines: readonly string[]) =>
  lines.length ? `### ${h}\n${lines.join("\n")}` : "";

export const mdUnknown = (u: Record<string, unknown> | undefined) =>
  u && Object.keys(u).length
    ? `### Preserved Unknown Fields\n${fcb(JSON.stringify(u, null, 2), "json")}`
    : "";

export function formatSourceRefLine(ref: SourceReference | undefined): string {
  if (!ref) return "";
  const p =
    ref.page === undefined
      ? ""
      : ref.pageEnd && ref.pageEnd !== ref.page
        ? `pp. ${ref.page}-${ref.pageEnd}`
        : `p. ${ref.page}`;
  return mdKv(
    "Source ref",
    [ref.section, ref.chapter, p, ref.anchor, ref.textQuote]
      .filter(Boolean)
      .join(" · ") || undefined,
  );
}

function formatCluesSection(clues: readonly MaterialisedClue[]): string {
  return mdSec(
    "Clues (GM only)",
    clues.map(
      (c) =>
        `- **${esc(c.label ?? c.id)}**${c.reveals ? ` (reveals: ${esc(c.reveals)})` : ""}: ${esc(c.text)}`,
    ),
  );
}

function formatEncountersSection(
  encs: readonly MaterialisedEncounter[],
): string {
  return encs
    .map((e) =>
      mdJoin([
        `#### ${esc(e.title ?? e.id)}`,
        e.description ? esc(e.description) : "",
        mdKv("Conditions", e.conditions?.join("; ")),
        mdKv("Opposition", e.opposition),
        mdKv("Success", e.success),
        mdKv("Fail forward", e.failForward),
        mdSec(
          "Alternative solutions",
          e.alternativeSolutions.map(
            (a) => `- **${esc(a.method)}:** ${esc(a.description)}`,
          ),
        ),
        formatSourceRefLine(e.sourceRef),
        mdUnknown(e.unknownFields),
      ]),
    )
    .join("\n\n");
}

type OneShotBrief = NonNullable<MaterialisedGmBriefing["oneShot"]>;

function fmtTurn(os: OneShotBrief): string {
  const t = os.turn;
  if (!t) return "";
  const sc = os.scenes.find((s) => s.id === t.sceneId)?.title ?? t.sceneId;
  return `### Midpoint Turn\n- ${esc(sc)}: ${esc(t.trigger)} -> ${esc(t.change)} (${esc(t.after)})`;
}

function fmtSolution(sol: OneShotBrief["solution"]): string {
  if (!sol) return "";
  return mdJoin([
    `### Solution\n${esc(sol.summary)}`,
    sol.requirements
      .map((r) => `- **${esc(r.what)}:** ${esc(r.detail)}`)
      .join("\n"),
    mdKv("Steps", sol.steps.join(" | ")),
    mdKv("Alternatives", sol.alternatives.join("; ")),
    mdKv("Mistakes", sol.mistakes.join("; ")),
  ]);
}

function fmtClock(clk: OneShotBrief["clock"]): string {
  if (!clk) return "";
  return mdJoin([
    `### Clock: ${esc(clk.name)}`,
    mdKv("Advances", clk.advances),
    clk.ticks
      .map((t, i) => `${i + 1}. **${esc(t.trigger)}:** ${esc(t.effect)}`)
      .join("\n"),
    mdKv("Slow", clk.slow),
    mdKv("Deadline", clk.deadline),
  ]);
}

const listSec = <T>(
  h: string,
  arr: readonly T[] | undefined,
  fn: (x: T) => string,
) => mdSec(h, (arr ?? []).map(fn));

function formatOneShotBriefingText(os: OneShotBrief): string {
  const { briefing: br, opening: op } = os;
  return mdJoin([
    mdKv("Objective", br.objective),
    mdKv("Central truth", br.secret),
    mdKv("Trigger", br.trigger),
    mdKv("Stakes", br.stakes),
    mdKv("Prep", br.prep),
    mdKv("Environment", br.environment),
    mdKv("First decision", op.firstDecision),
    mdKv("Ways in", op.involvement.join(" ")),
    mdKv("Epilogue hook", os.epilogueHook),
    listSec(
      "Player Q&A",
      br.questions,
      (q) => `- **${esc(q.question)}** ${esc(q.answer)}`,
    ),
    fmtTurn(os),
    listSec(
      "Threads",
      os.threads,
      (t) => `- ${esc(t.setup)} -> ${esc(t.payoff)}`,
    ),
    listSec(
      "Decisions",
      os.decisions,
      (d) => `- **${ic(d.id)}:** ${esc(d.question)}`,
    ),
    listSec(
      "Resources",
      os.resources,
      (r) => `- **${esc(r.name)}** (${r.start}): ${esc(r.whenEmpty)}`,
    ),
    listSec(
      "Theories",
      os.theories,
      (t) => `- **${esc(t.name)}** (${t.isTrue}): ${esc(t.summary)}`,
    ),
    fmtSolution(os.solution),
    fmtClock(os.clock),
    `### Time Budget\nTotal: ${os.durationMinutes} min (buffer ${os.timeBudget.bufferMinutes} min)\n${os.timeBudget.runningLate.map((l) => `- ${esc(l)}`).join("\n")}`,
  ]);
}

export function buildBriefingLoreText(b: MaterialisedGmBriefing): string {
  return mdJoin([
    b.oneShot ? formatOneShotBriefingText(b.oneShot) : "",
    mdSec(
      "Secrets",
      b.secrets.map((s) => `- **${ic(s.id)}:** ${esc(s.text)}`),
    ),
    mdSec(
      "Rumours",
      b.rumours.map((r) => `- **${ic(r.id)}** (${r.truth}): ${esc(r.text)}`),
    ),
    formatCluesSection(b.unattachedClues),
    b.unattachedEncounters.length
      ? `### Unattached Encounters\n${formatEncountersSection(b.unattachedEncounters)}`
      : "",
    mdSec(
      "Unresolved",
      b.unresolved.map((u) => `- **${ic(u.code)}:** ${esc(u.message)}`),
    ),
    mdUnknown(b.unknownFields),
  ]);
}

function buildOneShotSceneLore(
  os: NonNullable<MaterialisedScene["oneShot"]>,
): string {
  const {
    scene: s,
    openingFirstDecision,
    turn,
    resourceSpends,
    decisionsIntroduced,
  } = os;
  const mech = [
    optLine(s.shorten, () => `Shorten: ${esc(s.shorten)}`),
    optLine(s.skip, () => `Skip: ${esc(s.skip!)}`),
    optLine(
      s.whereabouts?.length,
      () => `Whereabouts: ${ic(JSON.stringify(s.whereabouts))}`,
    ),
    optLine(s.exit?.length, () => `Exit: ${ic(JSON.stringify(s.exit))}`),
    optLine(
      resourceSpends?.length,
      () =>
        `Spends: ${resourceSpends!.map((sp) => `${esc(sp.resourceName)} -${sp.amount}`).join(", ")}`,
    ),
    optLine(
      decisionsIntroduced?.length,
      () =>
        `Decisions: ${decisionsIntroduced!.map((d) => esc(d.question)).join("; ")}`,
    ),
  ].filter(Boolean);
  return mdJoin([
    mdKv("Purpose", s.purpose),
    mdKv("Situation (GM)", s.situation),
    mdKv("First decision", openingFirstDecision),
    mdKv("Approaches", s.approaches.join("; ")),
    optLine(
      turn,
      () => `**Midpoint Turn:** ${esc(turn!.trigger)} -> ${esc(turn!.change)}`,
    ),
    mdSec(
      "Mechanics",
      mech.map((l) => `- ${l}`),
    ),
  ]);
}

function readAloudQuote(sc: MaterialisedScene): string {
  if (sc.readAloud === undefined) return "";
  const raw = Array.isArray(sc.readAloud)
    ? sc.readAloud.join("\n\n")
    : sc.readAloud;
  return raw ? `> ${esc(raw).replace(/\n/g, "\n> ")}` : "";
}

export function buildSceneText(sc: MaterialisedScene): {
  content: string;
  lore: string;
} {
  const wholeHidden = sc.visibility === "gm-only";
  const content: string[] = [];
  const lore: string[] = [];
  const put = (field: string, text: string) => {
    if (text)
      (wholeHidden || isFieldGmOnly(sc, field) ? lore : content).push(text);
  };
  put("summary", sc.summary ? esc(sc.summary) : "");
  put("readAloud", readAloudQuote(sc));
  put("body", sc.body ? esc(sc.body) : "");
  put("locationId", mdKv("Setting", sc.locationName));
  const visEncs = wholeHidden
    ? []
    : sc.encounters.filter(
        (e) =>
          e.visibility === "player-visible" && !isFieldGmOnly(e, "description"),
      );
  content.push(
    mdSec(
      "Encounters",
      visEncs.map(
        (e) =>
          `- ${!isFieldGmOnly(e, "title") && e.title ? `**${esc(e.title)}:** ` : ""}${esc(e.description)}`,
      ),
    ),
  );
  lore.push(
    optLine(sc.oneShot, () => buildOneShotSceneLore(sc.oneShot!)),
    mdKv("Conditions", sc.conditions?.join("; ")),
    mdSec(
      "Branches",
      sc.branches.map(
        (b) => `- -> ${ic(b.targetSceneId)}: ${esc(b.description)}`,
      ),
    ),
    formatCluesSection(sc.clues),
    optLine(
      sc.encounters.length,
      () => `### Encounters (GM)\n${formatEncountersSection(sc.encounters)}`,
    ),
    formatSourceRefLine(sc.sourceRef),
    mdUnknown(sc.unknownFields),
  );
  return { content: mdJoin(content), lore: mdJoin(lore) };
}

function splitHiddenMeta(rec: WorldMeta, wholeHidden: boolean, lore: string[]) {
  const hideA = wholeHidden || isFieldGmOnly(rec, "aliases");
  const hideL = wholeHidden || isFieldGmOnly(rec, "labels");
  if (hideA && rec.aliases.length)
    lore.push(`**Aliases (GM only):** ${rec.aliases.map(esc).join(", ")}`);
  if (hideL && rec.labels.length)
    lore.push(`**Labels (GM only):** ${rec.labels.map(esc).join(", ")}`);
  lore.push(formatSourceRefLine(rec.sourceRef), mdUnknown(rec.unknownFields));
  return {
    aliases: hideA ? [] : [...rec.aliases],
    extraLabels: hideL ? [] : [...rec.labels],
  };
}

function parseVisPairs(
  rec: Record<string, string | undefined>,
  visSpec: string,
  extraVis: ReadonlyArray<[string, string | undefined, string?]>,
) {
  const fromSpec = visSpec
    .split(",")
    .filter(Boolean)
    .map((p) => {
      const [f, lbl] = p.split(":");
      return [f!, rec[f!], lbl] as [string, string | undefined, string?];
    });
  return [...fromSpec, ...extraVis];
}

export function splitWorldRecordText(
  rec: WorldMeta,
  visSpec: string,
  gmSpec = "",
  extraLore: readonly string[] = [],
  extraVis: ReadonlyArray<[string, string | undefined, string?]> = [],
) {
  const wholeHidden = rec.visibility === "gm-only";
  const content: string[] = [];
  const lore: string[] = [];
  const mapRec = rec as unknown as Record<string, string | undefined>;
  for (const [f, val, lbl] of parseVisPairs(mapRec, visSpec, extraVis)) {
    if (!val) continue;
    const text = lbl ? mdKv(lbl, val) : esc(val);
    (wholeHidden || isFieldGmOnly(rec, f) ? lore : content).push(text);
  }
  for (const p of gmSpec.split(",").filter(Boolean)) {
    const [f, lbl] = p.split(":");
    if (mapRec[f!]) lore.push(mdKv(lbl!, mapRec[f!]));
  }
  lore.push(...extraLore);
  const meta = splitHiddenMeta(rec, wholeHidden, lore);
  return { content: mdJoin(content), lore: mdJoin(lore), ...meta };
}

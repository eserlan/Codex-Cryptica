import { isRecordFieldGmOnly } from "../reference-contract";
import type { SourceReference, Visibility } from "../schema";
import { escapeEntryText, formatInlineCode } from "./labels-and-ids";
import {
  formatCluesSection,
  formatEvidence,
  formatGmRecords,
  formatUnresolved,
  formatWhereabouts,
  mdCertainty,
  type NameOf,
} from "./format-records";
import {
  formatSourceRefLine,
  mdJoin,
  mdKv,
  mdSec,
  mdUnknown,
  optLine,
} from "./markdown-primitives";
import type {
  MaterialisedEncounter,
  MaterialisedGmBriefing,
  MaterialisedScene,
} from "./types";

const esc = escapeEntryText;
const ic = formatInlineCode;

export type VisRec = {
  visibility?: Visibility;
  fieldVisibility?: Partial<Record<string, Visibility>>;
};

export type WorldMeta = VisRec & {
  aliases: string[];
  labels: string[];
  sourceRef?: SourceReference;
  unknownFields?: Record<string, unknown>;
  epistemicStatus?: string;
};

export const isFieldGmOnly = (rec: VisRec, field: string) =>
  isRecordFieldGmOnly(rec, field);

function formatEncountersSection(
  encs: readonly MaterialisedEncounter[],
  nameOf: NameOf,
  sceneLocationId?: string,
): string {
  return encs
    .map((e) =>
      mdJoin([
        `#### ${esc(e.title ?? e.id)}`,
        e.description ? esc(e.description) : "",
        mdKv(
          "Location",
          e.locationId && e.locationId !== sceneLocationId
            ? nameOf(e.locationId)
            : undefined,
        ),
        mdKv("Conditions", e.conditions?.join("; ")),
        mdKv("Opposition", e.opposition),
        mdKv("Success", e.success),
        mdKv("Fail forward", e.failForward),
        mdSec(
          "Alternative solutions",
          e.alternativeSolutions.map(
            (a) =>
              `- **${esc(a.method)}:** ${esc(a.description)}${a.socialBypassOfCombat ? " (avoids the fight)" : ""}`,
          ),
        ),
        mdCertainty(e),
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

const inScenes = (ids: readonly string[], nameOf: NameOf) =>
  ids.length ? ` _(${ids.map((id) => esc(nameOf(id))).join("; ")})_` : "";

function fmtSolution(sol: OneShotBrief["solution"], nameOf: NameOf): string {
  if (!sol) return "";
  return mdJoin([
    `### Solution\n${esc(sol.summary)}`,
    sol.requirements
      .map(
        (r) =>
          `- **${esc(r.what)}:** ${esc(r.detail)}${inScenes(r.sceneIds, nameOf)}`,
      )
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
    mdKv("Counts", clk.counts),
    mdKv("Starts at step", clk.startsAt?.toString()),
    clk.ticks
      .map((t, i) => `${i + 1}. **${esc(t.trigger)}:** ${esc(t.effect)}`)
      .join("\n"),
    mdKv("Speeds up", clk.pushes),
    mdKv("Slow", clk.slow),
    mdKv("Deadline", clk.deadline),
  ]);
}

const listSec = <T>(
  h: string,
  arr: readonly T[] | undefined,
  fn: (x: T) => string,
) => mdSec(h, (arr ?? []).map(fn));

function fmtDecision(d: NonNullable<OneShotBrief["decisions"]>[number]) {
  const when = Object.entries(d.when ?? {})
    .map(([id, yes]) => `${ic(id)} is ${yes ? "yes" : "no"}`)
    .join(" and ");
  return `- **${ic(d.id)}:** ${esc(d.question)}${when ? ` (only if ${when})` : ""}`;
}

function formatOneShotBriefingText(os: OneShotBrief, nameOf: NameOf): string {
  const { briefing: br, opening: op } = os;
  return mdJoin([
    mdKv(
      "Party",
      [`${os.partySize} players`, os.partyLevel].filter(Boolean).join(", "),
    ),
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
      (t) =>
        `- ${esc(t.setup)} -> ${esc(t.payoff)}${inScenes(t.sceneIds, nameOf)}`,
    ),
    listSec("Decisions", os.decisions, fmtDecision),
    listSec(
      "Resources",
      os.resources,
      (r) =>
        `- **${esc(r.name)}** (${r.start}${r.unit ? `; each is ${esc(r.unit)}` : ""}): ${esc(r.whenEmpty)}`,
    ),
    listSec(
      "Theories",
      os.theories,
      (t) =>
        `- **${esc(t.name)}** (${t.isTrue}${t.obvious ? "; the obvious guess" : ""}): ${esc(t.summary)}`,
    ),
    formatEvidence(os.clues, nameOf),
    fmtSolution(os.solution, nameOf),
    fmtClock(os.clock),
    `### Time Budget\nTotal: ${os.durationMinutes} min (buffer ${os.timeBudget.bufferMinutes} min)\n${os.timeBudget.runningLate.map((l) => `- ${esc(l)}`).join("\n")}`,
  ]);
}

export function buildBriefingLoreText(
  b: MaterialisedGmBriefing,
  nameOf: NameOf,
): string {
  return mdJoin([
    b.oneShot ? formatOneShotBriefingText(b.oneShot, nameOf) : "",
    formatGmRecords(b, nameOf),
    b.unattachedEncounters.length
      ? `### Unattached Encounters\n${formatEncountersSection(b.unattachedEncounters, nameOf)}`
      : "",
    formatUnresolved(b, nameOf),
  ]);
}

function buildOneShotSceneLore(
  os: NonNullable<MaterialisedScene["oneShot"]>,
  nameOf: NameOf,
): string {
  const {
    scene: s,
    openingSituation,
    openingFirstDecision,
    turn,
    resourceSpends,
    decisionsIntroduced,
  } = os;
  const mech = [
    optLine(s.shorten, () => `Shorten: ${esc(s.shorten)}`),
    optLine(s.skip, () => `Skip: ${esc(s.skip!)}`),
    optLine(
      resourceSpends?.length,
      () =>
        `Spends: ${resourceSpends!.map((sp) => `${esc(sp.resourceName)} -${sp.amount}${sp.what ? ` (${esc(sp.what)})` : ""}`).join(", ")}`,
    ),
    optLine(
      decisionsIntroduced?.length,
      () =>
        `Decisions: ${decisionsIntroduced!.map((d) => esc(d.question)).join("; ")}`,
    ),
  ].filter(Boolean);
  return mdJoin([
    mdKv(
      "Running time",
      `${s.minutes} min, ${s.essential ? "essential" : "optional"}`,
    ),
    mdKv("Purpose", s.purpose),
    mdKv(
      "Opening situation",
      openingSituation === s.situation ? undefined : openingSituation,
    ),
    mdKv("Situation (GM)", s.situation),
    mdKv("First decision", openingFirstDecision),
    mdKv("Approaches", s.approaches.join("; ")),
    optLine(
      turn,
      () => `**Midpoint Turn:** ${esc(turn!.trigger)} -> ${esc(turn!.change)}`,
    ),
    formatWhereabouts("Who is where", s.whereabouts, nameOf),
    formatWhereabouts("By the end of the scene", s.exit, nameOf),
    mdSec(
      "Mechanics",
      mech.map((l) => `- ${l}`),
    ),
    mdSec(
      "Outcomes",
      s.outcomes.map((o) => `- ${esc(o)}`),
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

function formatBranch(
  b: MaterialisedScene["branches"][number],
  nameOf: NameOf,
): string {
  const notes = [
    b.condition ? `If: ${esc(b.condition)}` : "",
    b.optional ? "optional" : "",
  ].filter(Boolean);
  return `- **${esc(nameOf(b.targetSceneId))}:** ${esc(b.description)}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}

export function buildSceneText(
  sc: MaterialisedScene,
  nameOf: NameOf,
): {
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
    sc.oneShot
      ? buildOneShotSceneLore(sc.oneShot, nameOf)
      : mdKv("Optional scene", sc.optional ? "Yes" : undefined),
    mdKv("Conditions", sc.conditions?.join("; ")),
    mdSec(
      "Branches",
      sc.branches.map((b) => formatBranch(b, nameOf)),
    ),
    formatCluesSection(sc.clues, sc.sourceId),
    optLine(
      sc.encounters.length,
      () =>
        `### Encounters (GM)\n${formatEncountersSection(sc.encounters, nameOf, sc.locationId)}`,
    ),
    mdCertainty(sc),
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
  lore.push(
    mdCertainty(rec),
    formatSourceRefLine(rec.sourceRef),
    mdUnknown(rec.unknownFields),
  );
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

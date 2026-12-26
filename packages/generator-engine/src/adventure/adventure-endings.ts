/**
 * How the adventure can end, stated once by the situation stage (#6408): what
 * moves the threat, and what is true after success, after the time runs out
 * and after the villain wins. Later stages are given these as fixed facts, so
 * one section cannot say the nest holds the village down and another that it
 * brings the village up.
 */

import { trimmedText as text } from "../adventure-name";
import { escapeRegExp } from "../alien-race-prose-checks";
import { asArray, asRecord } from "../llm-response-utils";

type Json = Record<string, unknown>;

const LABELS = {
  threatRule: "What moves the threat",
  success: "If the party completes the objective",
  timeRunsOut: "If the time runs out",
  villainWins: "If the villain gets their way",
} as const;

type EndingField = keyof typeof LABELS;
const FIELDS = Object.keys(LABELS) as EndingField[];

const endingsOf = (situation: Json): Record<EndingField, string> => {
  const raw = asRecord(situation.endings);
  return Object.fromEntries(FIELDS.map((f) => [f, text(raw[f])])) as Record<
    EndingField,
    string
  >;
};

/** The endings as fixed facts for the later stages; empty when none are given. */
export function endingsBlock(situation: Json): string {
  const endings = endingsOf(situation);
  const lines = FIELDS.filter((f) => endings[f]).map(
    (f) => `- ${LABELS[f]}: ${endings[f]}`,
  );
  return lines.length
    ? `\nHOW IT ENDS (fixed). Every section agrees with these, and never says that something brings the threat closer in one place and holds it off in another:\n${lines.join("\n")}\n`
    : "";
}

/** A clause that says the disaster does not happen. */
const AVERTED =
  /\b(?:not|never|no|nobody|without|instead|before|prevent\w*|stop\w*|avoid\w*|avert\w*|spare[sd]?|safe\w*|unless|rather|cannot|end(?:s|ed|ing)?)\b|n['’]t\b/i;

const COMMON = new Set(
  "about above after again along among around because below between their there these those through under until where which while whose within would other every party".split(
    " ",
  ),
);

/** Lower-case words without a plural or verb "s"; a name is a gap in the run. */
const wordsOf = (clause: string): string[] =>
  (clause.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).map((w, i) =>
    i > 0 && /^[A-Z]/.test(w) ? "" : w.toLowerCase().replace(/(?<=[^s])s$/, ""),
  );

const isContent = (w: string) => w.length >= 4 && !COMMON.has(w);

/** Words in a row that two endings must share to count as one disaster. */
const SHARED_WORDS = 4;

/** What success and running out of time both bring about, or undefined. */
function sharedDisaster(success: string, failure: string): string | undefined {
  const failed = ` ${wordsOf(failure).join(" ")} `;
  for (const clause of success.split(/[.,;:!?]|\b(?:but|and|so)\b/)) {
    if (AVERTED.test(clause)) continue;
    const words = wordsOf(clause);
    for (let i = 0; i + SHARED_WORDS <= words.length; i += 1) {
      const run = words.slice(i, i + SHARED_WORDS);
      if (run.includes("") || run.filter(isContent).length < 2) continue;
      if (failed.includes(` ${run.join(" ")} `)) return clause.trim();
    }
  }
  return undefined;
}

/** Whether the text treats a name as a whole community: "the people of X". */
const isCommunity = (name: string, prose: string): boolean =>
  new RegExp(
    `\\b(?:people|villagers|townsfolk|residents|inhabitants|citizens|village|town|city|hamlet)\\s+of\\s+(?:the\\s+)?${escapeRegExp(name.replace(/^the\s+/i, ""))}\\b`,
    "i",
  ).test(prose);

/** Soft problems with the endings and where the situation puts its items. */
export function endingProblems(situation: Json, userText: string): string[] {
  const endings = endingsOf(situation);
  const missing = FIELDS.filter((f) => f !== "villainWins" && !endings[f]);
  const shared = sharedDisaster(endings.success, endings.timeRunsOut);
  const prose = [
    "summary",
    "throughline",
    "coldOpen",
    "initialSituation",
    "primaryObjective",
    "hiddenTruth",
  ]
    .map((f) => text(situation[f]))
    .join("\n");
  const places = new Set(
    asArray(situation.assets)
      .map((a) => text(asRecord(a).place))
      .filter(
        (p) =>
          p &&
          !userText.toLowerCase().includes(p.toLowerCase()) &&
          isCommunity(p, prose),
      ),
  );
  return [
    ...(missing.length ? [`fill in "endings": ${missing.join(", ")}`] : []),
    ...(shared
      ? [
          `"endings" has success bring the same disaster as running out of time ("${shared}"); success must prevent it, so give success a different cost, and make "primaryObjective" and "hiddenTruth" agree`,
        ]
      : []),
    ...[...places].map(
      (p) =>
        `"${p}" is a whole community and also the "place" of an asset; name the one building or spot where the asset is, and use "${p}" only for the community`,
    ),
  ];
}

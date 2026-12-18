/**
 * Deterministic prose checks for an alien race draft (#6068).
 *
 * The one-pass prompt carries many rules, and models over-obey them: every
 * claim gets hedged, limits are restated in every section, and some sentences
 * just echo the checklist back. These checks catch what code can catch
 * cheaply and reliably, so a later pass can repair it. They report findings;
 * they never reject a draft.
 */

export const ALIEN_RACE_CONTENT_SECTIONS = [
  "Overview",
  "Evolutionary Origin",
  "Homeworld & Environment",
  "Biology & Lifecycle",
  "Senses, Communication & Psychology",
  "Culture & Social Structure",
  "Technology",
  "Beliefs & Worldview",
  "Relations with Outsiders",
  "Internal Factions & Conflicts",
] as const;

export const ALIEN_RACE_LORE_SECTIONS = [
  "Weaknesses & Constraints",
  "Naming Conventions",
  "Typical Archetypes",
  "Adventure Hooks",
] as const;

export type AlienRaceProseFindingKind =
  | "missing-section"
  | "us-spelling"
  | "hedging"
  | "rule-echo"
  | "naming-examples"
  | "repeated-paragraph";

export interface AlienRaceProseFinding {
  kind: AlienRaceProseFindingKind;
  /** The section the finding is in, when it belongs to one. */
  section?: string;
  detail: string;
}

/** A draft above one hedge per this many words is flagged. */
export const HEDGE_WORDS_PER_HEDGE = 150;
/** Naming Conventions needs at least this many example names. */
export const MIN_EXAMPLE_NAMES = 3;
/**
 * Share of a paragraph's six-word runs found in a paragraph of another
 * section. This catches copied paragraphs; paraphrased repetition is left to
 * a model review, since word overlap cannot tell it from shared vocabulary.
 */
export const REPEATED_PARAGRAPH_OVERLAP = 0.35;

const HEDGE =
  /, not\b|\brather than\b|\binstead of\b|\bis not\b|\bare not\b|\bdoes not\b|\bdo not\b/gi;

/** Sentences that announce compliance with a prompt rule instead of showing it. */
const RULE_ECHOES: readonly RegExp[] = [
  /\bdefensible\b/i,
  /\bnot (?:hostility|villainy|malice)\b/i,
  /\brather than villainy\b/i,
  /\bnot an? inevitable (?:expression|result|product|consequence)\b/i,
  /\bcore alien concept\b/i,
  /\bdifference in priorities\b/i,
  /\bpurely cosmetic\b/i,
  /\bdefining tendency\b/i,
  /\bdoes not govern\b/i,
  /\b(?:rather than|not) (?:from )?(?:their )?biology\b/i,
  /\bvillainous\b/i,
  /\bnot an? (?:scent|pheromone|light pattern|colou?r pattern)\b/i,
];

/**
 * US spellings that are unambiguous in British text and do not follow the
 * -ize rule below.
 */
const US_SPELLINGS: Readonly<Record<string, string>> = {
  analyze: "analyse",
  analyzed: "analysed",
  armor: "armour",
  armored: "armoured",
  honor: "honour",
  honors: "honours",
  honored: "honoured",
  dishonor: "dishonour",
  dishonorable: "dishonourable",
  honorable: "honourable",
  color: "colour",
  colors: "colours",
  colored: "coloured",
  behavior: "behaviour",
  behaviors: "behaviours",
  favor: "favour",
  favors: "favours",
  favored: "favoured",
  labor: "labour",
  neighbor: "neighbour",
  neighbors: "neighbours",
  rumor: "rumour",
  rumors: "rumours",
  center: "centre",
  centers: "centres",
  fiber: "fibre",
  fibers: "fibres",
  defense: "defence",
  offense: "offence",
  molt: "moult",
  molts: "moults",
  molting: "moulting",
  molted: "moulted",
  artifact: "artefact",
  artifacts: "artefacts",
  gray: "grey",
  traveler: "traveller",
  travelers: "travellers",
  traveling: "travelling",
  traveled: "travelled",
  canceled: "cancelled",
  modeling: "modelling",
  signaling: "signalling",
};

/** -ize, -ized, -izes, -izing, -ization(s), on a stem of three letters or more. */
const IZE_SUFFIX = /^([a-z]{3,})iz(e|es|ed|ing|ation|ations)$/;
/** Words that end like -ize in British English too. */
const IZE_EXCEPTIONS = new Set([
  "size",
  "sizes",
  "sized",
  "sizing",
  "resize",
  "resized",
  "resizing",
  "downsize",
  "downsized",
  "downsizing",
  "oversize",
  "oversized",
  "outsize",
  "outsized",
  "undersized",
  "seize",
  "seizes",
  "seized",
  "seizing",
  "prize",
  "prizes",
  "prized",
  "prizing",
  "capsize",
  "capsizes",
  "capsized",
  "capsizing",
  "maize",
  "baize",
  "assize",
  "assizes",
]);

/** The British form of a US spelling, or null when the word is fine. */
function britishFormOf(word: string): string | null {
  if (Object.hasOwn(US_SPELLINGS, word)) return US_SPELLINGS[word]!;
  if (IZE_EXCEPTIONS.has(word)) return null;
  const match = IZE_SUFFIX.exec(word);
  return match ? `${match[1]}is${match[2]}` : null;
}

interface Section {
  name: string;
  body: string;
}

function splitSections(markdown: string): Section[] {
  const sections: Section[] = [];
  for (const chunk of markdown.split(/^## /m).slice(1)) {
    const newline = chunk.indexOf("\n");
    const name = (newline === -1 ? chunk : chunk.slice(0, newline)).trim();
    const body = newline === -1 ? "" : chunk.slice(newline + 1).trim();
    sections.push({ name, body });
  }
  return sections;
}

/** Lower-case words, with a possessive "'s" dropped so "armor's" is "armor". */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z']+/g) ?? []).map((w) =>
    w.replace(/'s$|'$/, ""),
  );
}

function checkSections(
  contentSections: Section[],
  loreSections: Section[],
): AlienRaceProseFinding[] {
  const contentPresent = new Set(contentSections.map((s) => s.name));
  const lorePresent = new Set(loreSections.map((s) => s.name));
  return [
    ...ALIEN_RACE_CONTENT_SECTIONS.filter((name) => !contentPresent.has(name)),
    ...ALIEN_RACE_LORE_SECTIONS.filter((name) => !lorePresent.has(name)),
  ].map((name) => ({
    kind: "missing-section" as const,
    section: name,
    detail: `Missing "## ${name}"`,
  }));
}

function checkSpelling(sections: Section[]): AlienRaceProseFinding[] {
  const findings: AlienRaceProseFinding[] = [];
  for (const { name, body } of sections) {
    const found = new Map<string, string>();
    for (const word of words(body)) {
      const british = britishFormOf(word);
      if (british) found.set(word, british);
    }
    if (found.size) {
      findings.push({
        kind: "us-spelling",
        section: name,
        detail: [...found].map(([us, gb]) => `${us} → ${gb}`).join(", "),
      });
    }
  }
  return findings;
}

function checkHedging(text: string): AlienRaceProseFinding[] {
  const hedges = text.match(HEDGE)?.length ?? 0;
  const total = words(text).length;
  if (hedges === 0 || total / hedges >= HEDGE_WORDS_PER_HEDGE) return [];
  return [
    {
      kind: "hedging",
      detail: `${hedges} hedges ("not", "rather than") in ${total} words; state each limit once where it belongs`,
    },
  ];
}

function checkRuleEchoes(sections: Section[]): AlienRaceProseFinding[] {
  const findings: AlienRaceProseFinding[] = [];
  for (const { name, body } of sections) {
    for (const sentence of body.split(/(?<=[.!?])\s+/)) {
      if (RULE_ECHOES.some((echo) => echo.test(sentence))) {
        findings.push({
          kind: "rule-echo",
          section: name,
          detail: sentence.trim(),
        });
      }
    }
  }
  return findings;
}

/**
 * Example names show up as capitalised words that do not start a sentence or
 * a list item, and that appear nowhere else in the draft. The last condition
 * keeps the species' own name, faction names and places from passing for
 * examples. Known limits: a section whose example names are all sentence-
 * initial is flagged, and so is one that reuses names from other sections.
 * The finding only feeds a repair, so these limits cost one extra edit.
 */
function checkNamingExamples(sections: Section[]): AlienRaceProseFinding[] {
  const naming = sections.find((s) => s.name === "Naming Conventions");
  if (!naming) return [];
  const elsewhere = sections
    .filter((s) => s !== naming)
    .map((s) => s.body)
    .join("\n");
  const candidates = new Set<string>();
  for (const sentence of naming.body.split(/(?<=[.!?])\s+|\n+/)) {
    const tokens = sentence.replace(/^\s*(?:[-*]\s+)?/, "").split(/\s+/);
    for (const token of tokens.slice(1)) {
      const name = token.replace(/^[(“"'*_]+|[)”"'*_.,;:!?]+$/g, "");
      if (/^[A-Z][\p{L}'’-]+$/u.test(name)) candidates.add(name);
    }
  }
  const examples = [...candidates].filter(
    (name) =>
      !new RegExp(`(?<![\\p{L}])${escapeRegExp(name)}(?![\\p{L}])`, "u").test(
        elsewhere,
      ),
  );
  if (examples.length >= MIN_EXAMPLE_NAMES) return [];
  return [
    {
      kind: "naming-examples",
      section: naming.name,
      detail: `Give ${MIN_EXAMPLE_NAMES}-5 example names in written form and one full introduction`,
    },
  ];
}

/** Escape text for use inside a RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shingles(text: string, size = 6): Set<string> {
  const list = words(text);
  const out = new Set<string>();
  for (let i = 0; i + size <= list.length; i++) {
    out.add(list.slice(i, i + size).join(" "));
  }
  return out;
}

interface Paragraph {
  section: string;
  runs: Set<string>;
}

function paragraphsOf(sections: Section[]): Paragraph[] {
  return sections.flatMap(({ name, body }) =>
    body
      .split(/\n\s*\n/)
      .map((text) => ({ section: name, runs: shingles(text) }))
      .filter((p) => p.runs.size >= 8),
  );
}

function overlap(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const run of a) if (b.has(run)) shared++;
  return shared / Math.min(a.size, b.size);
}

function checkRepetition(sections: Section[]): AlienRaceProseFinding[] {
  const paragraphs = paragraphsOf(sections);
  return paragraphs.flatMap((later, j) =>
    paragraphs
      .slice(0, j)
      .filter(
        (earlier) =>
          earlier.section !== later.section &&
          overlap(earlier.runs, later.runs) >= REPEATED_PARAGRAPH_OVERLAP,
      )
      .map((earlier) => ({
        kind: "repeated-paragraph" as const,
        section: later.section,
        detail: `Repeats a paragraph from "## ${earlier.section}"`,
      })),
  );
}

/** Check a draft's markdown `content` and `lore` and return what needs repair. */
export function checkAlienRaceProse(draft: {
  content: string;
  lore: string;
}): AlienRaceProseFinding[] {
  const contentSections = splitSections(draft.content);
  const loreSections = splitSections(draft.lore);
  const sections = [...contentSections, ...loreSections];
  const text = sections.map((s) => s.body).join("\n\n");
  return [
    ...checkSections(contentSections, loreSections),
    ...checkSpelling(sections),
    ...checkHedging(text),
    ...checkRuleEchoes(sections),
    ...checkNamingExamples(sections),
    ...checkRepetition(sections),
  ];
}

import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";

interface LayoutRule {
  label: string;
  // Lore sections that stay in the right rail; everything else moves into the
  // main document.
  railSections: Set<string>;
  // Generators with GM reference lore fail closed when the model varies a
  // heading: unrecognised sections stay private in the right rail.
  unrecognizedLoreToRail?: boolean;
  // Sections intentionally exposed as narrative despite not being in the rail.
  documentSections?: Set<string>;
  // Bullets inside rail sections whose `- **Label**:` matches are lifted out
  // of the rail and grouped under `heading` in the main document. Use this for
  // verbose, story-bearing bullets (secrets, hooks) embedded in stat blocks.
  documentBullets?: { labels: Set<string>; heading: string };
}

// Content-ownership model (#1283): the center column owns narrative prose,
// the right rail owns compact label/value reference. Every lore section not
// claimed by a rule's railSections (including unrecognised AI-invented
// headings) moves into the main document. Generators without a rule keep
// their lore in the rail untouched. Rules are matched in order, so more
// specific labels come first.
const LAYOUT_RULES: LayoutRule[] = [
  {
    label: "table-card",
    railSections: new Set(["At a Glance"]),
  },
  {
    label: "vampire-clan",
    railSections: new Set(["GM Reference Information"]),
  },
  {
    label: "nomad-clan",
    railSections: new Set(["Clan Profile", "Notable Members", "Rival Faction"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "faction-generator",
    railSections: new Set(["At a Glance", "Notable NPCs", "Rival Faction"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "quest-generator",
    railSections: new Set(["Core Fields", "Key NPC"]),
  },
  {
    label: "puzzle-generator",
    unrecognizedLoreToRail: true,
    documentSections: new Set([
      "Player-Facing Setup",
      "Clues",
      "Character Spotlight Opportunities",
      "Alternate Solutions",
      "Failure & Escalation",
      "Running the Puzzle",
      "Scaling",
    ]),
    railSections: new Set([
      "At a Glance",
      "GM-Only Solution",
      "Escalating Hints",
    ]),
  },
  {
    label: "rpg-item",
    railSections: new Set(["GM Reference Information", "Magical Properties"]),
  },
  {
    label: "minor-magic-item",
    railSections: new Set(["Quick Reference"]),
  },
  {
    label: "artifact",
    railSections: new Set(["Quick Reference"]),
  },
  {
    label: "npc-generator",
    railSections: new Set(["At a Glance", "Personality"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "kingdom-generator",
    railSections: new Set([
      "At a Glance",
      "Major Factions",
      "Rumours & Hooks",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "nation-generator",
    unrecognizedLoreToRail: true,
    railSections: new Set([
      "At a Glance",
      "Power Blocs",
      "Rumours & Hooks",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "social-hub-generator",
    railSections: new Set([
      "At a Glance",
      "Notable Regulars",
      "Rumours",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "tavern-generator",
    railSections: new Set([
      "At a Glance",
      "Notable Patrons",
      "Rumours",
      "Entity Seeds",
    ]),
    documentBullets: {
      labels: new Set(["Hidden Problem", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "deity-generator",
    railSections: new Set(["At a Glance", "Rituals & Taboos"]),
    documentBullets: {
      labels: new Set(["Secret", "Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "pantheon-generator",
    railSections: new Set(["At a Glance", "Rumours & Legends", "Entity Seeds"]),
    documentBullets: {
      labels: new Set(["Immediate Hook"]),
      heading: "Secrets & Hooks",
    },
  },
  {
    label: "rpg-ship",
    unrecognizedLoreToRail: true,
    documentSections: new Set(["Captain, Officers & Crew", "Key Zones"]),
    railSections: new Set([
      "Ship Profile",
      "Complication",
      "Secret",
      "Adventure Hooks",
    ]),
  },
  {
    label: "rpg-location",
    railSections: new Set([
      "GM Reference Information",
      "Points of Interest",
      "Controlling Factions",
    ]),
  },
  {
    label: "world",
    railSections: new Set([
      "History",
      "Current Conflicts",
      "Mysteries",
      "Adventure Hooks",
    ]),
  },
  {
    label: "star-system",
    railSections: new Set([
      "History",
      "System-Wide Conflict or Mystery",
      "Adventure Hooks",
    ]),
  },
  {
    label: "bbeg-generator",
    // Lieutenants & Inner Circle and The Villain's Plan are each a full
    // narrative payoff (per-lieutenant paragraphs, per-stage breakdowns) —
    // deliberately NOT in the rail, mirroring council-vote's Council Members
    // exclusion. Only genuinely compact lookup sections stay in the rail.
    railSections: new Set([
      "Discovery Layers",
      "Weakness / Vulnerability",
      "Territory / Lair",
    ]),
  },
  {
    label: "villain-scheme-generator",
    // Objective, Motivation, Current Activity, Scheme Stages, Escalation If
    // Ignored, Consequences If Nobody Intervenes, and Possible Twist are all
    // narrative payoff (each is a paragraph or a per-stage breakdown, not a
    // quick lookup) — deliberately NOT in the rail, mirroring bbeg-generator's
    // Villain's Plan exclusion. Only the genuinely compact reference sections
    // (a bullet list of who/what is available, and a short list of
    // complications to remember mid-session) stay in the rail.
    railSections: new Set(["Resources & Minions", "Complications"]),
  },
  {
    label: "council-vote",
    // Council Members is deliberately NOT in the rail: each entry is a full
    // paragraph (public position, true agenda, persuasion angle, secret),
    // not a compact bullet — it's the generator's narrative payoff, not a
    // quick-lookup reference, so it belongs in the main column.
    railSections: new Set([
      "Voting Procedure",
      "Current Vote Estimate",
      "Council Members",
      "Antagonist Influence",
    ]),
  },
  {
    label: "heist",
    // Everything else the heist writes — Hidden Factor, Security Rings,
    // Complications, When the Prize Is Taken, The Getaway — is narrative
    // payoff a GM reads through, not a lookup. The rail keeps the three
    // genuinely at-a-glance sections: the 30-second summary, the alarm ladder
    // consulted every time the track ticks, and the flashback menu the GM
    // offers mid-scene.
    railSections: new Set([
      "GM Quick Reference",
      "Alarm Track",
      "Flashback Opportunities",
    ]),
  },
  {
    label: "encounter-generator",
    // Every other lore section (What Is Happening, Goals & Stakes,
    // Participants, Environment, Possible Approaches, Complication/Twist,
    // Outcomes & Consequences, Rewards/Discoveries) is per-entry narrative
    // payoff, mirroring council-vote/bbeg-generator's exclusions — only the
    // genuine quick-lookup summary stays in the rail.
    railSections: new Set(["At a Glance"]),
  },
  {
    label: "adventure",
    unrecognizedLoreToRail: true,
    documentSections: new Set(["Escalation & Act Beats", "Climax Crucible"]),
    railSections: new Set([
      "Hidden Truth & Midpoint Turn",
      "Complications & Escalating Pressures",
      "Rewards & Stakes",
      "Possible Outcomes",
      "Adventure Hooks",
    ]),
  },
  {
    label: "magic-system",
    unrecognizedLoreToRail: true,
    railSections: new Set([
      "At a Glance",
      "Author Intent & Adjudication Guide",
      "Hidden Truths, Loopholes & Escalation",
      "Connected Entities",
      "Adventure Hooks",
    ]),
  },
];

/** A venue's trouble can be repeated in the body as well as the GM rail. */
function getSocialHubHandoffLayout(data: GeneratorOutput) {
  const observable = new Set(["the place", "the people"]);
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) gm.push(data.content);
  for (const section of sections) {
    (observable.has(section.heading.toLowerCase()) ? content : gm).push(
      section.body,
    );
  }
  return {
    content: content.join("\n\n"),
    lore: [...gm, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

interface MarkdownSection {
  heading: string;
  body: string;
}

function splitMarkdownSections(
  markdown: string,
  respectFences = false,
): MarkdownSection[] {
  const normalized = markdown.trim();
  if (!normalized) return [];

  const sections: MarkdownSection[] = [];
  let heading = "";
  let start = 0;
  let foundHeading = false;
  for (const match of findMarkdownHeadings(normalized, respectFences)) {
    const body = normalized.slice(start, match.index).trim();
    if (body) sections.push({ heading, body });
    heading = match.heading;
    start = match.index;
    foundHeading = true;
  }
  if (foundHeading) {
    sections.push({ heading, body: normalized.slice(start).trim() });
  }
  return sections;
}

/** Scan without allocating an intermediate array; headings in fences are literal text. */
function* findMarkdownHeadings(markdown: string, respectFences: boolean) {
  let fence: string | null = null;
  const pattern = respectFences
    ? /^(?:[ \t]*(?:`{3,}|~{3,})[^\r\n]*|#{2,3}[ \t]+(.+))$/gm
    : /^#{2,3}\s+(.+)$/gm;
  for (const match of markdown.matchAll(pattern)) {
    if (!match[1]) {
      fence = updateMarkdownFence(match[0], fence);
    } else if (fence === null) {
      yield { heading: match[1].trim(), index: match.index ?? 0 };
    }
  }
}

/** Fences close only with a matching marker of at least the opening length.
 * Allow indentation for fenced continuations within list items.
 */
function updateMarkdownFence(
  line: string,
  fence: string | null,
): string | null {
  const match = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return fence;
  const [, marker, suffix] = match;
  if (fence !== null) {
    return marker[0] === fence[0] &&
      marker.length >= fence.length &&
      !suffix.trim()
      ? null
      : fence;
  }
  // A backtick fence cannot have a backtick in its info string.
  return marker[0] === "`" && suffix.includes("`") ? null : marker;
}

function extractBullets(body: string, labels: Set<string>) {
  const kept: string[] = [];
  const moved: string[] = [];

  for (const line of body.split("\n")) {
    const match = line.match(/^-\s+\*\*(.+?)\*\*/);
    if (match && labels.has(match[1].trim())) {
      moved.push(line.trim());
    } else {
      kept.push(line);
    }
  }

  return { kept: kept.join("\n").trim(), moved };
}

/** Keep an entire labelled secret bullet, including wrapped/nested lines. */
function extractTableCardSecretBlocks(body: string) {
  const moved: string[] = [];
  const kept: string[] = [];
  const lines = body.split("\n");
  let fence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const nextFence = updateMarkdownFence(line, fence);
    if (fence !== null || nextFence !== null) {
      kept.push(line);
      fence = nextFence;
      continue;
    }
    const secretIndent = getTableCardSecretIndent(line);
    if (secretIndent === null) {
      kept.push(line);
      continue;
    }

    const blockEnd = findSecretBlockEnd(lines, index, secretIndent);
    moved.push(
      lines
        .slice(index, blockEnd + 1)
        .join("\n")
        .trim(),
    );
    index = blockEnd;
  }

  return { kept: kept.join("\n").trim(), moved };
}

function getTableCardSecretIndent(line: string): number | null {
  const match = line.match(/^([ \t]{0,3})-[ \t]+\*\*Knowledge & Secrets\*\*/);
  return match ? getMarkdownIndentWidth(match[1] ?? "") : null;
}

function findSecretBlockEnd(
  lines: string[],
  startIndex: number,
  secretIndent: number,
): number {
  let endIndex = startIndex;
  let fence: string | null = null;
  while (endIndex + 1 < lines.length) {
    const line = lines[endIndex + 1] ?? "";
    if (fence === null && isPeerListItem(line, secretIndent)) break;
    fence = updateMarkdownFence(line, fence);
    endIndex += 1;
  }
  return endIndex;
}

function isPeerListItem(line: string, secretIndent: number): boolean {
  const match = line.match(/^([ \t]*)-[ \t]+/);
  return !!match && getMarkdownIndentWidth(match[1] ?? "") <= secretIndent;
}

function getMarkdownIndentWidth(indent: string): number {
  let width = 0;
  for (const character of indent) {
    width = character === "\t" ? width + (4 - (width % 4)) : width + 1;
  }
  return width;
}

function extractTableCardSecrets(
  markdown: string,
  gmOnlyBullets: string[],
): string {
  // The Table Card extractor owns fenced secret blocks; other section-based
  // handoffs retain their existing conservative heading rules.
  const sections = splitMarkdownSections(markdown, true);
  return (sections.length ? sections : [{ heading: "", body: markdown }])
    .map((section) => {
      const { kept, moved } = extractTableCardSecretBlocks(section.body);
      for (const bullet of moved) {
        if (!gmOnlyBullets.includes(bullet)) {
          gmOnlyBullets.push(bullet);
        }
      }
      if (
        moved.length > 0 &&
        /^###\s+The Six Elements\b/i.test(kept) &&
        !kept.includes("GM Reference")
      ) {
        const publicCueCount = kept
          .split("\n")
          .filter((line) => /^\s*-\s+\*\*[^*]+\*\*:/.test(line)).length;
        const note =
          publicCueCount === 5
            ? "*Five public cues below; the sixth element (secrets) is in GM Reference for spoiler protection.*"
            : "*The sixth element (secrets) is in GM Reference for spoiler protection.*";
        return kept.replace(
          /^(###\s+The Six Elements\b[^\n]*)/i,
          `$1\n${note}`,
        );
      }
      return kept;
    })
    .filter(Boolean)
    .join("\n\n");
}

function routeTableCardSecrets(
  content: string,
  lore: string,
  isTableCard: boolean,
) {
  if (!isTableCard) {
    return { content, lore, gmOnlyBullets: [] as string[] };
  }

  const gmOnlyBullets: string[] = [];
  const publicContent = extractTableCardSecrets(content, gmOnlyBullets);
  const privateLore = extractTableCardSecrets(lore, gmOnlyBullets);

  return {
    content: publicContent,
    lore: privateLore,
    gmOnlyBullets,
  };
}

/** Apply Table Card secrecy routing without changing the source's section layout. */
export function routeTableCardSecretHandoff(
  content: string,
  lore: string,
  isTableCard: boolean,
) {
  const routed = routeTableCardSecrets(content, lore, isTableCard);
  return {
    content: routed.content,
    lore: appendGmOnlySecrets(routed.lore, routed.gmOnlyBullets),
  };
}

function appendGmOnlySecrets(lore: string, bullets: string[]): string {
  const missingBullets = bullets.filter((bullet) => !lore.includes(bullet));
  if (missingBullets.length === 0) {
    return lore;
  }

  return [lore, `### GM-Only Secrets\n${missingBullets.join("\n")}`]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * True when a section carries nothing but its own heading — the model emitted
 * `### The Prize` and then wrote nothing under it.
 */
function isEmptySection(section: MarkdownSection): boolean {
  if (!section.heading) return section.body.trim().length === 0;
  return section.body.split("\n").slice(1).join("\n").trim().length === 0;
}

/**
 * A section may render exactly once (#2768).
 *
 * A model that restates a heading — most often by repeating the whole document
 * inside `lore`, sometimes leaving the repeat empty — used to be concatenated
 * verbatim into the reader's column, producing a document where every section
 * appeared two or three times and one of them was blank. No amount of prompt
 * instruction makes that impossible, so the invariant is enforced here, where
 * the document is actually assembled: the first non-empty occurrence of a
 * heading wins, later repeats and heading-only sections are dropped.
 *
 * `seen` carries across calls so a `lore` section cannot duplicate a heading
 * that `content` already used. Untitled preamble text is never deduplicated —
 * there is at most one of it and it has no key to collide on.
 */
function keepFirstOccurrence(
  sections: MarkdownSection[],
  seen: Set<string>,
): MarkdownSection[] {
  const kept: MarkdownSection[] = [];
  for (const section of sections) {
    if (isEmptySection(section)) continue;
    if (section.heading) {
      const key = section.heading.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
    }
    kept.push(section);
  }
  return kept;
}

export function deduplicateMarkdownSections(
  markdown: string,
  seen: Set<string>,
) {
  const sections = splitMarkdownSections(markdown);
  return sections.length
    ? keepFirstOccurrence(sections, seen)
        .map((section) => section.body)
        .join("\n\n")
        .trim()
    : markdown;
}

/** Preserve the factions' source secrecy boundary rather than promoting
 * GM reference prose from the generator reading layout into vault content. */
function getDarkOrVampireHandoffLayout(
  data: GeneratorOutput,
  generatorType: string,
) {
  const publicHeadings = new Set(
    generatorType === "dark-fantasy-faction"
      ? ["what they control", "what they want"]
      : ["", "overview", "history", "public facade", "public role"],
  );
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) {
    (generatorType === "vampire-clan" ? content : gm).push(data.content);
  }
  for (const section of sections) {
    (publicHeadings.has(section.heading.toLowerCase()) ? content : gm).push(
      section.body,
    );
  }
  return {
    content: content.join("\n\n"),
    lore: [...gm, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

/** Canonical RPG and D&D NPC routes share one generator and import contract. */
function isRpgNpcGenerator(generatorType?: string) {
  return (
    generatorType === "npc" ||
    generatorType === "rpg-npc-generator" ||
    generatorType === "dnd-npc" ||
    generatorType === "dnd-npc-generator"
  );
}

export function getSourceHandoffEntityType(generatorType?: string) {
  if (generatorType === "faction" || generatorType === "faction-generator")
    return "faction";
  if (generatorType === "bbeg-generator" || isRpgNpcGenerator(generatorType))
    return "character";
  return undefined;
}

export function usesSourceHandoff(generatorType?: string) {
  return getSourceHandoffEntityType(generatorType) !== undefined;
}

function getFactionHandoffLayout(data: GeneratorOutput) {
  // The faction's danger paragraph can repeat its explicitly labelled secret.
  // Keep GM-facing sections and source lore together, not the preview layout.
  // Only the two explicitly public sections are safe to show in the entry body.
  // Model-added headings (including nested headings) stay in GM notes by default.
  const publicHeadings = new Set(["what they control", "what they want"]);
  const publicSections: string[] = [];
  const gmSections: string[] = [];
  for (const section of splitMarkdownSections(data.content)) {
    const heading = section.heading.toLowerCase();
    const sectionLines = section.body.split(/\r?\n/).slice(1);
    const hasAdditionalHeading = sectionLines.some((line, index) => {
      if (/^ {0,3}#{1,6}(?:[ \t]+|$)/.test(line)) return true;
      const previousLine = sectionLines[index - 1];
      return Boolean(
        previousLine?.trim() && /^ {0,3}(?:=+|-+)[ \t]*$/.test(line),
      );
    });
    const isPublic = publicHeadings.has(heading) && !hasAdditionalHeading;
    (isPublic ? publicSections : gmSections).push(section.body);
  }
  return {
    content: publicSections.join("\n\n"),
    lore: [...gmSections, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

export function usesPrivateSummaryHandoff(generatorType?: string) {
  return (
    generatorType === "urban-fantasy-faction" ||
    generatorType === "social-hub" ||
    generatorType === "plot-twist-generator"
  );
}

function getNpcHandoffLayout(data: GeneratorOutput) {
  const lore = data.lore ?? "";
  // Table Card repeats the labelled secret in its body. Keep the original
  // reference notes private and preserve any distinct secret from the body.
  if (!data.content.includes("**Knowledge & Secrets**")) {
    return { content: data.content, lore };
  }
  const secrets: string[] = [];
  const content = extractTableCardSecrets(data.content, secrets);
  const missing = secrets.filter((secret) => !lore.includes(secret));
  return {
    content,
    lore: missing.length
      ? [lore, `### GM-Only Secrets\n${missing.join("\n")}`]
          .filter(Boolean)
          .join("\n\n")
      : lore,
  };
}

/** The reading layout is not the storage or refinement secrecy boundary.
 * Use the trusted route, not generated labels, to preserve the original fields.
 */
function getBaseGeneratorHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
): { content: string; lore: string } {
  if (generatorType === "heist" || generatorType === "magic-system")
    return { content: data.content, lore: data.lore ?? "" };
  if (isRpgNpcGenerator(generatorType)) return getNpcHandoffLayout(data);
  if (getSourceHandoffEntityType(generatorType) === "faction")
    return getFactionHandoffLayout(data);
  return generatorType === "bbeg-generator"
    ? { content: data.content, lore: data.lore ?? "" }
    : generatorType === "dark-fantasy-faction" ||
        generatorType === "vampire-clan"
      ? getDarkOrVampireHandoffLayout(data, generatorType)
      : layout;
}

export function getGeneratorHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
): { content: string; lore: string } {
  if (!data.summary?.trim() && !data.content.trim() && data.lore?.trim()) {
    return { content: "", lore: data.lore };
  }
  if (generatorType === "urban-fantasy-faction") {
    return {
      content: "",
      lore: [data.summary, data.content, data.lore ?? ""]
        .filter(Boolean)
        .join("\n\n"),
    };
  }
  if (generatorType === "social-hub") {
    const layout = getSocialHubHandoffLayout(data);
    return {
      ...layout,
      lore: [data.summary, layout.lore].filter(Boolean).join("\n\n"),
    };
  }
  return getBaseGeneratorHandoffLayout(data, layout, generatorType);
}

export function getGeneratorDocumentLayout(
  generatedData: GeneratorOutput | null,
) {
  if (!generatedData) {
    return { content: "", lore: "" };
  }

  const labels = Array.isArray(generatedData.labels)
    ? generatedData.labels
    : [];
  // Deduplicate the reader-facing column first, so its headings are the ones
  // that win against any later repeat in `lore`.
  const seenHeadings = new Set<string>();
  const routedTableCard = routeTableCardSecrets(
    generatedData.content || "",
    generatedData.lore || "",
    labels.includes("table-card"),
  );
  const gmOnlyBullets = routedTableCard.gmOnlyBullets;
  const rawContent = routedTableCard.content;
  const content = deduplicateMarkdownSections(rawContent, seenHeadings);

  // Nation and magic-system output keep unrecognised lore private. Their
  // stricter routing must win even when the model also supplies another
  // generator's label.
  const rule = labels.includes("nation-generator")
    ? LAYOUT_RULES.find((r) => r.label === "nation-generator")
    : labels.includes("magic-system")
      ? LAYOUT_RULES.find((r) => r.label === "magic-system")
      : LAYOUT_RULES.find((r) => labels.includes(r.label));
  if (!rule) {
    return {
      content,
      lore: appendGmOnlySecrets(
        deduplicateMarkdownSections(routedTableCard.lore, seenHeadings),
        gmOnlyBullets,
      ),
    };
  }

  const splitLore = splitMarkdownSections(routedTableCard.lore);
  // Headingless lore has no sections to route, so it stays in the rail whole —
  // the same passthrough this function has always had for that shape.
  if (splitLore.length === 0) {
    return {
      content,
      lore: appendGmOnlySecrets(routedTableCard.lore, gmOnlyBullets),
    };
  }
  const loreSections = keepFirstOccurrence(splitLore, seenHeadings);

  const mainDocumentSections: string[] = [];
  const railSections: string[] = [];
  const liftedBullets: string[] = [];

  for (const section of loreSections) {
    if (
      !rule.railSections.has(section.heading) &&
      (!rule.unrecognizedLoreToRail ||
        rule.documentSections?.has(section.heading))
    ) {
      mainDocumentSections.push(section.body);
      continue;
    }

    if (rule.documentBullets) {
      const { kept, moved } = extractBullets(
        section.body,
        rule.documentBullets.labels,
      );
      liftedBullets.push(...moved);
      if (kept) railSections.push(kept);
    } else {
      railSections.push(section.body);
    }
  }

  if (liftedBullets.length > 0 && rule.documentBullets) {
    mainDocumentSections.push(
      `### ${rule.documentBullets.heading}\n${liftedBullets.join("\n")}`,
    );
  }

  const lore = railSections.join("\n\n").trim();

  return {
    content: [content, ...mainDocumentSections]
      .filter(Boolean)
      .join("\n\n")
      .trim(),
    lore: appendGmOnlySecrets(lore, gmOnlyBullets),
  };
}

/** The three inhabited-place routes have source GM reference rather than
 * player-ready text in the reading layout's promoted sections. */
export function getInhabitedPlaceHandoffLayout(
  data: GeneratorOutput,
  layout: { content: string; lore: string },
  generatorType?: string,
) {
  if (generatorType === "settlement") {
    return { content: data.content, lore: data.lore ?? "" };
  }
  if (generatorType !== "tavern" && generatorType !== "kingdom") return layout;
  const publicHeadings = new Set(
    generatorType === "tavern"
      ? ["the place", "the people"]
      : ["the realm", "society & culture"],
  );
  const content: string[] = [];
  const gm: string[] = [];
  const sections = splitMarkdownSections(data.content);
  if (sections.length === 0 && data.content.trim()) gm.push(data.content);
  for (const section of sections) {
    (publicHeadings.has(section.heading.toLowerCase()) ? content : gm).push(
      section.body,
    );
  }
  return {
    content: content.join("\n\n"),
    lore: [...gm, data.lore ?? ""].filter(Boolean).join("\n\n"),
  };
}

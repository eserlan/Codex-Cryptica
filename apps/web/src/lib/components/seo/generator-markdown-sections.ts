export interface MarkdownSection {
  heading: string;
  body: string;
}

export function splitMarkdownSections(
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
export function updateMarkdownFence(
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
export function keepFirstOccurrence(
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

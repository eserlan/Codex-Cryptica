/**
 * Names from this session's drafts that the model should not reuse.
 *
 * Takes entity titles plus any faction names in their rendered content, which
 * appear as "- **Name** — ...". The leading article is stripped so "the
 * Obsidian Directorate" also blocks "Obsidian Directorate".
 */
export function collectSessionNames(
  entities: Array<{ title?: string; content?: string }>,
  limit = 24,
): string[] {
  const names = new Set<string>();
  for (const entity of entities) {
    const title = entity.title?.trim();
    if (title) names.add(title);
    for (const match of (entity.content ?? "").matchAll(
      /^### (.+)\n\n\w+, but \w+\./gm,
    )) {
      const name = match[1].replace(/^the\s+/i, "").trim();
      if (name) names.add(name);
    }
  }
  // Most recent first, capped so the prompt does not balloon over a long session.
  return [...names].reverse().slice(0, limit);
}

/**
 * Virtue/vice pairs already used this session.
 *
 * The model pairs archetypes with traits consistently — knowledge-seekers kept
 * coming back as "Curiosity, but Hubris" and devotional factions as "Devotion,
 * but Fanaticism", across genres and under different faction names. The names
 * vary; the characterisation does not.
 */
export function collectSessionTraits(
  entities: Array<{ content?: string }>,
  limit = 12,
): string[] {
  const pairs = new Set<string>();
  for (const entity of entities) {
    for (const match of (entity.content ?? "").matchAll(
      /^### .+\n\n(\w+), but (\w+)\./gm,
    )) {
      pairs.add(`${match[1]}, but ${match[2]}`);
    }
  }
  return [...pairs].reverse().slice(0, limit);
}

import type { ImportDraft } from "./import-draft.js";

/**
 * Picks the batch root: the draft without a `parentReference` that links to
 * the most other batch drafts (earliest wins ties).
 */
export function pickRootIndex(drafts: ImportDraft[]): number {
  if (drafts.length === 1) return 0;
  const linked = indexDraftLinks(drafts);
  let best = -1;
  let bestCount = -1;
  drafts.forEach((draft, i) => {
    if (draft.parentReference) return;
    if (linked[i].size > bestCount) {
      best = i;
      bestCount = linked[i].size;
    }
  });
  return best === -1 ? 0 : best;
}

function* referenceTitles(draft: ImportDraft): Iterable<string> {
  yield* draft.references ?? [];
  for (const match of draft.content.matchAll(/\[\[([^\]]+)\]\]/g)) {
    yield match[1];
  }
}

function indexDraftLinks(drafts: ImportDraft[]): Set<number>[] {
  const titles = new Map<string, number>();
  drafts.forEach((d, i) => titles.set(d.title.toLowerCase(), i));
  const linked = drafts.map(() => new Set<number>());
  drafts.forEach((draft, i) => {
    const link = (title: string | undefined) => {
      const target = title ? titles.get(title.toLowerCase()) : undefined;
      if (target !== undefined && target !== i) linked[i].add(target);
    };
    draft.relationships?.forEach((r) => link(r.title));
    for (const title of referenceTitles(draft)) link(title);
    if (draft.parentReference) {
      const parent = titles.get(draft.parentReference.toLowerCase());
      if (parent !== undefined && parent !== i) linked[parent].add(i);
    }
  });
  return linked;
}

interface ConnectionSpec {
  targetId: string;
  type: string;
  label: string;
}

/** Relationships, explicit references and [[wiki links]] of one draft. */
export function collectConnections(
  draft: ImportDraft,
  sourceId: string,
  titleToId: Map<string, string>,
): Iterable<ConnectionSpec> {
  const found = new Map<string, ConnectionSpec>();
  const queue = (title: string, type: string, label: string) => {
    const targetId = titleToId.get(title.toLowerCase());
    if (!targetId || targetId === sourceId) return;
    found.set(`${targetId}|${type}|${label}`, { targetId, type, label });
  };
  for (const r of draft.relationships ?? []) {
    queue(r.title, r.type ?? "references", r.label ?? r.title);
  }
  for (const title of referenceTitles(draft)) queue(title, "references", title);
  return found.values();
}

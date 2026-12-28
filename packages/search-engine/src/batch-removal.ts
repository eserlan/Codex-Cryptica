/**
 * Batch removal for a FlexSearch document index.
 *
 * FlexSearch removes a document by scanning every term of every field, so
 * replacing N documents costs N full scans. This removes them all in one scan.
 * It relies on FlexSearch internals, which is why it checks their shape first
 * and leaves the index alone if they are not what it expects.
 */

type Slots = (string[] | undefined)[];

interface FieldIndex {
  map: Map<string, Slots>;
  reg: Set<string>;
}

interface DocumentIndex {
  index: Map<string, FieldIndex>;
  reg: Set<string>;
  store: Map<string, unknown>;
}

function isFieldIndex(value: any): value is FieldIndex {
  return (
    value?.map instanceof Map &&
    value.reg instanceof Set &&
    value.fastupdate === false &&
    !value.depth
  );
}

function isDocumentIndex(value: any): value is DocumentIndex {
  return (
    value?.index instanceof Map &&
    value.reg instanceof Set &&
    value.store instanceof Map &&
    !value.tag &&
    [...value.index.values()].every(isFieldIndex)
  );
}

/** Removes ids from one term's rank slots. Returns whether any id is left. */
function pruneSlots(slots: Slots, removed: ReadonlySet<string>): boolean {
  let hasIds = false;
  for (let slot = 0; slot < slots.length; slot++) {
    const ids = slots[slot];
    if (!ids) continue;
    let kept = 0;
    for (const id of ids) {
      if (!removed.has(id)) ids[kept++] = id;
    }
    ids.length = kept;
    if (kept > 0) hasIds = true;
    else delete slots[slot];
  }
  return hasIds;
}

/**
 * Removes the given documents if at least two of them are indexed. Returns
 * false when nothing was removed; adding a document then replaces it as usual.
 */
export function removeDocuments(
  document: unknown,
  ids: Iterable<string>,
): boolean {
  if (!isDocumentIndex(document)) return false;

  const removed = new Set<string>();
  for (const id of ids) {
    if (document.reg.has(id)) removed.add(id);
  }
  if (removed.size < 2) return false;

  for (const field of document.index.values()) {
    for (const [term, slots] of field.map) {
      if (!pruneSlots(slots, removed)) field.map.delete(term);
    }
    for (const id of removed) field.reg.delete(id);
  }
  for (const id of removed) {
    document.reg.delete(id);
    document.store.delete(id);
  }
  return true;
}

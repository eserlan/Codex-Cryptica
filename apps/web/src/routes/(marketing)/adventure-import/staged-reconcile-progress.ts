/** Dependency-free progress phase, embedded in the copyable reconciler.
 * Uses the enclosing reconcileManifests context so the script needs no imports. */
export const RECONCILE_PROGRESS_SOURCE = `  function validateProgress() {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const label = "part " + (i + 1);
      for (let idx = 0; idx < part.completed.length; idx++) {
        const item = part.completed[idx];
        if (!isObject(item) || typeof item.section !== "string" || item.section.length === 0 || typeof item.file !== "string" || item.file.length === 0 || !isObject(item.counts)) {
          add(label + " completed[" + idx + "]: must have section, file and counts");
        } else {
          checkAllowedKeys(item, allowedCompletedKeys, label + " completed[" + idx + "]");
          for (const [col, count] of Object.entries(item.counts)) {
            if (!collections.has(col) || !Number.isInteger(count) || count < 0) {
              add(label + " completed[" + idx + "]: invalid counts entry " + quoted(col));
            }
          }
        }
      }
      for (let idx = 0; idx < part.pending.length; idx++) {
        const item = part.pending[idx];
        if (!isObject(item) || typeof item.id !== "string" || item.id.length === 0 || typeof item.referencedBy !== "string" || item.referencedBy.length === 0 || typeof item.expectedIn !== "string" || item.expectedIn.length === 0) {
          add(label + " pending[" + idx + "]: must have id, referencedBy and expectedIn");
        } else {
          checkAllowedKeys(item, allowedPendingKeys, label + " pending[" + idx + "]");
        }
      }
      for (let idx = 0; idx < part.gaps.length; idx++) {
        const item = part.gaps[idx];
        if (!isObject(item) || typeof item.note !== "string") {
          add(label + " gaps[" + idx + "]: must have a note string");
        } else {
          checkAllowedKeys(item, allowedGapKeys, label + " gaps[" + idx + "]");
          if (item.section !== undefined && (typeof item.section !== "string" || item.section.length === 0)) {
            add(label + " gaps[" + idx + "]: section must be a non-empty string");
          }
          if (item.anchor !== undefined && (typeof item.anchor !== "string" || item.anchor.length === 0)) {
            add(label + " gaps[" + idx + "]: anchor must be a non-empty string");
          }
          if (item.pages !== undefined) {
            if (!isObject(item.pages)) {
              add(label + " gaps[" + idx + "]: pages must have integer from and to");
            } else {
              checkAllowedKeys(item.pages, allowedPageRangeKeys, label + " gaps[" + idx + "] pages");
              if (!Number.isInteger(item.pages.from) || !Number.isInteger(item.pages.to) || item.pages.from < 1 || item.pages.to < item.pages.from || (isPaginated && item.pages.to > firstPageCount)) {
                add(label + " gaps[" + idx + "]: invalid page range");
              }
            }
          }
        }
      }
    }


  }`;

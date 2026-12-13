/** Dependency-free sections phase, embedded in the copyable reconciler.
 * Uses the enclosing reconcileManifests context so the script needs no imports. */
export const RECONCILE_SECTIONS_SOURCE = `  function collectSections() {
    const sectionKeys = new Map();
    const chunkFiles = new Map();
    const ownedIds = new Map();
    const allSections = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const label = "part " + (i + 1);
      for (let sIdx = 0; sIdx < part.sections.length; sIdx++) {
        const section = part.sections[sIdx];
        if (!isObject(section)) {
          add(label + " section " + (sIdx + 1) + ": must be an object");
          continue;
        }
        const sLabel = typeof section.key === "string" && section.key.length > 0 ? quoted(section.key) : String(sIdx + 1);
        checkAllowedKeys(section, allowedSectionKeys, label + " section " + sLabel);
        if (typeof section.key !== "string" || section.key.length === 0) {
          add(label + " section " + (sIdx + 1) + ": missing non-empty key");
        } else if (sectionKeys.has(section.key)) {
          add("duplicate section key " + quoted(section.key) + " in " + label + " (already in part " + (sectionKeys.get(section.key) + 1) + ")");
        } else {
          sectionKeys.set(section.key, i);
        }

        if (typeof section.title !== "string") add(label + " section " + sLabel + ": title must be a string");
        if (typeof section.idPrefix !== "string") add(label + " section " + sLabel + ": idPrefix must be a string");
        if (typeof section.chunkFile !== "string" || section.chunkFile.length === 0) {
          add(label + " section " + sLabel + ": missing non-empty chunkFile");
        } else if (chunkFiles.has(section.chunkFile)) {
          add("duplicate chunkFile " + quoted(section.chunkFile) + " in " + label + " (already in part " + (chunkFiles.get(section.chunkFile) + 1) + ")");
        } else {
          chunkFiles.set(section.chunkFile, i);
        }

        const hasPages = section.pages !== undefined;
        const hasAnchor = section.anchor !== undefined;
        if (hasPages && hasAnchor) {
          add(label + " section " + sLabel + ": must have pages or anchor, not both");
        } else if (isPaginated) {
          if (!hasPages) {
            add(label + " section " + sLabel + ": missing pages for a paginated source");
          } else if (!isObject(section.pages)) {
            add(label + " section " + sLabel + ": pages must have integer from and to");
          } else {
            checkAllowedKeys(section.pages, allowedPageRangeKeys, label + " section " + sLabel + " pages");
            if (!Number.isInteger(section.pages.from) || !Number.isInteger(section.pages.to)) {
              add(label + " section " + sLabel + ": pages must have integer from and to");
            }
          }
        } else if (!hasAnchor || typeof section.anchor !== "string" || section.anchor.length === 0) {
          add(label + " section " + sLabel + ": unpaginated section requires a non-empty anchor");
        }

        const actualCounts = {};
        if (!Array.isArray(section.owns)) {
          add(label + " section " + sLabel + ": owns must be an array");
        } else {
          for (let oIdx = 0; oIdx < section.owns.length; oIdx++) {
            const entry = section.owns[oIdx];
            if (!isObject(entry)) {
              add(label + " section " + sLabel + " owns[" + oIdx + "]: must be an object");
              continue;
            }
            const entryLabel = label + " section " + sLabel + " owned id " + quoted(entry.id || oIdx);
            checkAllowedKeys(entry, allowedOwnsKeys, entryLabel);
            if (typeof entry.id !== "string" || entry.id.length === 0) {
              add(label + " section " + sLabel + " owns[" + oIdx + "]: missing non-empty id");
            } else if (ownedIds.has(entry.id)) {
              const prev = ownedIds.get(entry.id);
              add("duplicate owned id " + quoted(entry.id) + " in " + label + " section " + sLabel + " (already owned by section " + quoted(prev.sectionKey) + " in part " + (prev.partIndex + 1) + ")");
            } else if (typeof section.key === "string" && section.key.length > 0) {
              ownedIds.set(entry.id, { sectionKey: section.key, partIndex: i, collection: entry.collection });
            }

            if (typeof entry.collection !== "string" || !collections.has(entry.collection)) {
              add(entryLabel + ": invalid collection " + quoted(entry.collection));
            } else {
              actualCounts[entry.collection] = (actualCounts[entry.collection] || 0) + 1;
            }

            const hasPage = entry.page !== undefined;
            const hasEntryAnchor = entry.anchor !== undefined;
            if (hasPage && hasEntryAnchor) {
              add(entryLabel + ": must have page or anchor, not both");
            } else if (isPaginated) {
              if (isObject(section.pages) && Number.isInteger(section.pages.from) && Number.isInteger(section.pages.to)) {
                if (!Number.isInteger(entry.page) || entry.page < section.pages.from || entry.page > section.pages.to) {
                  add("owned id " + quoted(entry.id) + " in section " + sLabel + " has page " + quoted(entry.page) + " outside section range " + section.pages.from + "-" + section.pages.to);
                }
              } else if (!Number.isInteger(entry.page) || entry.page < 1) {
                add(entryLabel + ": page must be a positive integer");
              }
            } else if (!hasEntryAnchor || typeof entry.anchor !== "string" || entry.anchor.length === 0) {
              add("owned id " + quoted(entry.id || oIdx) + " in unpaginated section " + sLabel + " requires a non-empty anchor");
            }
          }
        }

        if (!isObject(section.expectedCounts)) {
          add(label + " section " + sLabel + ": expectedCounts must be an object");
        } else {
          for (const [col, count] of Object.entries(section.expectedCounts)) {
            if (!collections.has(col) || !Number.isInteger(count) || count < 0) {
              add(label + " section " + sLabel + ": invalid expectedCounts entry " + quoted(col));
            }
          }
          if (Array.isArray(section.owns)) {
            for (const col of collections) {
              const actual = actualCounts[col] || 0;
              const expected = section.expectedCounts[col] === undefined ? 0 : section.expectedCounts[col];
              if (Number.isInteger(expected) && expected >= 0 && actual !== expected) {
                add(label + " section " + sLabel + ": expectedCounts." + col + " is " + expected + ", but owns has " + actual + " " + col + " entry(s)");
              }
            }
          }
        }

        allSections.push({ section, partIndex: i });
      }
    }

    return { sectionKeys, ownedIds, allSections };
  }`;

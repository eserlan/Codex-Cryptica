/** Dependency-free coverage phase, embedded in the copyable reconciler.
 * Uses the enclosing reconcileManifests context so the script needs no imports. */
export const RECONCILE_COVERAGE_SOURCE = `  function validateCoverage() {
    const seenUnreadable = new Set();
    const validCoverageRanges = [];
    for (let i = 0; i < parts.length; i++) {
      const label = "part " + (i + 1);
      const unreadable = parts[i].source.unreadable;
      for (let idx = 0; idx < unreadable.length; idx++) {
        const range = unreadable[idx];
        if (!isObject(range)) {
          add(label + " unreadable[" + idx + "]: must be an object");
          continue;
        }
        if (range.note !== undefined && typeof range.note !== "string") {
          add(label + " unreadable[" + idx + "]: note must be a string");
        }
        const hasRange = range.from !== undefined || range.to !== undefined;
        const hasAnchor = range.anchor !== undefined;
        if (hasRange && hasAnchor) {
          add(label + " unreadable[" + idx + "]: must have from/to or anchor, not both");
        } else if (hasRange) {
          checkAllowedKeys(range, allowedUnreadableRangeKeys, label + " unreadable[" + idx + "]");
          if (!isPaginated) {
            add(label + " unreadable[" + idx + "]: page range is invalid on an unpaginated source");
          } else if (!Number.isInteger(range.from) || !Number.isInteger(range.to) || range.from < 1 || range.to < range.from || range.to > firstPageCount) {
            add(label + " unreadable range " + (idx + 1) + " (" + range.from + "-" + range.to + ") is outside 1.." + firstPageCount + " or reversed");
          } else {
            const rangeKey = stableJson(range);
            if (!seenUnreadable.has(rangeKey)) {
              seenUnreadable.add(rangeKey);
              validCoverageRanges.push({
                from: range.from,
                to: range.to,
                kind: "unreadable",
                partIndex: i,
                label: "unreadable range (part " + (i + 1) + ", pages " + formatRange(range.from, range.to) + ")",
              });
            }
          }
        } else {
          checkAllowedKeys(range, allowedUnreadableAnchorKeys, label + " unreadable[" + idx + "]");
          if (typeof range.anchor !== "string" || range.anchor.length === 0) {
            add(label + " unreadable[" + idx + "]: must have from/to or a non-empty anchor");
          }
        }
      }
    }

    if (isPaginated) {
      const pageCount = firstPageCount;
      for (const { section, partIndex } of allSections) {
        if (!isObject(section.pages) || !Number.isInteger(section.pages.from) || !Number.isInteger(section.pages.to)) continue;
        const { from, to } = section.pages;
        if (from < 1 || to < from || to > pageCount) {
          add("section " + quoted(section.key) + " in part " + (partIndex + 1) + " has page range " + from + "-" + to + " outside 1.." + pageCount + " or reversed");
        } else {
          validCoverageRanges.push({
            from,
            to,
            kind: "section",
            partIndex,
            label: "section " + quoted(section.key) + " (part " + (partIndex + 1) + ", pages " + formatRange(from, to) + ")",
          });
        }
      }

      validCoverageRanges.sort((a, b) => a.from - b.from || a.to - b.to || (a.kind === b.kind ? a.partIndex - b.partIndex : a.kind === "section" ? -1 : 1));
      if (validCoverageRanges.length > 1) {
        let maxPrev = validCoverageRanges[0];
        for (let i = 1; i < validCoverageRanges.length; i++) {
          const curr = validCoverageRanges[i];
          if (curr.from <= maxPrev.to) {
            add("overlapping page range: " + maxPrev.label + " overlaps " + curr.label);
          }
          if (curr.to > maxPrev.to) maxPrev = curr;
        }
      }

      let nextPage = 1;
      for (const range of validCoverageRanges) {
        if (range.from > nextPage) {
          add("uncovered page gap: pages " + formatRange(nextPage, range.from - 1) + " are not covered by any section or source.unreadable");
        }
        nextPage = Math.max(nextPage, range.to + 1);
      }
      if (nextPage <= pageCount) {
        add("uncovered page gap: pages " + formatRange(nextPage, pageCount) + " are not covered by any section or source.unreadable");
      }
    }


  }`;

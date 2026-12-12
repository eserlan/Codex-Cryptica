/** Dependency-free shared-ids phase, embedded in the copyable reconciler.
 * Uses the enclosing reconcileManifests context so the script needs no imports. */
export const RECONCILE_SHARED_IDS_SOURCE = `  function mergeSharedIds() {
    const sharedById = new Map();
    const mergedSharedIds = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const label = "part " + (i + 1);
      for (let idx = 0; idx < part.sharedIds.length; idx++) {
        const shared = part.sharedIds[idx];
        if (!isObject(shared)) {
          add(label + " sharedIds[" + idx + "]: must be an object");
          continue;
        }
        checkAllowedKeys(shared, allowedSharedKeys, label + " sharedIds[" + idx + "]");
        if (typeof shared.id !== "string" || shared.id.length === 0) {
          add(label + " sharedIds[" + idx + "]: missing non-empty id");
          continue;
        }
        if (typeof shared.collection !== "string" || !collections.has(shared.collection)) {
          add(label + " shared id " + quoted(shared.id) + ": invalid collection " + quoted(shared.collection));
        }
        if (typeof shared.owner !== "string" || shared.owner.length === 0) {
          add(label + " shared id " + quoted(shared.id) + ": missing non-empty owner");
          continue;
        }
        const prev = sharedById.get(shared.id);
        if (prev) {
          if (prev.entry.owner !== shared.owner) {
            add("conflicting sharedIds entry for " + quoted(shared.id) + " in " + label + ": owner " + quoted(shared.owner) + " conflicts with owner " + quoted(prev.entry.owner) + " in part " + (prev.partIndex + 1));
          } else if (prev.entry.collection !== shared.collection) {
            add("conflicting sharedIds entry for " + quoted(shared.id) + " in " + label + ": collection " + quoted(shared.collection) + " conflicts with collection " + quoted(prev.entry.collection) + " in part " + (prev.partIndex + 1));
          }
          continue;
        }
        sharedById.set(shared.id, { entry: shared, partIndex: i });
        mergedSharedIds.push(clone(shared));
      }
    }
    for (const { entry: shared } of sharedById.values()) {
      if (!sectionKeys.has(shared.owner)) {
        add("shared id " + quoted(shared.id) + " references unknown owner section " + quoted(shared.owner));
        continue;
      }
      const owned = ownedIds.get(shared.id);
      if (!owned || owned.sectionKey !== shared.owner) {
        add("shared id " + quoted(shared.id) + " names owner " + quoted(shared.owner) + ", which does not own it (owned by " + quoted(owned ? owned.sectionKey : "nobody") + ")");
      } else if (owned.collection !== shared.collection) {
        add("shared id " + quoted(shared.id) + " has collection " + quoted(shared.collection) + ", but owner section " + quoted(shared.owner) + " owns it in " + quoted(owned.collection));
      }
    }

    return mergedSharedIds;
  }`;

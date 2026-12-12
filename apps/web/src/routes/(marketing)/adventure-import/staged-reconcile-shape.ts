/** Dependency-free shape phase, embedded in the copyable reconciler.
 * Uses the enclosing reconcileManifests context so the script needs no imports. */
export const RECONCILE_SHAPE_SOURCE = `  function validatePartShapes() {
    let coreShapeValid = true;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const label = "part " + (i + 1);
      if (!isObject(part)) {
        add(label + ": must be a JSON object");
        coreShapeValid = false;
        continue;
      }
      if (part.kind !== "codex-cryptica.adventure-checkpoint" || part.manifestVersion !== 1) {
        add(label + ': invalid manifest; expected kind "codex-cryptica.adventure-checkpoint" and manifestVersion 1');
        coreShapeValid = false;
        continue;
      }
      checkAllowedKeys(part, allowedTopKeys, label);
      if (part.status !== "partial") {
        add(label + ': status must be "partial" for Stage 1a part manifests (got ' + quoted(part.status) + ")");
      }
      if (!isObject(part.metadata)) {
        add(label + ": metadata must be an object");
        coreShapeValid = false;
      } else {
        for (const key of requiredMeta) {
          if (part.metadata[key] === undefined) add(label + ": metadata is missing " + key);
        }
        checkAllowedKeys(part.metadata, allowedMeta, label + " metadata");
        for (const key of ["formatVersion", "id", "title", "version"]) {
          if (part.metadata[key] !== undefined && typeof part.metadata[key] !== "string") {
            add(label + ": metadata." + key + " must be a string");
          }
        }
        if (part.metadata.premise !== undefined && !isObject(part.metadata.premise)) {
          add(label + ": metadata.premise must be an object");
        }
        if (part.metadata.source !== undefined && !isObject(part.metadata.source)) {
          add(label + ": metadata.source must be an object");
        }
        if (part.metadata.description !== undefined && typeof part.metadata.description !== "string") {
          add(label + ": metadata.description must be a string");
        }
        if (part.metadata.extensions !== undefined && !isObject(part.metadata.extensions)) {
          add(label + ": metadata.extensions must be an object");
        }
      }
      if (!isObject(part.source)) {
        add(label + ": source must be an object");
        coreShapeValid = false;
      } else {
        checkAllowedKeys(part.source, allowedSourceKeys, label + " source");
        if (typeof part.source.fileName !== "string") add(label + ": source.fileName must be a string");
        if (part.source.pageCount !== null && (!Number.isInteger(part.source.pageCount) || part.source.pageCount < 1)) {
          add(label + ": source.pageCount must be a positive integer or null");
          coreShapeValid = false;
        }
        if (!Array.isArray(part.source.unreadable)) {
          add(label + ": source.unreadable must be an array");
          coreShapeValid = false;
        }
      }
      for (const field of arrayFields) {
        if (!Array.isArray(part[field])) {
          add(label + ": " + field + " must be an array");
          coreShapeValid = false;
        }
      }
    }

    return coreShapeValid;
  }`;

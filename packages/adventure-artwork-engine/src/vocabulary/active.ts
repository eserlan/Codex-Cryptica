import { compileArtworkVocabulary, type ArtworkVocabulary } from "./compile";
import { BUNDLED_ARTWORK_VOCABULARY } from "./bundled";

let bundled: ArtworkVocabulary | undefined;
let active: ArtworkVocabulary | undefined;

/** The vocabulary shipped in the code, compiled on first use. */
export function getBundledArtworkVocabulary(): ArtworkVocabulary {
  return (bundled ??= compileArtworkVocabulary(BUNDLED_ARTWORK_VOCABULARY, {
    bundled: true,
  }));
}

/** Every cue helper reads this. It is the bundled vocabulary unless one is set. */
export function getActiveArtworkVocabulary(): ArtworkVocabulary {
  return active ?? getBundledArtworkVocabulary();
}

export function setActiveArtworkVocabulary(vocabulary: ArtworkVocabulary) {
  active = vocabulary;
}

/** Back to the bundled vocabulary, for test teardown. */
export function resetActiveArtworkVocabulary() {
  active = undefined;
}

/**
 * Runs a synchronous function under another vocabulary and restores the
 * previous one afterwards, even if it throws. An async callback is refused:
 * the vocabulary is process-wide, so a scope must not span an await.
 */
export function withArtworkVocabulary<T>(
  vocabulary: ArtworkVocabulary,
  fn: () => T,
): T {
  const previous = active;
  active = vocabulary;
  try {
    const result = fn();
    if (
      result !== null &&
      (typeof result === "object" || typeof result === "function") &&
      typeof (result as { then?: unknown }).then === "function"
    )
      throw new TypeError("withArtworkVocabulary needs a synchronous function");
    return result;
  } finally {
    active = previous;
  }
}

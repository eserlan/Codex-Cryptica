import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareAscii,
  extractValidatedAnswerMetadata,
  isDiscoverableMetadataFile,
  type AnswerMetadataDiscoveryResult,
  type AnswerMetadataModule,
} from "./discover-shared";

const require = createRequire(import.meta.url);
// Joined as plain segments: `new URL("./pages…", import.meta.url)` reads as an
// import of the barrel module to static analysis, which reports a false cycle.
const METADATA_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "pages",
  "metadata",
);

/** Discovers and validates all per-slug answer metadata via Node fs. */
export function discoverAnswerMetadata(): AnswerMetadataDiscoveryResult {
  const fileNames = readdirSync(METADATA_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isDiscoverableMetadataFile(entry.name))
    .map((entry) => entry.name)
    .sort(compareAscii);

  return extractValidatedAnswerMetadata(
    fileNames.map((fileName) => ({
      fileName,
      module: require(
        path.join(METADATA_DIR, fileName),
      ) as AnswerMetadataModule,
    })),
  );
}

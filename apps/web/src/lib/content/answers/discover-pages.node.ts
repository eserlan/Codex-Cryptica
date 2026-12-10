import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  compareAscii,
  extractValidatedAnswerPages,
  isDiscoverableAnswerFile,
} from "./discover-shared";
import type { AnswerConfigInput } from "./schema";

const require = createRequire(import.meta.url);
// Joined as plain segments: `new URL("./pages…", import.meta.url)` reads as an
// import of the barrel module to static analysis, which reports a false cycle.
const PAGES_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "pages",
);

/** Discovers and validates all published answer page configs via Node fs. */
export function discoverAnswerPages(): AnswerConfigInput[] {
  const fileNames = readdirSync(PAGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isDiscoverableAnswerFile(entry.name))
    .map((entry) => entry.name)
    .sort(compareAscii);

  return extractValidatedAnswerPages(
    fileNames.map((fileName) => ({
      fileName,
      module: require(path.join(PAGES_DIR, fileName)) as Record<
        string,
        AnswerConfigInput | undefined
      >,
    })),
  );
}

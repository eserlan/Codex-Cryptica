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
const PAGES_DIR = fileURLToPath(new URL("./pages", import.meta.url));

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

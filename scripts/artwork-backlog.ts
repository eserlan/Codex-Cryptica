#!/usr/bin/env bun
/** Read-only developer curation. Does not fetch, post, generate or upload. */
import { parseArgs } from "node:util";
import {
  buildArtworkBacklog,
  CURATION_ACTIONS,
  parseCurationReviews,
  type ArtworkBacklogOptions,
  type CurationAction,
} from "../packages/adventure-artwork-engine/src/curation-backlog";
import {
  isDemandType,
  isDemandGenre,
} from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { artworkBacklogMarkdown } from "./artwork-backlog-markdown";
import {
  loadArtworkCatalogue,
  readArtworkDemandRows,
  readArtworkJson,
} from "./artwork-demand-files";

const HELP = `Usage:
  bun scripts/artwork-backlog.ts [options] <anonymous-demand-export.json> [...]

--catalogue <file>         Validated public catalogue (default: checked-in seed)
--format json|markdown     JSON default; markdown for human review
--type <type>              Filter proposal/review lists (location/npc/monster/scene/atmosphere)
--genre <genre>            Filter proposal/review lists by supported genre
--reason <action>          Filter proposal/review lists: ${CURATION_ACTIONS.join(", ")}
--limit <1..100>           Max proposed assets (default 10)
--min-observations <n>     Minimum coverable observations (default 5)
--reviews <file>           Local JSON map: proposal key -> pending/approved/deferred/rejected
--help                     This help

Read-only and offline; totals describe the supplied sample, not population demand.
Current-matcher semantic rows only drive new image proposals. No AI or writes.
`;

function filterType(value?: string) {
  if (value === undefined) return undefined;
  if (!isDemandType(value)) throw new Error("Invalid type");
  return value;
}
function filterGenre(value?: string) {
  if (value === undefined) return undefined;
  if (!isDemandGenre(value)) throw new Error("Invalid genre");
  return value;
}
function filterReason(value?: string): CurationAction | undefined {
  if (value === undefined) return undefined;
  const action = CURATION_ACTIONS.find((action) => action === value);
  if (!action) throw new Error("Invalid action");
  return action;
}
function formatOf(value?: string) {
  if (value === undefined || value === "json") return "json";
  if (value === "markdown") return value;
  throw new Error("Invalid format");
}
function optionalInteger(value?: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value)) throw new Error("Invalid integer");
  return Number(value);
}

function parseOptions(args: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      catalogue: { type: "string" },
      format: { type: "string" },
      type: { type: "string" },
      genre: { type: "string" },
      reason: { type: "string" },
      limit: { type: "string" },
      "min-observations": { type: "string" },
      reviews: { type: "string" },
    },
  });
  if (values.help) return { help: true as const };
  if (!positionals.length) throw new Error("Missing export");
  const options: ArtworkBacklogOptions = {
    type: filterType(values.type),
    genre: filterGenre(values.genre),
    reason: filterReason(values.reason),
    limit: optionalInteger(values.limit),
    minObservations: optionalInteger(values["min-observations"]),
  };
  return {
    help: false as const,
    files: positionals,
    catalogue: values.catalogue,
    reviews: values.reviews,
    format: formatOf(values.format),
    options,
  };
}

async function readReviews(file?: string) {
  return file ? parseCurationReviews(await readArtworkJson(file)) : {};
}

async function main(args: readonly string[]) {
  const parsed = parseOptions(args);
  if (parsed.help) {
    console.log(HELP);
    return;
  }
  const { assets, catalogue } = await loadArtworkCatalogue(parsed.catalogue);
  const rows = await readArtworkDemandRows(parsed.files);
  const reviews = await readReviews(parsed.reviews);
  const report = buildArtworkBacklog(rows, assets, catalogue, {
    ...parsed.options,
    reviews,
  });
  console.log(
    parsed.format === "markdown"
      ? artworkBacklogMarkdown(report)
      : JSON.stringify(report, null, 2),
  );
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch {
    // Never echo private paths, input text, or raw validation details.
    console.error(
      "Unable to build artwork backlog. Check input format and arguments.\n" +
        HELP,
    );
    process.exitCode = 1;
  }
}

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
import {
  prioritiseArtworkDemand,
  type DemandPriorityFilters,
} from "../packages/adventure-artwork-engine/src/demand-priority-rows";
import type { ReplayVocabularies } from "../packages/adventure-artwork-engine/src/demand-replay";
import { UNMET_QUALITIES } from "../packages/adventure-artwork-engine/src/demand-priority";
import { ARTWORK_DEMAND_GENRES } from "../packages/adventure-artwork-engine/src/demand-telemetry";
import { artworkBacklogMarkdown } from "./artwork-backlog-markdown";
import { artworkPriorityMarkdown } from "./artwork-priority-markdown";
import {
  loadArtworkCatalogue,
  loadArtworkVocabularies,
  readArtworkDemandExport,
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
--vocabulary <file>        Reviewed vocabulary document that rows may name (repeatable).
                           Rows naming any other vocabulary are counted, never judged.
--help                     This help

Unmet-demand ranking (needs a v4 export; same calculation as Admin):
--priority                 Rank opportunities instead of building proposals
--origin <origin>          public-generator or adventure
--requested-genre <genre>  Requested genre before substitution, e.g. cyberpunk
--quality <quality>        missing, fallback, partial or exact
--weight-generated <n>     Weight for generated observations (default 1)
--weight-encountered <n>   Weight for encountered observations (default 3)
--limit <1..100>           Length of the top lists (default 20)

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
function optionalNumber(value?: string): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+(\.\d+)?$/.test(value)) throw new Error("Invalid number");
  return Number(value);
}
function oneOf<T extends string>(allowed: readonly T[], value?: string) {
  if (value === undefined) return undefined;
  const found = allowed.find((item) => item === value);
  if (!found) throw new Error("Invalid option");
  return found;
}
function priorityFilters(values: Record<string, unknown>) {
  const filters: DemandPriorityFilters = {
    origin: oneOf(["public-generator", "adventure"], values.origin as string),
    type: filterType(values.type as string | undefined),
    requestedGenre: oneOf(
      ARTWORK_DEMAND_GENRES,
      values["requested-genre"] as string,
    ),
    quality: oneOf(UNMET_QUALITIES, values.quality as string),
  };
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined),
  ) as DemandPriorityFilters;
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
      vocabulary: { type: "string", multiple: true, default: [] },
      priority: { type: "boolean" },
      origin: { type: "string" },
      "requested-genre": { type: "string" },
      quality: { type: "string" },
      "weight-generated": { type: "string" },
      "weight-encountered": { type: "string" },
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
  const priority = values.priority
    ? {
        filters: priorityFilters(values),
        limit: optionalInteger(values.limit),
        weights: {
          generated: optionalNumber(values["weight-generated"]),
          encountered: optionalNumber(values["weight-encountered"]),
        },
      }
    : null;
  return {
    help: false as const,
    priority,
    files: positionals,
    catalogue: values.catalogue,
    reviews: values.reviews,
    vocabularies: values.vocabulary,
    format: formatOf(values.format),
    options,
  };
}

async function readReviews(file?: string) {
  return file ? parseCurationReviews(await readArtworkJson(file)) : {};
}

type Parsed = Exclude<ReturnType<typeof parseOptions>, { help: true }>;
type Catalogue = Awaited<ReturnType<typeof loadArtworkCatalogue>>;

function priorityOutput(
  parsed: Parsed,
  rows: unknown[],
  loaded: Catalogue,
  vocabularies: ReplayVocabularies,
  identityDemand?: unknown,
) {
  const report = prioritiseArtworkDemand(
    rows,
    loaded.assets,
    loaded.catalogue,
    { ...parsed.priority!, identityDemand },
    vocabularies,
  );
  return parsed.format === "markdown"
    ? artworkPriorityMarkdown(report)
    : JSON.stringify(report, null, 2);
}

async function backlogOutput(
  parsed: Parsed,
  rows: unknown[],
  loaded: Catalogue,
  vocabularies: ReplayVocabularies,
  identityDemand?: unknown,
) {
  const reviews = await readReviews(parsed.reviews);
  const report = buildArtworkBacklog(rows, loaded.assets, loaded.catalogue, {
    ...parsed.options,
    reviews,
    vocabularies,
    identityDemand,
  });
  return parsed.format === "markdown"
    ? artworkBacklogMarkdown(report)
    : JSON.stringify(report, null, 2);
}

async function main(args: readonly string[]) {
  const parsed = parseOptions(args);
  if (parsed.help) {
    console.log(HELP);
    return;
  }
  const loaded = await loadArtworkCatalogue(parsed.catalogue);
  const demandExport = await readArtworkDemandExport(parsed.files);
  if (demandExport.identityDemandWarning) {
    console.error(demandExport.identityDemandWarning);
  }
  const vocabularies = await loadArtworkVocabularies(parsed.vocabularies);
  console.log(
    parsed.priority
      ? priorityOutput(
          parsed,
          demandExport.rows,
          loaded,
          vocabularies,
          demandExport.identityDemand,
        )
      : await backlogOutput(
          parsed,
          demandExport.rows,
          loaded,
          vocabularies,
          demandExport.identityDemand,
        ),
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

import type { ArtworkAsset } from "./catalogue";
import { matchedFallbackGenre } from "./genres";
import type {
  ArtworkDemandGenre,
  ClassifiedArtworkDemand,
} from "./demand-telemetry";

export const ORIGIN_DEMAND_PROTOCOL = 4;
export type RequestedGenre = ArtworkDemandGenre;
interface Attribution {
  origin: "adventure" | "public-generator";
  signalKind: "encountered" | "generated";
  requestedGenre: RequestedGenre | null;
}
export type OriginDemand = ClassifiedArtworkDemand &
  Attribution & { matchedGenre: ArtworkDemandGenre | null };

function supportedAttribution(
  value: Attribution,
  base: ClassifiedArtworkDemand,
) {
  if (value.origin === "adventure") return value.signalKind === "encountered";
  return (
    value.origin === "public-generator" &&
    value.signalKind === "generated" &&
    value.requestedGenre !== null &&
    base.displayStatus === "not-observed" &&
    (base.selectionSource === "none" || base.selectionSource === "catalogue")
  );
}

/** True when the requested genre maps to the evaluation genre by a reviewed rule. */
export function reviewedMapping(
  request: RequestedGenre | null,
  base: Pick<ClassifiedArtworkDemand, "genre" | "type">,
) {
  return (
    request === null ||
    request === base.genre ||
    matchedFallbackGenre(request, [base.genre], base.type) === base.genre
  );
}

function selectedGenre(base: ClassifiedArtworkDemand, asset?: ArtworkAsset) {
  if (!asset || base.selectionSource === "override") return null;
  if (asset.genres.includes(base.genre)) return base.genre;
  if (asset.type === "atmosphere" && asset.genres.includes("neutral"))
    return "neutral";
  return matchedFallbackGenre(base.genre, asset.genres, base.type);
}

/** Only extend a validated classified projection. Record the matching rule, never a genre inferred from tag order. */
export function attributeDemand(
  base: ClassifiedArtworkDemand,
  asset: ArtworkAsset | undefined,
  context: Attribution,
): OriginDemand | null {
  if (
    !supportedAttribution(context, base) ||
    !reviewedMapping(context.requestedGenre, base)
  )
    return null;
  const matchedGenre = selectedGenre(base, asset);
  if (base.selectionSource === "catalogue" && !matchedGenre) return null;
  const { origin, signalKind, requestedGenre } = context;
  const { npcIdentity, ...classifiedBase } = base;
  const preserveIdentity =
    npcIdentity !== undefined &&
    origin === "public-generator" &&
    signalKind === "generated" &&
    classifiedBase.type === "npc" &&
    classifiedBase.displayStatus === "not-observed";
  return {
    ...classifiedBase,
    origin,
    signalKind,
    requestedGenre,
    matchedGenre,
    ...(preserveIdentity ? { npcIdentity } : {}),
  };
}

type Assessment = Pick<
  OriginDemand,
  | "outcome"
  | "gap"
  | "selectionSource"
  | "displayStatus"
  | "requestedGenre"
  | "genre"
  | "matchedGenre"
>;
/** Derived independently of raw suitability and any operator-assigned weight. */
export function effectiveQuality(row: Assessment) {
  if (
    row.displayStatus !== "not-observed" ||
    row.selectionSource === "private" ||
    row.selectionSource === "override"
  )
    return "excluded";
  if (row.gap === "catalogue-gap") {
    if (row.outcome === "fallback") return "fallback";
    if (row.outcome === "catalogue-gap") return "missing";
  }
  if (row.gap !== "none") return "excluded";
  if (row.outcome === "partial") return "partial";
  if (row.outcome !== "exact") return "excluded";
  return (row.requestedGenre ?? row.genre) === row.matchedGenre
    ? "exact"
    : "partial";
}

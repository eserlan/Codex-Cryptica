import {
  NPC_COLLECTION_SUMMARY_MAX_CHARS,
  type AdminNpcVisualIdentity,
} from "../../schema/src/admin-artwork";
import {
  extractExplicitPortraitConstraints,
  type PortraitProposalInput,
} from "./portrait-diversity-roles";

export interface PortraitCollectionAssetLike {
  readonly id: string;
  readonly type: string;
  readonly genres: readonly string[];
  readonly primaryCues: readonly string[];
  readonly demographicCues?: readonly string[];
  readonly featureCues?: readonly string[];
  readonly alt: string;
  readonly withdrawn?: boolean;
  readonly provenance: {
    readonly generatedAt: string;
    readonly visualIdentity?: {
      readonly identity?: AdminNpcVisualIdentity;
    };
  };
  readonly review: {
    readonly status: string;
    readonly identityReview?: {
      readonly reviewState: "approved" | "adjusted" | "unverified";
      readonly visibleFeatures?: {
        readonly apparentAge?: string;
        readonly presentation?: string;
        readonly complexion?: string;
        readonly hairColour?: string;
        readonly hairTexture?: string;
      };
    };
  };
}

export interface PortraitCollectionSummaryOptions {
  readonly maxChars?: number;
  readonly maxPeers?: number;
}

interface MotifSpec {
  readonly label: string;
  readonly pattern: RegExp;
  readonly lockedKeys: readonly string[];
}

const MOTIF_SPECS: readonly MotifSpec[] = [
  {
    label: "facial scar",
    pattern: /\b(?:scar|scarred|scarring|burn mark)\b/i,
    lockedKeys: ["scar", "scarred", "facial-scar"],
  },
  {
    label: "freckles",
    pattern: /\bfreckle[ds]?\b/i,
    lockedKeys: ["freckled", "freckles"],
  },
  {
    label: "amber eyes",
    pattern: /\bamber[- ]eyes?\b/i,
    lockedKeys: ["amber-eyes"],
  },
  {
    label: "hazel eyes",
    pattern: /\bhazel[- ]eyes?\b/i,
    lockedKeys: ["hazel-eyes"],
  },
  {
    label: "green eyes",
    pattern: /\bgreen[- ]eyes?\b/i,
    lockedKeys: ["green-eyes"],
  },
  {
    label: "blue eyes",
    pattern: /\bblue[- ]eyes?\b/i,
    lockedKeys: ["blue-eyes"],
  },
  {
    label: "dark eyes",
    pattern: /\b(?:dark|brown)[- ]eyes?\b/i,
    lockedKeys: ["dark-eyes"],
  },
  {
    label: "auburn hair",
    pattern: /\bauburn\b/i,
    lockedKeys: ["auburn"],
  },
  {
    label: "braided hair",
    pattern: /\bbraid(?:s|ed|ing)?\b/i,
    lockedKeys: ["braid", "braids", "braided"],
  },
  {
    label: "black hair",
    pattern: /\b(?:jet[- ]black|raven[- ]black|black hair|raven hair)\b/i,
    lockedKeys: ["black"],
  },
  {
    label: "brown hair",
    pattern: /\b(?:chestnut|brunette|brown hair|dark[- ]brown hair)\b/i,
    lockedKeys: ["brown", "dark-brown", "light-brown"],
  },
  {
    label: "blonde hair",
    pattern: /\b(?:blonde?|flaxen)\b/i,
    lockedKeys: ["blonde", "dirty-blonde"],
  },
  {
    label: "silver/grey hair",
    pattern:
      /\b(?:silver[- ]haired|silver hair|grey[- ]haired|gray[- ]haired|white hair)\b/i,
    lockedKeys: ["silver", "grey", "white"],
  },
  {
    label: "red/copper hair",
    pattern: /\b(?:redhead|red[- ]haired|ginger hair|copper hair)\b/i,
    lockedKeys: ["red"],
  },
  {
    label: "olive complexion",
    pattern: /\bolive\b/i,
    lockedKeys: ["olive"],
  },
  {
    label: "warm umber/tan skin",
    pattern:
      /\b(?:umber|tan skin|golden[- ]tan|warm[- ]tan|warm complexion)\b/i,
    lockedKeys: ["tan", "golden"],
  },
  {
    label: "pale/fair skin",
    pattern: /\b(?:pale|fair[- ]skinned|porcelain|alabaster)\b/i,
    lockedKeys: ["pale", "fair"],
  },
  {
    label: "dark-brown skin",
    pattern: /\b(?:dark[- ]brown|deep[- ]brown|rich[- ]brown|ebony)\b/i,
    lockedKeys: ["dark-brown", "deep-brown", "deep"],
  },
  {
    label: "swept-back horns",
    pattern: /\bswept[- ]back horns?\b/i,
    lockedKeys: ["swept-back-horns"],
  },
  {
    label: "sunburst pendant",
    pattern: /\bsunburst\b/i,
    lockedKeys: ["sunburst", "sunburst-pendant"],
  },
  {
    label: "leather vest/apron",
    pattern: /\bleather (?:vest|apron|jerkin)\b/i,
    lockedKeys: ["leather-apron", "leather-vest", "apron"],
  },
  {
    label: "hooded cloak",
    pattern: /\bhooded?\s+(?:cloak|cowl|mantle)\b/i,
    lockedKeys: ["hooded", "cloak"],
  },
  {
    label: "twenties",
    pattern: /\b(?:twenties|20s)\b/i,
    lockedKeys: ["young"],
  },
  {
    label: "thirties",
    pattern: /\b(?:thirties|30s)\b/i,
    lockedKeys: [],
  },
  {
    label: "forties",
    pattern: /\b(?:forties|40s)\b/i,
    lockedKeys: ["middle-aged"],
  },
  {
    label: "fifties+",
    pattern: /\b(?:fifties|50s|sixties|60s|seventies|70s)\b/i,
    lockedKeys: ["aged"],
  },
];

function addExplicitFacetLocks(
  facets: NonNullable<PortraitProposalInput["identityContext"]>["facets"],
  locked: Set<string>,
): void {
  const isExplicit = (req: string, status: string) =>
    req === "requested" && status === "explicit";

  if (
    isExplicit(facets.complexion.requirement, facets.complexion.status) &&
    facets.complexion.value
  ) {
    locked.add(facets.complexion.value);
  }
  if (isExplicit(facets.hairColour.requirement, facets.hairColour.status)) {
    for (const value of facets.hairColour.values) locked.add(value);
  }
  if (
    isExplicit(facets.hairTexture.requirement, facets.hairTexture.status) &&
    facets.hairTexture.value
  ) {
    locked.add(facets.hairTexture.value);
  }
}

function collectLockedKeys(proposal: PortraitProposalInput): Set<string> {
  const explicit = extractExplicitPortraitConstraints(proposal);
  const locked = new Set<string>([
    ...proposal.requiredPrimary,
    ...proposal.requiredDemographic,
    ...proposal.optionalCues,
    ...explicit.roles,
    ...explicit.features,
  ]);
  for (const extra of [
    explicit.ancestry,
    explicit.age,
    explicit.genderPresentation,
  ]) {
    if (extra) locked.add(extra);
  }
  if (proposal.identityContext?.facets) {
    addExplicitFacetLocks(proposal.identityContext.facets, locked);
  }
  return locked;
}

function classifyAssetTier(
  asset: PortraitCollectionAssetLike,
  genre: string,
  ancestry: string | null,
  roles: readonly string[],
): number | null {
  const genreMatch = asset.genres.includes(genre);
  const ancestryMatch = Boolean(
    ancestry && asset.primaryCues.includes(ancestry),
  );
  const roleMatch = roles.some((role) => asset.primaryCues.includes(role));

  if (genreMatch) {
    if (ancestryMatch && roleMatch) return 1;
    return ancestryMatch || roleMatch ? 2 : 3;
  }
  return ancestryMatch || roleMatch ? 4 : null;
}

function compareRankedAssets(
  a: { asset: PortraitCollectionAssetLike; tier: number },
  b: { asset: PortraitCollectionAssetLike; tier: number },
): number {
  if (a.tier !== b.tier) return a.tier - b.tier;
  const dateCmp = b.asset.provenance.generatedAt.localeCompare(
    a.asset.provenance.generatedAt,
  );
  if (dateCmp !== 0) return dateCmp;
  return a.asset.id.localeCompare(b.asset.id);
}

function rankRelevantAssets(
  catalogue: readonly PortraitCollectionAssetLike[],
  proposal: PortraitProposalInput,
  maxPeers: number,
): PortraitCollectionAssetLike[] {
  const explicit = extractExplicitPortraitConstraints(proposal);
  const tiered: { asset: PortraitCollectionAssetLike; tier: number }[] = [];
  let genrePoolCount = 0;

  for (const asset of catalogue) {
    const isActiveNpc =
      asset.type === "npc" &&
      !asset.withdrawn &&
      asset.review.status === "approved";
    if (!isActiveNpc) continue;

    const tier = classifyAssetTier(
      asset,
      proposal.genre,
      explicit.ancestry,
      explicit.roles,
    );
    if (tier === null) continue;
    if (tier <= 3) genrePoolCount += 1;
    tiered.push({ asset, tier });
  }

  const filtered =
    genrePoolCount >= 4 ? tiered.filter((entry) => entry.tier <= 3) : tiered;
  filtered.sort(compareRankedAssets);
  return filtered.slice(0, maxPeers).map((entry) => entry.asset);
}

function getApprovedVisibleFeatures(asset: PortraitCollectionAssetLike) {
  const ir = asset.review.identityReview;
  const approved =
    ir?.reviewState === "approved" || ir?.reviewState === "adjusted";
  return approved ? ir?.visibleFeatures : undefined;
}

function suffixPart(value: string | undefined, suffix: string): string {
  return value ? `${value}${suffix}` : "";
}

function collectApprovedReviewParts(
  asset: PortraitCollectionAssetLike,
  summaryMode: boolean,
): string[] {
  const vf = getApprovedVisibleFeatures(asset);
  if (!vf) return [];
  const base = [
    vf.apparentAge ?? "",
    suffixPart(vf.complexion, summaryMode ? " skin" : ""),
    suffixPart(vf.hairColour, " hair"),
  ];
  if (!summaryMode) base.push(suffixPart(vf.hairTexture, " hair"));
  return base.filter(Boolean);
}

/**
 * Extracts ONLY concrete visual motif text from non-identifying fields:
 * - `provenance.visualIdentity.identity`
 * - approved/adjusted `review.identityReview.visibleFeatures` (never `unverified`)
 * - `featureCues` and legacy `alt` (only when `visualIdentity` is absent)
 * Never reads `intendedIdentity` nationality/heritage or infers ethnicity.
 */
function assetVisualText(asset: PortraitCollectionAssetLike): string {
  const parts: string[] = [];
  const vi = asset.provenance.visualIdentity?.identity;
  if (vi) {
    parts.push(
      vi.apparentAge,
      vi.faceMorphology,
      vi.hairAndGrooming,
      vi.complexionAndMarks,
      vi.attireAndAccessories,
      vi.speciesTraits ?? "",
    );
  }
  parts.push(...collectApprovedReviewParts(asset, false));
  if (asset.featureCues?.length) {
    parts.push(asset.featureCues.map((c) => c.replaceAll("-", " ")).join(" "));
  }
  if (!vi && asset.alt) parts.push(asset.alt);
  return parts.filter(Boolean).join(" ");
}

function compactSlice(value: string, max: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  const slice = cleaned.slice(0, max);
  const space = slice.lastIndexOf(" ");
  return (space >= Math.floor(max * 0.5) ? slice.slice(0, space) : slice)
    .replace(/[,;\s]+$/, "")
    .trim();
}

function formatPeerSummary(asset: PortraitCollectionAssetLike): string | null {
  const vi = asset.provenance.visualIdentity?.identity;
  if (vi) {
    const bits = [
      compactSlice(vi.apparentAge, 20),
      compactSlice(vi.hairAndGrooming, 35),
      compactSlice(vi.complexionAndMarks, 35),
    ].filter(Boolean);
    return bits.join(", ") || null;
  }
  const reviewParts = collectApprovedReviewParts(asset, true);
  if (reviewParts.length > 0) return reviewParts.join(", ");

  const cues = asset.featureCues?.slice(0, 3) ?? [];
  return cues.length > 0
    ? cues.map((c) => c.replaceAll("-", " ")).join(", ")
    : null;
}

function countOverrepresentedMotifs(
  pool: readonly PortraitCollectionAssetLike[],
  locked: ReadonlySet<string>,
): string[] {
  const motifCounts = new Map<string, number>();
  for (const asset of pool) {
    const text = assetVisualText(asset);
    if (!text) continue;
    for (const spec of MOTIF_SPECS) {
      if (spec.lockedKeys.some((k) => locked.has(k))) continue;
      if (spec.pattern.test(text)) {
        motifCounts.set(spec.label, (motifCounts.get(spec.label) ?? 0) + 1);
      }
    }
  }
  const threshold = Math.max(2, Math.ceil(pool.length * 0.25));
  return [...motifCounts.entries()]
    .filter(([, count]) => count >= threshold)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([label, count]) => `${label} (${count}/${pool.length})`);
}

function fitSummaryList(
  prefix: string,
  items: readonly string[],
  sep: string,
  budget: number,
): string {
  let out = "";
  for (const item of items) {
    const candidate = out ? `${out}${sep}${item}` : `${prefix}${item}`;
    if (candidate.length > budget) break;
    out = candidate;
  }
  return out;
}

/**
 * Deterministically summarizes overrepresented optional visual motifs and
 * recent matching peers from approved NPC catalogue assets within a tight
 * character budget so LLM enrichment avoids repeating the same face/motifs.
 */
export function buildPortraitCollectionSummary(
  catalogue: readonly PortraitCollectionAssetLike[],
  proposal: PortraitProposalInput,
  options: PortraitCollectionSummaryOptions = {},
): string | undefined {
  const maxChars = Math.max(
    120,
    options.maxChars ?? NPC_COLLECTION_SUMMARY_MAX_CHARS,
  );
  const maxPeers = Math.max(1, options.maxPeers ?? 24);
  const pool = rankRelevantAssets(catalogue, proposal, maxPeers);
  if (pool.length === 0) return undefined;

  const overrepresented = countOverrepresentedMotifs(
    pool,
    collectLockedKeys(proposal),
  );
  const peerSummaries = pool
    .map(formatPeerSummary)
    .filter((summary): summary is string => Boolean(summary))
    .slice(0, 3);

  const header = `Collection NPCs (${pool.length}, ${proposal.genre})`;
  let result = header;
  if (overrepresented.length > 0) {
    result += fitSummaryList(
      ": overrepresented optional motifs to vary: ",
      overrepresented,
      ", ",
      maxChars - result.length,
    );
  }
  if (peerSummaries.length > 0 && result.length + 26 < maxChars) {
    const peerPrefix =
      result === header
        ? ": recent matching peers: "
        : ". Recent matching peers: ";
    result += fitSummaryList(
      peerPrefix,
      peerSummaries,
      " | ",
      maxChars - result.length,
    );
  }

  return result === header ? undefined : result;
}

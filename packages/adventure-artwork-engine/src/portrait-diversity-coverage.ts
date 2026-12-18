import type { ArtworkAsset } from "./catalogue";
import { GENDER_TOKENS, resolveExplicitAge } from "./portrait-diversity-roles";

export interface PortraitCollectionCoverage {
  readonly totalAssets: number;
  readonly poseCounts: Readonly<Record<string, number>>;
  readonly framingCounts: Readonly<Record<string, number>>;
  readonly cameraAngleCounts: Readonly<Record<string, number>>;
  readonly expressionCounts: Readonly<Record<string, number>>;
  readonly ageCounts: Readonly<Record<string, number>>;
  readonly physiqueCounts: Readonly<Record<string, number>>;
  readonly genderPresentationCounts: Readonly<Record<string, number>>;
  readonly lightingMoodCounts: Readonly<Record<string, number>>;
  readonly poseFramingCounts: Readonly<Record<string, number>>;
  readonly angleFramingCounts: Readonly<Record<string, number>>;
}

interface CoverageBuckets {
  poseCounts: Record<string, number>;
  framingCounts: Record<string, number>;
  cameraAngleCounts: Record<string, number>;
  expressionCounts: Record<string, number>;
  ageCounts: Record<string, number>;
  physiqueCounts: Record<string, number>;
  genderPresentationCounts: Record<string, number>;
  lightingMoodCounts: Record<string, number>;
  poseFramingCounts: Record<string, number>;
  angleFramingCounts: Record<string, number>;
}

function increment(map: Record<string, number>, key: string | undefined): void {
  if (!key) return;
  map[key] = (map[key] ?? 0) + 1;
}

function detectLegacyFramings(promptText: string): string[] {
  if (promptText.includes("full-body") || promptText.includes("full-length")) {
    return ["full-figure"];
  }
  if (promptText.includes("three-quarter")) return ["three-quarter"];
  if (promptText.includes("close-up")) return ["close-up"];
  const framings: string[] = [];
  if (promptText.includes("bust")) framings.push("medium-close");
  if (promptText.includes("half-body")) framings.push("waist-up");
  return framings.length > 0 ? framings : ["medium-close"];
}

function detectLegacyAge(demo: readonly string[], promptText: string): string {
  const demoAge = resolveExplicitAge(demo);
  if (demoAge) return demoAge;
  if (/\b(child|kid|street[- ]child)\b/.test(promptText)) return "child";
  if (/\b(teen|teenager|adolescent|youth)\b/.test(promptText)) return "teen";
  if (/\b(elder|elderly|silver-haired|grey-haired|aged)\b/.test(promptText)) {
    return "aged";
  }
  if (/\byoung\b/.test(promptText)) return "young";
  if (/\bmiddle-aged\b/.test(promptText)) return "middle-aged";
  return "adult";
}

const LEGACY_POSE_HINTS: readonly [string, string][] = [
  ["crouching", "crouched-inspecting"],
  ["leaning forward", "leaning-negotiation"],
  ["leaning", "watchful-perch"],
  ["glancing", "glancing-over-shoulder"],
  ["arms crossed", "imposing-stance"],
];

function detectLegacyPose(promptText: string): string | undefined {
  return LEGACY_POSE_HINTS.find(([needle]) => promptText.includes(needle))?.[1];
}

function detectLegacyLighting(
  promptText: string,
  timeCues: readonly string[],
): string | undefined {
  if (promptText.includes("neon")) return "rim-lit";
  if (/(candle|hearth|lantern|forge)/.test(promptText)) return "warm-ambient";
  if (timeCues.includes("night")) return "high-contrast";
  if (timeCues.includes("day")) return "overcast-soft";
  return undefined;
}

function recordLegacyAssetCoverage(
  asset: ArtworkAsset,
  counts: CoverageBuckets,
): void {
  const promptText = `${asset.provenance.prompt} ${asset.alt}`.toLowerCase();
  const demo = asset.demographicCues ?? [];
  const framings = detectLegacyFramings(promptText);

  for (const framing of framings) {
    increment(counts.framingCounts, framing);
    increment(counts.angleFramingCounts, `eye-level|${framing}`);
  }
  increment(counts.cameraAngleCounts, "eye-level");
  increment(counts.ageCounts, detectLegacyAge(demo, promptText));
  increment(
    counts.genderPresentationCounts,
    demo.find((cue) => GENDER_TOKENS.has(cue)),
  );
  increment(counts.poseCounts, detectLegacyPose(promptText));
  increment(
    counts.lightingMoodCounts,
    detectLegacyLighting(promptText, asset.timeCues ?? []),
  );
}

/** Counts axis frequencies across existing active NPC assets for a genre, using legacy heuristics when intendedComposition is absent. */
export function inspectPortraitCollectionCoverage(
  catalogue: readonly ArtworkAsset[],
  genre: string,
): PortraitCollectionCoverage {
  const counts: CoverageBuckets = {
    poseCounts: {},
    framingCounts: {},
    cameraAngleCounts: {},
    expressionCounts: {},
    ageCounts: {},
    physiqueCounts: {},
    genderPresentationCounts: {},
    lightingMoodCounts: {},
    poseFramingCounts: {},
    angleFramingCounts: {},
  };

  let totalAssets = 0;
  for (const asset of catalogue) {
    if (
      asset.type !== "npc" ||
      asset.withdrawn ||
      !asset.genres.includes(genre as ArtworkAsset["genres"][number])
    ) {
      continue;
    }
    totalAssets += 1;
    const intended = asset.provenance.intendedComposition;
    if (intended) {
      increment(counts.poseCounts, intended.pose);
      increment(counts.framingCounts, intended.framing);
      increment(counts.cameraAngleCounts, intended.cameraAngle);
      increment(counts.expressionCounts, intended.expression);
      increment(counts.ageCounts, intended.age);
      increment(counts.physiqueCounts, intended.physique);
      increment(counts.genderPresentationCounts, intended.genderPresentation);
      increment(counts.lightingMoodCounts, intended.lightingMood);
      if (intended.pose && intended.framing) {
        increment(
          counts.poseFramingCounts,
          `${intended.pose}|${intended.framing}`,
        );
      }
      if (intended.cameraAngle && intended.framing) {
        increment(
          counts.angleFramingCounts,
          `${intended.cameraAngle}|${intended.framing}`,
        );
      }
    } else {
      recordLegacyAssetCoverage(asset, counts);
    }
  }

  return { totalAssets, ...counts };
}

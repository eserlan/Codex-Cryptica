import type { ArtworkAsset } from "../catalogue";
import { replayArtworkDemand, type ReplayVocabularies } from "../demand-replay";
import { readyArtworkCatalogue } from "../demand-catalogue";
import { matchArtworkWithEvidence, type ArtworkCues } from "../matching";
import { qualityOfEvidence } from "../artwork-outcomes";
import { withArtworkVocabulary } from "./active";
import type { ArtworkVocabulary } from "./compile";
import { effectiveArtworkAssets } from "./tags";

export interface ImpactSide {
  candidateId: string | null;
  quality: string;
}

export interface ImpactChange {
  signature: string;
  type: string;
  genre: string;
  knownCues: readonly string[];
  demographicCues: readonly string[];
  /** Observation count behind this subject. */
  hits: number;
  before: ImpactSide;
  after: ImpactSide;
}

export interface ReleaseImpact {
  /** Subjects whose candidate or quality changes, most observed first. */
  changed: ImpactChange[];
  /** Rows that name a cue the new release retired. They are not scored. */
  retiredCues: { signature: string; cues: readonly string[]; hits: number }[];
  unchanged: number;
}

type Replay = ReturnType<typeof replayArtworkDemand>["rows"];

async function replayUnder(
  rows: readonly unknown[],
  seed: readonly ArtworkAsset[],
  vocabulary: ArtworkVocabulary,
  vocabularies: ReplayVocabularies,
): Promise<Replay> {
  const assets = effectiveArtworkAssets(seed, vocabulary);
  const catalogue = await readyArtworkCatalogue(
    assets,
    vocabulary.bundled ? null : vocabulary.fingerprint,
    seed,
    vocabulary.catalogue !== null ? vocabulary.fingerprint : undefined,
  );
  if (catalogue.status !== "ready") return [];
  return withArtworkVocabulary(
    vocabulary,
    () =>
      replayArtworkDemand(rows, assets, catalogue, undefined, vocabularies)
        .rows,
  );
}

const side = (row: Replay[number]): ImpactSide => ({
  candidateId: row.current.candidateId,
  quality: row.current.candidateQuality,
});

/**
 * Replays the supplied demand rows under two releases and lists what changes.
 * Pure and offline: no request is made. Pass every vocabulary the rows name
 * (including both releases) in `vocabularies`.
 */
export async function compareArtworkReleaseImpact(
  rows: readonly unknown[],
  seed: readonly ArtworkAsset[],
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
  vocabularies: ReplayVocabularies = new Map(),
): Promise<ReleaseImpact> {
  const before = await replayUnder(rows, seed, from, vocabularies);
  const after = await replayUnder(rows, seed, to, vocabularies);
  const previous = new Map(before.map((r) => [r.historical.signature, r]));
  const changed: ImpactChange[] = [];
  const retiredCues: ReleaseImpact["retiredCues"] = [];
  let unchanged = 0;
  for (const row of after) {
    const h = row.historical;
    if (row.current.retiredCues?.length)
      retiredCues.push({
        signature: h.signature,
        cues: row.current.retiredCues,
        hits: h.observationCount,
      });
    const old = previous.get(h.signature);
    if (!old) continue;
    const [a, b] = [side(old), side(row)];
    if (a.candidateId === b.candidateId && a.quality === b.quality) {
      unchanged++;
      continue;
    }
    changed.push({
      signature: h.signature,
      type: h.type,
      genre: h.genre,
      knownCues: h.knownCues,
      demographicCues: h.demographicCues,
      hits: h.observationCount,
      before: a,
      after: b,
    });
  }
  changed.sort(
    (x, y) => y.hits - x.hits || x.signature.localeCompare(y.signature),
  );
  retiredCues.sort(
    (x, y) => y.hits - x.hits || x.signature.localeCompare(y.signature),
  );
  return { changed, retiredCues, unchanged };
}

/** One hand-made subject under two releases. A new word has no demand rows yet. */
export function compareTestSubject(
  subject: ArtworkCues,
  seed: readonly ArtworkAsset[],
  from: ArtworkVocabulary,
  to: ArtworkVocabulary,
): { before: ImpactSide; after: ImpactSide } {
  const run = (vocabulary: ArtworkVocabulary): ImpactSide =>
    withArtworkVocabulary(vocabulary, () => {
      const match = matchArtworkWithEvidence(
        effectiveArtworkAssets(seed, vocabulary),
        subject,
      );
      return {
        candidateId: match?.asset.id ?? null,
        quality: match ? qualityOfEvidence(match.evidence) : "none",
      };
    });
  return { before: run(from), after: run(to) };
}

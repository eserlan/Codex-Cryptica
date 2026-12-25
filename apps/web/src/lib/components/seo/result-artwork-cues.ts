import type { LibrarySubject } from "@codex/adventure-artwork-engine";
import type { SessionEntity } from "generator-engine/session-hub-helpers";

type ArtworkSource = Pick<SessionEntity, "type" | "labels"> &
  Partial<
    Pick<SessionEntity, "visualCues" | "visualCueGroups" | "curatedCues">
  >;

type ResultArtworkCues = Pick<
  LibrarySubject,
  | "labels"
  | "cues"
  | "demographicCues"
  | "featureCues"
  | "settingCues"
  | "moodCues"
  | "timeCues"
>;

/**
 * The cues a generated result's picture is matched on. The result page and its
 * share link both use this, so they show the same portrait (#6373).
 */
export function resultArtworkCues(source: ArtworkSource): ResultArtworkCues {
  const curated = source.curatedCues?.length
    ? { cues: [...source.curatedCues] }
    : {};
  const groups =
    source.type === "character" ? source.visualCueGroups : undefined;
  if (!groups)
    return {
      labels: [...new Set([...source.labels, ...(source.visualCues ?? [])])],
      ...curated,
    };
  const { primary = [], demographics, features, setting, mood, time } = groups;
  return {
    labels: [
      ...new Set([...source.labels, ...primary, ...(demographics ?? [])]),
    ],
    ...curated,
    ...(demographics?.length ? { demographicCues: demographics } : {}),
    ...(features?.length ? { featureCues: features } : {}),
    ...(setting?.length ? { settingCues: setting } : {}),
    ...(mood?.length ? { moodCues: mood } : {}),
    ...(time?.length ? { timeCues: time } : {}),
  };
}

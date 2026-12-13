import type { AdventureSession } from "./types";
import {
  HISTORICAL_ANCHOR_TITLE_SECRET_ID,
  historicalAnchorDateSecretId,
  historicalAnchorEntitySecretId,
} from "./historical-anchor-types";

type Anchor = NonNullable<AdventureSession["historicalAnchor"]>;
type Source = { id: string; text: string };

function entitySecretSources(
  ref: Anchor["baseline"]["relevantEntityRefs"][number],
): Source[] {
  return [
    { field: "id", text: ref.recordId },
    { field: "name", text: ref.displayName },
    ...(ref.recordType
      ? [{ field: "type", text: `Type ${ref.recordType}` }]
      : []),
    ...(ref.role ? [{ field: "role", text: `Role ${ref.role}` }] : []),
  ].map(({ field, text }) => ({
    id: historicalAnchorEntitySecretId(ref.recordId, field),
    text,
  }));
}

function dateSecretSources(anchor: Anchor, edge: "start" | "end"): Source[] {
  const date =
    edge === "start" ? anchor.eventInterval.start : anchor.eventInterval.end;
  if (!date) return [];
  const fields = [
    { field: "year", text: `Year ${date.year}` },
    ...(date.month !== undefined
      ? [{ field: "month", text: `Month ${date.month}` }]
      : []),
    ...(date.day !== undefined
      ? [{ field: "day", text: `Day ${date.day}` }]
      : []),
    ...(date.unitId ? [{ field: "unit", text: `Unit ${date.unitId}` }] : []),
    ...(date.anchorId
      ? [{ field: "anchor", text: `Anchor ${date.anchorId}` }]
      : []),
    ...(date.label ? [{ field: "label", text: date.label }] : []),
  ];
  return fields.map(({ field, text }) => ({
    id: historicalAnchorDateSecretId(edge, field),
    text,
  }));
}

export function historicalAnchorSecretSources(
  session: AdventureSession,
): Array<{ id: string; text: string; revealed: boolean }> {
  const anchor = session.historicalAnchor;
  if (!anchor) return [];
  const revealed = new Set(anchor.revealedFactIds);
  const sources: Source[] = [
    ...anchor.baseline.relevantEntityRefs.flatMap(entitySecretSources),
    ...(["start", "end"] as const).flatMap((edge) =>
      dateSecretSources(anchor, edge),
    ),
    ...(anchor.eventInterval.label
      ? [
          {
            id: historicalAnchorDateSecretId("interval", "label"),
            text: anchor.eventInterval.label,
          },
        ]
      : []),
    ...anchor.baseline.documentedFacts.map((fact) => ({
      id: fact.id,
      text: fact.text,
    })),
    {
      id: HISTORICAL_ANCHOR_TITLE_SECRET_ID,
      text: anchor.baseline.title,
    },
  ];
  return sources
    .filter((source) => source.text.trim().length > 0)
    .map((source) => ({ ...source, revealed: revealed.has(source.id) }));
}

export function historicalAnchorSecretIds(session: AdventureSession): string[] {
  return historicalAnchorSecretSources(session).map((secret) => secret.id);
}

export interface EntityOption {
  id: string;
  title: string;
  type: string;
}

const baseLabel = (option: EntityOption) => `${option.title} (${option.type})`;

/** Option text by entity id; entries that share a title and type also show their id. */
export function buildEntityOptionLabels(
  options: readonly EntityOption[],
): Map<string, string> {
  const counts = new Map<string, number>();
  for (const option of options) {
    const label = baseLabel(option);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return new Map(
    options.map((option) => {
      const label = baseLabel(option);
      return [
        option.id,
        counts.get(label)! > 1 ? `${label} · ${option.id}` : label,
      ];
    }),
  );
}

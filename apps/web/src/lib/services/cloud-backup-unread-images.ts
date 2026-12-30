import type { LocalEntity } from "@codex/vault-engine";
import { collectAssetPaths, collectFogPaths } from "./cloud-backup-payload";

export interface UnreadImageOwner {
  id: string;
  name: string;
  kind: "entry" | "map" | "map fog";
  /** True when the backup still holds an earlier copy of every one of them. */
  kept: boolean;
}

/** The entries and maps whose images the last full save could not read. */
export function unreadImageOwners(
  unread: readonly string[],
  kept: readonly string[],
  entities: readonly unknown[],
  maps: readonly unknown[],
): UnreadImageOwner[] {
  if (unread.length === 0) return [];
  const missing = new Set(unread);
  const stored = new Set(kept);
  const owner = (
    kind: UnreadImageOwner["kind"],
    id: string,
    name: string | undefined,
    paths: string[],
  ): UnreadImageOwner[] => {
    const own = paths.filter((path) => missing.has(path));
    return own.length === 0
      ? []
      : [
          {
            id,
            name: name || "Untitled",
            kind,
            kept: own.every((path) => stored.has(path)),
          },
        ];
  };
  return [
    ...(entities as LocalEntity[]).flatMap((entity) =>
      owner("entry", entity.id, entity.title, collectAssetPaths([entity])),
    ),
    ...(maps as { id: string; name?: string }[]).flatMap((map) => {
      const fog = collectFogPaths([map]);
      const pictures = collectAssetPaths([], [map]).filter((p) => !fog.has(p));
      return [
        ...owner("map", map.id, map.name, pictures),
        ...owner("map fog", map.id, map.name, [...fog]),
      ];
    }),
  ];
}

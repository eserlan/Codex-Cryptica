import { isEntityVisible, type Entity, type VaultMinimal } from "schema";

interface TitleAndAliasEntry {
  entityId: string;
  lowercaseText: string;
  actualTitle: string;
  isAlias?: boolean;
  status?: string;
  visibility?: Entity["visibility"];
  labels?: string[];
}

export function titleAndAliasIndex(vault: VaultMinimal) {
  return (vault as VaultMinimal & { titleAndAliasIndex?: TitleAndAliasEntry[] })
    .titleAndAliasIndex;
}

export function isRetrievalEntityVisible(
  entity: Partial<Pick<Entity, "visibility" | "labels">> | undefined | null,
  vault: VaultMinimal,
): boolean {
  return (
    !vault.isGuest ||
    (!!entity &&
      isEntityVisible(entity as Entity, {
        sharedMode: true,
        defaultVisibility: vault.defaultVisibility,
      }))
  );
}

export function isIndexEntryVisible(
  entry: TitleAndAliasEntry,
  vault: VaultMinimal,
): boolean {
  return isRetrievalEntityVisible(
    vault.entities?.[entry.entityId] || {
      visibility: entry.visibility,
      labels: entry.labels,
    },
    vault,
  );
}

function indexedTitles(
  index: TitleAndAliasEntry[],
  vault: VaultMinimal,
  exclusions: Set<string>,
): string[] {
  const titles: string[] = [];
  const seen = new Set<string>();
  for (const entry of index) {
    if (entry.isAlias || entry.status === "draft" || seen.has(entry.entityId))
      continue;
    seen.add(entry.entityId);
    if (
      entry.actualTitle &&
      !exclusions.has(entry.actualTitle) &&
      isIndexEntryVisible(entry, vault)
    ) {
      titles.push(entry.actualTitle);
    }
  }
  return titles;
}

export function availableRecordTitles(
  vault: VaultMinimal,
  exclusions: Set<string>,
): string {
  const index = titleAndAliasIndex(vault);
  if (index) return indexedTitles(index, vault, exclusions).join(", ");

  const titles: string[] = [];
  const entities = vault.allEntities || Object.values(vault.entities || {});
  for (const entity of entities) {
    if (
      entity.title &&
      !exclusions.has(entity.title) &&
      isRetrievalEntityVisible(entity, vault)
    ) {
      titles.push(entity.title);
    }
  }
  return titles.join(", ");
}

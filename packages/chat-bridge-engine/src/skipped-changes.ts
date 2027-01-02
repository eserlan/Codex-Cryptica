import { changeIdentityKey } from "./change-receipts";
import type { StoredChange } from "./changes";
import { normalTitle } from "./links";

const id = (value: string | null | undefined) => (value ? [`id:${value}`] : []);
const title = (value: string) => `title:${normalTitle(value)}`;

/** What a change needs or alters. Two that share one must stay in order. */
export function touchedKeys(change: StoredChange): string[] {
  switch (change.kind) {
    case "edit":
      return change.edit.field === "title"
        ? [
            ...id(change.edit.id),
            title(change.before.title),
            title(change.edit.body),
          ]
        : id(change.edit.id);
    case "labels":
    case "aliases":
      return id(change.edit.id);
    case "move":
      // Any earlier move can decide whether this one makes a loop.
      return [
        ...id(change.edit.id),
        ...id(change.oldParentId),
        ...id(change.newParentId),
        "moves",
      ];
    case "entry":
      return [
        ...id(change.id),
        ...id(change.command.parentId),
        title(change.command.title),
      ];
    case "link":
    case "relationship":
      return [...id(change.command.sourceId), ...id(change.command.targetId)];
    case "image-transfer":
      return id(change.command.entityId);
  }
}

/** The changes that cannot be saved in this run, and so what depends on them. */
export class SkippedChanges {
  private readonly changeKeys = new Set<string>();
  private readonly keys = new Set<string>();

  get size(): number {
    return this.changeKeys.size;
  }
  add(change: StoredChange): void {
    this.changeKeys.add(changeIdentityKey(change.requestId, change.grantId));
    for (const key of touchedKeys(change)) this.keys.add(key);
  }
  has(change: StoredChange): boolean {
    return this.changeKeys.has(
      changeIdentityKey(change.requestId, change.grantId),
    );
  }
  /** Whether this may build on one that was skipped. */
  blocks(change: StoredChange): boolean {
    return touchedKeys(change).some((key) => this.keys.has(key));
  }
}

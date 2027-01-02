import { normalizeEntityAliases, normalizeEntityLabels } from "schema";
import {
  applyAliasMutation,
  applyLabelMutation,
  areSameLinks,
  changeIdentityKey,
  linksTo,
  matchesChangeIdentity,
  normalizeParentId,
  normalTitle,
  SkippedChanges,
  planTitleRenameAliases,
  type ChangeReceiptOutcome,
  type MoveRefusalReason,
  type StoredChange,
} from "chat-bridge-engine";
import {
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_NEW_CHANGES,
  chatClientName,
} from "#lib/config/chat-bridge.js";
import { isVaultWriteLockTimeoutError } from "#lib/services/chat-bridge-vault-lock.js";
import {
  tryAcquirePendingChangesLock,
  withLocalPendingChangesLock,
  withPendingChangesLock,
  type PendingChangesLockOptions,
} from "./chat-bridge-changes-lock";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import {
  isForOtherVault,
  whyHeld,
  type HeldReason,
} from "./chat-bridge-change-check";
import {
  enterCommitting,
  RequestLifecycle,
} from "./chat-bridge-change-lifecycle";
import { vaultCreator } from "./chat-bridge-create";
import { vaultRelationshipWriter } from "./chat-bridge-relationship-write";
import { updateQueueWithReceipt } from "./chat-bridge-receipts";
import {
  sameAliases,
  sameLabels,
  vaultAliasWriter,
  vaultLabelWriter,
  vaultMover,
  vaultWriter,
} from "./chat-bridge-write";
import { entityEditingRegistry } from "./entity-editing-registry";

// For an entry that is being edited, or a file that could not be read.
const RETRY_MS = 15_000;
// The chat app is waiting for an answer meanwhile.
const SETTLE_MS = 2_000;

/** "done", "later" to try again, or what the user has to decide about. */
type Outcome =
  | "done"
  | "later"
  | "conflict"
  | "missing"
  | "cycle"
  | "subdirectory"
  | "invalid";
/** What became of the changes in one run. */
interface Tally {
  saved: StoredChange[];
  clashed: StoredChange[];
  skipped: SkippedChanges;
}
const newTally = (): Tally => ({
  saved: [],
  clashed: [],
  skipped: new SkippedChanges(),
});
type Kind<K extends StoredChange["kind"]> = Extract<StoredChange, { kind: K }>;

export interface ChatBridgeChangesDependencies {
  notes: Pick<
    typeof vault,
    | "activeVaultId"
    | "confirmSaved"
    | "entities"
    | "isGuest"
    | "isInitialized"
    | "loadEntityContent"
    | "status"
  >;
  write: ReturnType<typeof vaultWriter>;
  writeLabels: ReturnType<typeof vaultLabelWriter>;
  writeAliases: ReturnType<typeof vaultAliasWriter>;
  writeMove: ReturnType<typeof vaultMover>;
  writeRelationship: ReturnType<typeof vaultRelationshipWriter>;
  create: ReturnType<typeof vaultCreator>;
  settings: typeof entityDb.appSettings;
  /** Runs this in one tab at a time, and not at all when another is busy. */
  alone: (run: () => Promise<void>, vaultId?: string) => Promise<void>;
  /** Reports each moment that may bring something to save. */
  listen: (listener: () => void) => () => void;
  notify: (message: string, type: "info" | "error") => void;
  onImageTransfer?: (
    change: Kind<"image-transfer">,
  ) => Promise<boolean | void> | boolean | void;
}

// Not only "idle", because each save turns that into "saving" for a moment.
const hasEntries = (status: typeof vault.status) =>
  status !== "loading" && status !== "error";
const isEditing = (id: string) => entityEditingRegistry.isEditing(id);

const defaults = (): ChatBridgeChangesDependencies => ({
  notes: vault,
  write: vaultWriter(vault, isEditing),
  writeLabels: vaultLabelWriter(vault, isEditing),
  writeAliases: vaultAliasWriter(vault, isEditing),
  writeMove: vaultMover(vault, isEditing),
  writeRelationship: vaultRelationshipWriter(vault, isEditing),
  create: vaultCreator(vault, isEditing),
  settings: entityDb.appSettings,
  alone: (run, vaultId) => tryAcquirePendingChangesLock(vaultId, run),
  listen,
  notify: (message, type) => notificationStore.notify(message, type),
});

/** A vault that opens, a page that wakes up, and a worker that stored more. */
function listen(listener: () => void): () => void {
  const stop = $effect.root(() => {
    $effect(() => {
      if (
        vault.isInitialized &&
        vault.activeVaultId &&
        hasEntries(vault.status)
      )
        queueMicrotask(listener);
    });
  });
  const channel = new BroadcastChannel(CHAT_BRIDGE_CHANNEL);
  channel.onmessage = ({ data }) => {
    if (data === CHAT_BRIDGE_NEW_CHANGES) listener();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") listener();
  };
  const onVaultSwitched = () => listener();
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("vault-switched", onVaultSwitched);
  return () => {
    stop();
    channel.close();
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("vault-switched", onVaultSwitched);
  };
}

/** The chat apps that made these changes. */
const madeBy = (changes: StoredChange[]): string =>
  [...new Set(changes.map(({ client }) => chatClientName(client)))].join(
    " and ",
  );

/**
 * Saves the changes the chat app made while the app was closed or asleep. They go
 * through the ordinary save path, one by one and in order. One that clashes
 * with the user's own work stays in the list until the user decides.
 */
type ImageTransferHandler = (
  change: Kind<"image-transfer">,
) => Promise<boolean | void> | boolean | void;

let registeredImageTransferHandler: ImageTransferHandler | null = null;

export function registerChatBridgeImageTransferHandler(
  handler: ImageTransferHandler,
): void {
  registeredImageTransferHandler = handler;
}

/** Names no entry, as a title can be private and a notice shows anywhere. */
const COULD_NOT_ADD =
  "Could not add a change. Close its entry if you are editing it, then try again.";
const couldNotAdd = (count: number): string =>
  count === 1
    ? COULD_NOT_ADD
    : `Could not add ${count} changes. Close their entries if you are editing them, then try again.`;

const CHANGE_ENTITY_ID_EXTRACTORS: {
  [K in StoredChange["kind"]]: (
    change: Extract<StoredChange, { kind: K }>,
  ) => readonly (string | null | undefined)[];
} = {
  edit: (c) => [c.edit.id],
  labels: (c) => [c.edit.id],
  aliases: (c) => [c.edit.id],
  move: (c) => [c.edit.id, c.edit.newParentId],
  entry: (c) => [c.id, c.command.parentId],
  link: (c) => [c.command.sourceId, c.command.targetId],
  relationship: (c) => [c.command.sourceId, c.command.targetId],
  "image-transfer": (c) => [c.command.entityId],
};

/** Collects entity IDs touched by unapplied changes belonging to `vaultId`. */
function pendingEntityIdsForVault(
  changes: readonly StoredChange[],
  vaultId: string,
): Set<string> {
  const ids = new Set<string>();
  for (const change of changes) {
    if (change.problem === "other-vault" || isForOtherVault(change, vaultId)) {
      continue;
    }
    const extractor = CHANGE_ENTITY_ID_EXTRACTORS[change.kind] as (
      c: StoredChange,
    ) => readonly (string | null | undefined)[];
    for (const id of extractor(change)) {
      if (id) ids.add(id);
    }
  }
  return ids;
}

export type ChatBridgeSettleResult =
  | {
      drained: boolean;
      known: true;
      pendingEntityIds: ReadonlySet<string>;
    }
  | {
      drained: false;
      known: false;
    };

export class ChatBridgeChanges {
  /** All waiting and held changes of the open vault. */
  pending = $state.raw<StoredChange[]>([]);
  /** Vault ID that `pending`, `problems`, and `waiting` belong to. */
  pendingVaultId = $state<string | null>(null);
  /** Changes of the open vault that need the user. */
  problems = $state.raw<StoredChange[]>([]);
  /** How many changes of the open vault are still to be saved by themselves. */
  waiting = $state(0);
  /** Identity keys (`changeIdentityKey(requestId, grantId)`) of those in the list that are being added right now. */
  saving = $state.raw<ReadonlySet<string>>(new Set());
  private readonly deps: ChatBridgeChangesDependencies;
  private stopListening: (() => void) | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  private isAdding = false;
  private again = false;
  private readonly lifecycle = new RequestLifecycle();
  private viewEpoch = 0;
  private loadingVaultId: string | null = null;

  constructor(deps: Partial<ChatBridgeChangesDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  private lastSaveOk = true;

  /**
   * Synchronously clears cached pending state on vault switch (no argument) or
   * when `vaultId` matches the cached or in-flight vault.
   */
  clearForVault(vaultId?: string): void {
    if (
      vaultId !== undefined &&
      this.pendingVaultId !== vaultId &&
      this.loadingVaultId !== vaultId
    ) {
      return;
    }
    this.viewEpoch += 1;
    this.loadingVaultId = null;
    this.pending = [];
    this.problems = [];
    this.waiting = 0;
    this.pendingVaultId = null;
  }

  isSaving(change: Pick<StoredChange, "requestId" | "grantId">): boolean {
    return this.saving.has(changeIdentityKey(change.requestId, change.grantId));
  }

  /** Safe to call twice. */
  start(): void {
    this.stopListening ??= this.deps.listen(() => {
      if (this.pendingVaultId !== this.openVault()) this.clearForVault();
      void this.save();
    });
  }

  stop(): void {
    this.stopListening?.();
    this.stopListening = null;
    clearTimeout(this.retry);
  }

  /** Saves everything that waits for the open vault. */
  save(): Promise<void> {
    const vaultId = this.openVault();
    if (this.pendingVaultId !== null && this.pendingVaultId !== vaultId) {
      this.clearForVault();
    }
    if (this.running) this.again = true;
    else
      this.running = this.saveAll().finally(() => {
        this.running = null;
      });
    return this.running!;
  }

  /**
   * Saves what waits before the chat app gets an answer or a cloud pull reads
   * local state. Gives up after a moment and returns an authoritative snapshot
   * (`known: true`, `pendingEntityIds`) only after reading the target vault's
   * queue while that vault remains open; otherwise returns
   * `{ drained: false, known: false }`.
   */
  async settle(targetVaultId?: string): Promise<ChatBridgeSettleResult> {
    const openVaultId = this.openVault();
    if (targetVaultId !== undefined && openVaultId !== targetVaultId) {
      return { drained: false, known: false };
    }
    const vaultId = targetVaultId ?? openVaultId;
    if (!vaultId) return this.settleClosedVault();
    let latestIds: Set<string> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), SETTLE_MS);
    });
    try {
      const drained = await Promise.race([
        this.saveWaiting(vaultId, (ids) => {
          latestIds = ids;
        }),
        timeout,
      ]);
      if (this.openVault() !== vaultId || latestIds === null) {
        return { drained: false, known: false };
      }
      return {
        drained: Boolean(drained),
        known: true,
        pendingEntityIds: latestIds,
      };
    } catch (error) {
      console.warn("[ChatBridge] Could not look for stored changes", error);
      return { drained: false, known: false };
    } finally {
      clearTimeout(timer);
    }
  }

  private async settleClosedVault(): Promise<ChatBridgeSettleResult> {
    const { activeVaultId, isGuest } = this.deps.notes;
    if (!activeVaultId || isGuest) {
      return { drained: true, known: true, pendingEntityIds: new Set() };
    }
    const pendingEntityIds = await this.safePendingEntityIds(activeVaultId);
    if (
      !pendingEntityIds ||
      this.deps.notes.activeVaultId !== activeVaultId ||
      this.deps.notes.isGuest
    ) {
      return { drained: false, known: false };
    }
    return { drained: false, known: true, pendingEntityIds };
  }

  /**
   * Acquires the per-vault serialization lock shared with `save`, `add`, and
   * `useTheirs` (waiting with a bounded timeout). Rejects on lock timeout.
   */
  withPendingLock<T>(
    vaultId: string,
    work: () => Promise<T>,
    options?: PendingChangesLockOptions,
  ): Promise<T> {
    return withPendingChangesLock(vaultId, work, options);
  }

  /**
   * Reads entity IDs touched by unapplied changes for `vaultId` without
   * triggering a save. Returns `null` if the vault is not open or reading fails.
   */
  async readPendingEntityIds(
    vaultId: string,
  ): Promise<ReadonlySet<string> | null> {
    if (this.openVault() !== vaultId) return null;
    const ids = await this.safePendingEntityIds(vaultId);
    if (!ids || this.openVault() !== vaultId) return null;
    return ids;
  }

  private async safePendingEntityIds(
    vaultId: string,
  ): Promise<Set<string> | null> {
    try {
      return pendingEntityIdsForVault(await this.load(vaultId), vaultId);
    } catch {
      return null;
    }
  }

  private async saveWaiting(
    vaultId: string,
    onIds: (ids: Set<string>) => void,
  ): Promise<boolean> {
    const readQueue = async () => {
      const changes = await this.load(vaultId);
      onIds(pendingEntityIdsForVault(changes, vaultId));
      return changes;
    };
    const initial = await readQueue();
    if (this.openVault() !== vaultId) return false;
    const hasWaiting = (changes: StoredChange[]) =>
      changes.some((c) => !c.problem);
    if (!this.running && !hasWaiting(initial)) return true;
    await this.save();
    if (!this.lastSaveOk || this.openVault() !== vaultId) return false;
    const after = await readQueue();
    return !hasWaiting(after);
  }

  private async saveAll(): Promise<void> {
    clearTimeout(this.retry);
    try {
      do {
        this.again = false;
        this.lastSaveOk = await this.saveOnce();
      } while (this.again);
    } catch (error) {
      this.lastSaveOk = false;
      console.warn("[ChatBridge] Could not save the stored changes", error);
      this.retryLater();
    }
  }

  /** Applies the chat app's text, additive label delta, or move on top of the user's version. */
  async useTheirs(change: StoredChange): Promise<void> {
    const vaultId = this.openVault();
    if (!vaultId || isForOtherVault(change, vaultId)) return;
    try {
      await withPendingChangesLock(vaultId, () =>
        this.run(() =>
          this.whileSaving(change, () => this.applyChosen(change)),
        ),
      );
    } catch (error) {
      if (isVaultWriteLockTimeoutError(error)) {
        this.deps.notify(
          "Other changes are being saved. Try again in a moment.",
          "error",
        );
        return;
      }
      throw error;
    }
  }

  private async applyChosen(change: StoredChange): Promise<void> {
    const vaultId = this.openVault();
    if (
      !vaultId ||
      isForOtherVault(change, vaultId) ||
      (change.kind !== "edit" &&
        change.kind !== "labels" &&
        change.kind !== "aliases" &&
        change.kind !== "move")
    )
      return;
    const { id } = change.edit;
    await this.deps.notes.loadEntityContent(id);
    const current = this.guard(vaultId, change.requestId, change.grantId);
    if (current()) await this.applyLoaded(change, vaultId, current);
  }

  private async applyLoaded(
    change: Kind<"edit"> | Kind<"labels"> | Kind<"aliases"> | Kind<"move">,
    vaultId: string,
    current: () => boolean,
  ): Promise<void> {
    const { notes, notify } = this.deps;
    const live = notes.entities[change.edit.id];
    if (!live) {
      if (change.kind === "move") {
        await this.setProblem(
          vaultId,
          change.requestId,
          "missing",
          change,
          change.grantId,
        );
      }
      notify(COULD_NOT_ADD, "error");
      return;
    }
    const result = await this.applyTheirs(change, live, current);
    if (result.status === "saved") {
      await this.remove(
        vaultId,
        change.requestId,
        "applied",
        change,
        false,
        change.grantId,
      );
      return;
    }
    if (!current()) return;
    if (change.kind === "move" && result.status === "invalid") {
      await this.setProblem(
        vaultId,
        change.requestId,
        this.moveProblemFor(result.reason),
        change,
        change.grantId,
      );
    } else if (change.kind === "edit" && result.status === "invalid") {
      await this.setProblem(
        vaultId,
        change.requestId,
        "invalid",
        change,
        change.grantId,
      );
      notify(
        `Could not rename ${change.title} and keep its previous name as an alias. Remove an alias first, then try again.`,
        "error",
      );
      return;
    }
    notify(COULD_NOT_ADD, "error");
  }

  private async applyTheirs(
    change: Kind<"edit"> | Kind<"labels"> | Kind<"aliases"> | Kind<"move">,
    live: NonNullable<
      ChatBridgeChangesDependencies["notes"]["entities"][string]
    >,
    current: () => boolean,
  ): Promise<{ status: string; reason?: MoveRefusalReason }> {
    const before = {
      id: change.edit.id,
      title: live.title,
      content: live.content ?? "",
      gmOnlyLore: live.lore ?? "",
      labels: normalizeEntityLabels(live.labels),
      aliases: normalizeEntityAliases(live.aliases),
      parentId: normalizeParentId(live.parent),
    };
    if (change.kind === "edit") {
      return { status: await this.deps.write(before, change.edit, current) };
    }
    if (change.kind === "labels") {
      return this.deps.writeLabels(before, change.edit, current);
    }
    if (change.kind === "aliases") {
      return this.deps.writeAliases(before, change.edit, current);
    }
    return this.deps.writeMove(before, change.edit, current);
  }

  private moveProblemFor(reason?: MoveRefusalReason): Outcome {
    if (reason === "cycle" || reason === "self_parent") return "cycle";
    if (reason === "subdirectory_root") return "subdirectory";
    return "missing";
  }

  /**
   * Saves changes from the list, because the user asked for it. That stands in
   * for the permission of a connection that has ended. Revisions still count,
   * so a newer edit by the user is kept.
   */
  async add(changes: StoredChange[]): Promise<void> {
    const vaultId = this.openVault();
    if (!vaultId || this.isAdding) return;
    this.isAdding = true;
    const { notify } = this.deps;
    const wanted = new Set(
      changes.map((change) =>
        changeIdentityKey(change.requestId, change.grantId),
      ),
    );
    try {
      const started = await this.runAlone(vaultId, () =>
        this.run(() => this.addWanted(wanted, vaultId)),
      );
      if (!started)
        notify(
          "Other changes are being saved. Try again in a moment.",
          "error",
        );
    } catch (error) {
      console.warn("[ChatBridge] Could not add the held changes", error);
      notify("Could not add the changes. They are still in the list.", "error");
    } finally {
      this.isAdding = false;
    }
  }

  private async runAlone(
    vaultId: string,
    work: () => Promise<void>,
  ): Promise<boolean> {
    let started = false;
    await this.deps.alone(async () => {
      try {
        await withLocalPendingChangesLock(vaultId, async () => {
          started = true;
          await work();
        });
      } catch (error) {
        if (!isVaultWriteLockTimeoutError(error)) throw error;
      }
    }, vaultId);
    return started;
  }

  private async addWanted(wanted: Set<string>, vaultId: string): Promise<void> {
    const tally = newTally();
    // In the order they were made, as one can build on another.
    const next = async () =>
      (await this.load(vaultId)).find(
        (change) =>
          change.problem &&
          wanted.has(changeIdentityKey(change.requestId, change.grantId)) &&
          !isForOtherVault(change, vaultId),
      );
    // Read again each time, as the user can discard one meanwhile.
    for (let change = await next(); change; change = await next()) {
      if (this.openVault() !== vaultId) break;
      wanted.delete(changeIdentityKey(change.requestId, change.grantId));
      await this.process(change, vaultId, tally);
    }
    this.report(tally, false);
    if (tally.skipped.size > 0 && this.openVault() === vaultId)
      this.deps.notify(couldNotAdd(tally.skipped.size), "error");
  }

  /** Saves one change, and takes it off the list or notes why it stays. */
  private async process(
    change: StoredChange,
    vaultId: string,
    { saved, clashed, skipped }: Tally,
  ): Promise<void> {
    const { requestId, grantId } = change;
    // One that may build on a skipped change has to wait as well.
    if (skipped.blocks(change)) {
      skipped.add(change);
      return;
    }
    const outcome = await this.whileSaving(change, async () => {
      const next = await this.saveChange(change, vaultId);
      if (next === "done") {
        await this.remove(
          vaultId,
          requestId,
          "applied",
          change,
          false,
          grantId,
        );
      }
      return next;
    });
    if (outcome === "done") {
      saved.push(change);
      return;
    }
    if (this.lifecycle.isDiscarded(requestId, grantId)) return;
    if (outcome === "later") return skipped.add(change);
    clashed.push(change);
    await this.setProblem(vaultId, requestId, outcome, change, grantId);
  }

  /** Marks it in the list, as a write that has begun cannot be stopped. */
  private async whileSaving<T>(
    { requestId, grantId }: StoredChange,
    task: () => Promise<T>,
  ): Promise<T> {
    const key = changeIdentityKey(requestId, grantId);
    this.lifecycle.begin(requestId, grantId);
    this.saving = new Set([...this.saving, key]);
    try {
      return await task();
    } finally {
      this.lifecycle.finish(requestId, grantId);
      this.saving = new Set([...this.saving].filter((id) => id !== key));
    }
  }

  /** For after the user has cleared the way, such as by renaming an entry. */
  tryAgain(change: StoredChange): Promise<void> {
    return this.add([change]);
  }

  async discard(change: StoredChange): Promise<boolean> {
    const vaultId = this.openVault();
    if (
      !vaultId ||
      !this.lifecycle.markDiscarded(change.requestId, change.grantId)
    )
      return false;
    return this.remove(
      vaultId,
      change.requestId,
      "discarded",
      change,
      true,
      change.grantId,
    );
  }

  private run(task: () => Promise<void>): Promise<void> {
    return this.lifecycle.run(task);
  }

  /** False once the vault is closed or the user has discarded the change. */
  private guard(
    vaultId: string,
    requestId: string,
    grantId?: string,
  ): () => boolean {
    return this.lifecycle.createGuard(
      requestId,
      () => this.openVault() === vaultId,
      grantId,
    );
  }

  /** The vault that can be saved to right now. */
  private openVault(): string | null {
    const { activeVaultId, isGuest, isInitialized, status } = this.deps.notes;
    const isReady = isInitialized && !isGuest && hasEntries(status);
    return isReady ? activeVaultId : null;
  }

  private async saveOnce(): Promise<boolean> {
    const vaultId = this.openVault();
    if (!vaultId) return false;
    const tally = newTally();
    const held: StoredChange[] = [];
    const started = await this.runAlone(vaultId, () =>
      this.run(async () => {
        for (;;) {
          // Read again each time, as the worker can add more meanwhile.
          const next = (await this.load(vaultId)).find(
            (change) => !change.problem && !tally.skipped.has(change),
          );
          if (!next || this.openVault() !== vaultId) return;
          const reason = await whyHeld(next, vaultId, this.deps.settings);
          if (reason) await this.hold(next, vaultId, reason, held);
          else await this.process(next, vaultId, tally);
        }
      }),
    );
    // Another tab that is saving may close before it has finished.
    if (!started || tally.skipped.size > 0) this.retryLater();
    if (this.openVault() === vaultId) await this.show(vaultId);
    this.report(tally);
    this.reportHeld(held);
    return started && tally.skipped.size === 0 && this.openVault() === vaultId;
  }

  private async hold(
    change: StoredChange,
    vaultId: string,
    reason: HeldReason,
    held: StoredChange[],
  ): Promise<void> {
    // An image request has no content, and ends with its connection.
    if (change.kind === "image-transfer") {
      await this.remove(
        vaultId,
        change.requestId,
        undefined,
        change,
        false,
        change.grantId,
      );
      return;
    }
    held.push(change);
    await this.setProblem(
      vaultId,
      change.requestId,
      reason,
      change,
      change.grantId,
    );
  }

  private reportHeld(held: StoredChange[]): void {
    if (held.length === 0) return;
    const count = held.length === 1 ? "1 change" : `${held.length} changes`;
    this.deps.notify(
      `${count} from ${madeBy(held)} not added, because the connection may no longer change this vault. Open Settings, then AI, to decide.`,
      "error",
    );
  }

  /** Without `named`, no entry title goes into a notice. */
  private report({ saved, clashed }: Tally, named = true): void {
    const { notify } = this.deps;
    const savedVaultChanges = saved.filter(
      (change) => change.kind !== "image-transfer",
    );
    if (named && savedVaultChanges.length === 1)
      notify(
        `Added ${madeBy(savedVaultChanges)}'s change to ${savedVaultChanges[0].title}.`,
        "info",
      );
    else if (savedVaultChanges.length > 0)
      notify(
        `Added ${savedVaultChanges.length === 1 ? "1 change" : `${savedVaultChanges.length} changes`} from ${madeBy(savedVaultChanges)} to your vault.`,
        "info",
      );
    if (clashed.length > 0)
      notify(
        `Not everything from ${madeBy(clashed)} could be added (${clashed.length}). Open Settings, then AI, to decide.`,
        "error",
      );
  }

  private saveChange(change: StoredChange, vaultId: string): Promise<Outcome> {
    const current = this.guard(vaultId, change.requestId, change.grantId);
    if (change.kind === "edit") return this.saveEdit(change, current);
    if (change.kind === "labels") return this.saveLabels(change, current);
    if (change.kind === "aliases") return this.saveAliases(change, current);
    if (change.kind === "move") return this.saveMove(change, current);
    if (change.kind === "entry") return this.saveEntry(change, current);
    if (change.kind === "relationship")
      return this.saveRelationship(change, current);
    if (change.kind === "image-transfer")
      return this.adoptImageTransfer(change, current);
    return this.saveLink(change, current);
  }

  private async adoptImageTransfer(
    change: Kind<"image-transfer">,
    current: () => boolean,
  ): Promise<Outcome> {
    const handler = this.deps.onImageTransfer ?? registeredImageTransferHandler;
    if (!handler || !enterCommitting(current)) return "later";
    const adopted = await handler(change);
    return adopted === false ? "later" : "done";
  }

  /** The vault has the change already, but an earlier write may have failed. */
  private async doneOnDisk(
    id: string,
    current: () => boolean,
  ): Promise<Outcome> {
    const vaultId = this.openVault();
    if (!vaultId || !enterCommitting(current)) return "later";
    return (await this.deps.notes.confirmSaved(id, vaultId)) ? "done" : "later";
  }

  private async saveEdit(
    { before, edit }: Kind<"edit">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, write } = this.deps;
    if (!Object.hasOwn(notes.entities, edit.id)) return "missing";
    const result = await write(before, edit, current);
    if (result === "saved") return "done";
    if (result === "invalid") return "invalid";
    if (result !== "conflict") return "later";
    // It may have been saved just before the page was closed.
    const { title, content, lore, aliases } = notes.entities[edit.id];
    const live = { title, content, gmOnlyLore: lore };
    if (edit.field === "title" && edit.preserveOldTitleAsAlias) {
      const planned = planTitleRenameAliases(before, edit.body, true);
      if (!planned.ok) return "invalid";
      return live.title === edit.body && sameAliases(aliases, planned.aliases)
        ? this.doneOnDisk(edit.id, current)
        : "conflict";
    }
    return live[edit.field] === edit.body
      ? this.doneOnDisk(edit.id, current)
      : "conflict";
  }

  private async saveLabels(
    { before, edit }: Kind<"labels">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, writeLabels } = this.deps;
    if (!Object.hasOwn(notes.entities, edit.id)) return "missing";
    const result = await writeLabels(before, edit, current);
    if (result.status === "saved") return "done";
    if (result.status !== "conflict") return "later";
    // It may have been saved just before the page was closed.
    const live = notes.entities[edit.id];
    const expected = applyLabelMutation(before.labels, edit);
    return live && sameLabels(live.labels, expected)
      ? this.doneOnDisk(edit.id, current)
      : "conflict";
  }

  private async saveAliases(
    { before, edit }: Kind<"aliases">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, writeAliases } = this.deps;
    if (!Object.hasOwn(notes.entities, edit.id)) return "missing";
    const result = await writeAliases(before, edit, current);
    if (result.status === "saved") return "done";
    if (result.status !== "conflict") return "later";
    // It may have been saved just before the page was closed.
    const live = notes.entities[edit.id];
    const expected = applyAliasMutation(before.aliases, edit);
    return live && sameAliases(live.aliases, expected)
      ? this.doneOnDisk(edit.id, current)
      : "conflict";
  }

  private async saveMove(
    { before, edit }: Kind<"move">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, writeMove } = this.deps;
    if (!Object.hasOwn(notes.entities, edit.id)) return "missing";
    if (
      edit.newParentId !== null &&
      !Object.hasOwn(notes.entities, edit.newParentId)
    ) {
      return "missing";
    }
    const result = await writeMove(before, edit, current);
    if (result.status === "saved") return "done";
    if (result.status === "invalid") return this.moveProblemFor(result.reason);
    if (result.status !== "conflict") return "later";
    // It may have been saved just before the page was closed.
    const live = notes.entities[edit.id];
    return live && normalizeParentId(live.parent) === edit.newParentId
      ? this.doneOnDisk(edit.id, current)
      : "conflict";
  }

  private async saveEntry(
    { id, command }: Kind<"entry">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, create } = this.deps;
    const { status } = await create(command, current, id);
    if (status === "saved") return "done";
    if (status === "invalid") return "missing";
    if (status !== "conflict") return "later";
    await notes.loadEntityContent(id);
    const live = notes.entities[id];
    const isSame =
      live &&
      normalTitle(live.title) === normalTitle(command.title) &&
      (live.content ?? "") === (command.content ?? "") &&
      (live.lore ?? "") === (command.gmOnlyLore ?? "") &&
      sameLabels(live.labels, command.labels) &&
      sameAliases(live.aliases, command.aliases);
    return isSame ? this.doneOnDisk(id, current) : "conflict";
  }

  private async saveLink(
    { command }: Kind<"link">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { status } = await this.deps.create(command, current);
    // A conflict means that the link is there already.
    if (status === "conflict")
      return this.doneOnDisk(command.sourceId, current);
    if (status === "saved") return "done";
    return status === "invalid" ? "missing" : "later";
  }

  private async saveRelationship(
    { command, after }: Kind<"relationship">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, writeRelationship } = this.deps;
    const { sourceId, targetId } = command;
    if (!Object.hasOwn(notes.entities, sourceId)) return "missing";
    const { status } = await writeRelationship(command, current);
    if (status === "saved") return "done";
    if (status !== "conflict" && status !== "invalid") return "later";
    // It may have been saved just before the page was closed.
    const live = notes.entities[sourceId];
    if (!live) return "missing";
    return areSameLinks(linksTo(live.connections, targetId), after)
      ? this.doneOnDisk(sourceId, current)
      : "conflict";
  }

  private retryLater(): void {
    clearTimeout(this.retry);
    if (this.stopListening)
      this.retry = setTimeout(() => void this.save(), RETRY_MS);
  }

  private async load(vaultId: string): Promise<StoredChange[]> {
    const key = CHAT_BRIDGE_CHANGES_PREFIX + vaultId;
    return (await this.deps.settings.get(key))?.value ?? [];
  }

  private async show(vaultId: string): Promise<void> {
    const epoch = this.viewEpoch;
    this.loadingVaultId = vaultId;
    try {
      const changes = await this.load(vaultId);
      if (epoch !== this.viewEpoch || this.openVault() !== vaultId) return;
      this.pending = changes;
      this.problems = changes.filter((c) => c.problem);
      this.waiting = changes.length - this.problems.length;
      this.pendingVaultId = vaultId;
    } finally {
      if (this.loadingVaultId === vaultId && epoch === this.viewEpoch) {
        this.loadingVaultId = null;
      }
    }
  }

  private receiptOutcomeFor(
    problem: Outcome | HeldReason,
  ): ChangeReceiptOutcome | undefined {
    if (problem === "conflict") return "conflicted";
    if (problem === "ended" || problem === "other-vault") return undefined;
    return "failed";
  }

  private async setProblem(
    vaultId: string,
    requestId: string,
    problem: Outcome | HeldReason,
    change?: StoredChange,
    grantId = change?.grantId,
  ): Promise<void> {
    await this.update(
      vaultId,
      requestId,
      (changes) =>
        changes.map((c) =>
          matchesChangeIdentity(c, requestId, grantId) ? { ...c, problem } : c,
        ),
      this.receiptOutcomeFor(problem),
      change,
      true,
      grantId,
    );
  }

  private remove(
    vaultId: string,
    requestId: string,
    outcome?: ChangeReceiptOutcome,
    change?: StoredChange,
    requirePresent = false,
    grantId = change?.grantId,
  ): Promise<boolean> {
    return this.update(
      vaultId,
      requestId,
      (changes) =>
        changes.filter((c) => !matchesChangeIdentity(c, requestId, grantId)),
      outcome,
      change,
      requirePresent,
      grantId,
    );
  }

  /** In one transaction, because the worker adds to the same list. */
  private async update(
    vaultId: string,
    requestId: string,
    edit: (changes: StoredChange[]) => StoredChange[],
    outcome?: ChangeReceiptOutcome,
    change?: StoredChange,
    requirePresent = false,
    grantId = change?.grantId,
  ): Promise<boolean> {
    const { removed } = await updateQueueWithReceipt({
      settings: this.deps.settings,
      vaultId,
      requestId,
      grantId,
      outcome,
      change,
      editQueue: edit,
      requirePresent,
    });
    if (this.openVault() === vaultId) await this.show(vaultId);
    return removed;
  }
}

export const chatBridgeChanges = new ChatBridgeChanges();

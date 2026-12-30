import {
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseGrantRegistryState,
} from "schema";
import {
  applyLabelMutation,
  normalizeParentId,
  normalTitle,
  verifyStoredChangeGrant,
  type MoveRefusalReason,
  type StoredChange,
} from "chat-bridge-engine";
import {
  CHAT_BRIDGE_AI_DISABLED_KEY,
  CHAT_BRIDGE_CHANGES_PREFIX,
  CHAT_BRIDGE_CHANNEL,
  CHAT_BRIDGE_GRANTS_KEY,
  CHAT_BRIDGE_NEW_CHANGES,
  chatClientName,
} from "#lib/config/chat-bridge.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { entityDb } from "#lib/utils/entity-db.js";
import { vaultCreator } from "./chat-bridge-create";
import {
  sameAliases,
  sameLabels,
  vaultLabelWriter,
  vaultMover,
  vaultWriter,
} from "./chat-bridge-write";
import { entityEditingRegistry } from "./entity-editing-registry";

const LOCK = "codex-chat-bridge-changes";
// For an entry that is being edited, or a file that could not be read.
const RETRY_MS = 15_000;

/** "done", "later" to try again, or what the user has to decide about. */
type Outcome =
  | "done"
  | "later"
  | "conflict"
  | "missing"
  | "cycle"
  | "subdirectory";
type Kind<K extends StoredChange["kind"]> = Extract<StoredChange, { kind: K }>;

export interface ChatBridgeChangesDependencies {
  notes: Pick<
    typeof vault,
    | "activeVaultId"
    | "entities"
    | "isGuest"
    | "isInitialized"
    | "loadEntityContent"
    | "status"
  >;
  write: ReturnType<typeof vaultWriter>;
  writeLabels: ReturnType<typeof vaultLabelWriter>;
  writeMove: ReturnType<typeof vaultMover>;
  create: ReturnType<typeof vaultCreator>;
  settings: typeof entityDb.appSettings;
  /** Runs this in one tab at a time, and not at all when another is busy. */
  alone: (run: () => Promise<void>) => Promise<void>;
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
  writeMove: vaultMover(vault, isEditing),
  create: vaultCreator(vault, isEditing),
  settings: entityDb.appSettings,
  alone: async (run) => {
    if (!navigator.locks) return run();
    await navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => {
      if (lock) await run();
    });
  },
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
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    stop();
    channel.close();
    document.removeEventListener("visibilitychange", onVisible);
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

export class ChatBridgeChanges {
  /** Changes of the open vault that need the user. */
  problems = $state.raw<StoredChange[]>([]);
  private readonly deps: ChatBridgeChangesDependencies;
  private stopListening: (() => void) | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private isBusy = false;
  private again = false;

  constructor(deps: Partial<ChatBridgeChangesDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  /** Safe to call twice. */
  start(): void {
    this.stopListening ??= this.deps.listen(() => void this.save());
  }

  stop(): void {
    this.stopListening?.();
    this.stopListening = null;
    clearTimeout(this.retry);
  }

  /** Saves everything that waits for the open vault. */
  async save(): Promise<void> {
    if (this.isBusy) {
      this.again = true;
      return;
    }
    this.isBusy = true;
    clearTimeout(this.retry);
    try {
      do {
        this.again = false;
        await this.saveOnce();
      } while (this.again);
    } catch (error) {
      console.warn("[ChatBridge] Could not save the stored changes", error);
      this.retryLater();
    } finally {
      this.isBusy = false;
    }
  }

  /** Applies the chat app's text, additive label delta, or move on top of the user's version. */
  async useTheirs(change: StoredChange): Promise<void> {
    const vaultId = this.openVault();
    if (
      !vaultId ||
      (change.kind !== "edit" &&
        change.kind !== "labels" &&
        change.kind !== "move")
    )
      return;
    if (!(await this.verifyChangeGrant(change, vaultId))) {
      await this.remove(vaultId, change.requestId);
      return;
    }
    const { notes, notify } = this.deps;
    const { id } = change.edit;
    await notes.loadEntityContent(id);
    if (this.openVault() !== vaultId) return;
    const live = notes.entities[id];
    if (!live) {
      if (change.kind === "move") {
        await this.setProblem(vaultId, change.requestId, "missing");
      }
      notify(
        `Could not change ${change.title}. Close it if you are editing it, then try again.`,
        "error",
      );
      return;
    }
    const result = await this.applyTheirs(
      change,
      live,
      () => this.openVault() === vaultId,
    );
    if (result.status === "saved")
      return this.remove(vaultId, change.requestId);
    if (this.openVault() !== vaultId) return;
    if (change.kind === "move" && result.status === "invalid") {
      await this.setProblem(
        vaultId,
        change.requestId,
        this.moveProblemFor(result.reason),
      );
    }
    notify(
      `Could not change ${change.title}. Close it if you are editing it, then try again.`,
      "error",
    );
  }

  private async applyTheirs(
    change: Kind<"edit"> | Kind<"labels"> | Kind<"move">,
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
    return this.deps.writeMove(before, change.edit, current);
  }

  private moveProblemFor(reason?: MoveRefusalReason): Outcome {
    if (reason === "cycle" || reason === "self_parent") return "cycle";
    if (reason === "subdirectory_root") return "subdirectory";
    return "missing";
  }

  /** For after the user has cleared the way, such as by renaming an entry. */
  async tryAgain(change: StoredChange): Promise<void> {
    const { requestId } = change;
    const vaultId = this.openVault();
    if (!vaultId) return;
    if (!(await this.verifyChangeGrant(change, vaultId))) {
      await this.remove(vaultId, requestId);
      return;
    }
    await this.update(vaultId, (changes) =>
      changes.map((item) =>
        item.requestId === requestId ? { ...item, problem: undefined } : item,
      ),
    );
    await this.save();
  }

  async discard({ requestId }: StoredChange): Promise<void> {
    const vaultId = this.openVault();
    if (vaultId) await this.remove(vaultId, requestId);
  }

  /** The vault that can be saved to right now. */
  private openVault(): string | null {
    const { activeVaultId, isGuest, isInitialized, status } = this.deps.notes;
    const isReady = isInitialized && !isGuest && hasEntries(status);
    return isReady ? activeVaultId : null;
  }

  private async verifyChangeGrant(
    change: StoredChange,
    vaultId: string,
  ): Promise<boolean> {
    if (change.vaultId !== undefined && change.vaultId !== vaultId) {
      return false;
    }
    if (change.scope !== undefined && change.scope !== "read_write") {
      return false;
    }
    const [disabledRow, grantsRow] = await Promise.all([
      this.deps.settings.get(CHAT_BRIDGE_AI_DISABLED_KEY),
      this.deps.settings.get(CHAT_BRIDGE_GRANTS_KEY),
    ]);
    if (disabledRow !== undefined && disabledRow.value !== false) {
      return false;
    }
    if (grantsRow !== undefined || change.grantId !== undefined) {
      const registry = grantsRow
        ? parseGrantRegistryState(grantsRow.value)
        : null;
      const check = verifyStoredChangeGrant({
        registry,
        sessionKey: change.connectionId,
        vaultId,
        grantId: change.grantId,
        now: Date.now(),
        requireWrite: true,
      });
      if (!check.ok) return false;
    }
    return true;
  }

  private async saveOnce(): Promise<void> {
    const vaultId = this.openVault();
    if (!vaultId) return;
    const saved: StoredChange[] = [];
    const clashed: StoredChange[] = [];
    await this.deps.alone(async () => {
      for (;;) {
        // Read again each time, as the worker can add more meanwhile.
        const next = (await this.load(vaultId)).find((c) => !c.problem);
        if (!next || this.openVault() !== vaultId) return;
        if (!(await this.verifyChangeGrant(next, vaultId))) {
          await this.remove(vaultId, next.requestId);
          continue;
        }
        const outcome = await this.saveChange(next, vaultId);
        // The rest may build on this one, so it has to wait as well.
        if (outcome === "later") return this.retryLater();
        if (outcome === "done") {
          saved.push(next);
          await this.remove(vaultId, next.requestId);
        } else {
          clashed.push(next);
          await this.update(vaultId, (changes) =>
            changes.map((change) =>
              change.requestId === next.requestId
                ? { ...change, problem: outcome }
                : change,
            ),
          );
        }
      }
    });
    if (this.openVault() === vaultId) await this.show(vaultId);
    this.report(saved, clashed);
  }

  private report(saved: StoredChange[], clashed: StoredChange[]): void {
    const { notify } = this.deps;
    const savedVaultChanges = saved.filter(
      (change) => change.kind !== "image-transfer",
    );
    if (savedVaultChanges.length === 1)
      notify(
        `Added ${madeBy(savedVaultChanges)}'s change to ${savedVaultChanges[0].title}.`,
        "info",
      );
    else if (savedVaultChanges.length > 1)
      notify(
        `Added ${savedVaultChanges.length} changes from ${madeBy(savedVaultChanges)} to your vault.`,
        "info",
      );
    if (clashed.length > 0)
      notify(
        `Not everything from ${madeBy(clashed)} could be added (${clashed.length}). Open Settings, then AI, to decide.`,
        "error",
      );
  }

  private saveChange(change: StoredChange, vaultId: string): Promise<Outcome> {
    const current = () => this.openVault() === vaultId;
    if (change.kind === "edit") return this.saveEdit(change, current);
    if (change.kind === "labels") return this.saveLabels(change, current);
    if (change.kind === "move") return this.saveMove(change, current);
    if (change.kind === "entry") return this.saveEntry(change, current);
    if (change.kind === "image-transfer")
      return this.adoptImageTransfer(change);
    return this.saveLink(change, current);
  }

  private async adoptImageTransfer(
    change: Kind<"image-transfer">,
  ): Promise<Outcome> {
    const handler = this.deps.onImageTransfer ?? registeredImageTransferHandler;
    if (!handler) return "later";
    const adopted = await handler(change);
    return adopted === false ? "later" : "done";
  }

  private async saveEdit(
    { before, edit }: Kind<"edit">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { notes, write } = this.deps;
    if (!Object.hasOwn(notes.entities, edit.id)) return "missing";
    const result = await write(before, edit, current);
    if (result === "saved") return "done";
    if (result !== "conflict") return "later";
    // It may have been saved just before the page was closed.
    const { title, content, lore } = notes.entities[edit.id];
    const live = { title, content, gmOnlyLore: lore };
    return live[edit.field] === edit.body ? "done" : "conflict";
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
    return live && sameLabels(live.labels, expected) ? "done" : "conflict";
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
      ? "done"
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
    return isSame ? "done" : "conflict";
  }

  private async saveLink(
    { command }: Kind<"link">,
    current: () => boolean,
  ): Promise<Outcome> {
    const { status } = await this.deps.create(command, current);
    // A conflict means that the link is there already.
    if (status === "saved" || status === "conflict") return "done";
    return status === "invalid" ? "missing" : "later";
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
    this.problems = (await this.load(vaultId)).filter((c) => c.problem);
  }

  private setProblem(
    vaultId: string,
    requestId: string,
    problem: Outcome,
  ): Promise<void> {
    return this.update(vaultId, (changes) =>
      changes.map((change) =>
        change.requestId === requestId ? { ...change, problem } : change,
      ),
    );
  }

  private remove(vaultId: string, requestId: string): Promise<void> {
    return this.update(vaultId, (changes) =>
      changes.filter((change) => change.requestId !== requestId),
    );
  }

  /** In one transaction, because the worker adds to the same list. */
  private async update(
    vaultId: string,
    edit: (changes: StoredChange[]) => StoredChange[],
  ): Promise<void> {
    const { settings } = this.deps;
    const key = CHAT_BRIDGE_CHANGES_PREFIX + vaultId;
    await settings.db.transaction("rw", settings, async () => {
      const value = edit((await settings.get(key))?.value ?? []);
      if (value.length === 0) await settings.delete(key);
      else await settings.put({ key, value, updatedAt: Date.now() });
    });
    if (this.openVault() === vaultId) await this.show(vaultId);
  }
}

export const chatBridgeChanges = new ChatBridgeChanges();

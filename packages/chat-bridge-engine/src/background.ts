import {
  hasEntityDescription,
  normalizeEntityAliases,
  normalizeEntityLabels,
  parseImageTransferStatusQuery,
  VaultGraphAnalysisLimitError,
  type RequestEnvelope,
} from "schema";
import { answerCommand, isGrantCurrent, rankNotes } from "./answer";
import {
  buildHandlerErrorReply,
  buildWorkerMetaFields,
  makeClientDiagnostics,
} from "./capabilities";
import {
  storeChange,
  withChanges,
  type AddResult,
  type StoredChange,
  type StoredVault,
} from "./changes";
import { attachVaultIdToReply } from "./edits";
import {
  optionalEntryFields,
  connectionsOf,
  toEntityImageDiscoverySource,
  toSharedNote,
  type VaultEntry,
} from "./entries";
import { formatTransferStatusReply } from "./image-transfers";
import { aggregateLabels } from "./labels";
import { isEnvelopeCurrent } from "./scope";
import type {
  BridgeCommand,
  NoteSource,
  ShareGrant,
  VaultNoteSummary,
} from "./types";

// A browser stops a service worker that runs for five minutes. Whatever comes
// after this gets a new wake-up.
const MAX_RUN_MS = 4 * 60 * 1000;
// The time limit of each try. An awake relay answers at once.
const QUICK_MS = [5000, 10_000, 10_000];
// It holds a call for up to 20 seconds when there is nothing to do.
const WAITING_MS = [25_000, 25_000, 25_000];
// After a wake-up there should be work. If not, the next try can wait for it.
const FIRST_MS = [5000, 25_000, 25_000];
const RETRY_MS = 500;

/** What a service worker needs to answer without the page. */
export interface BackgroundShare {
  key: string;
  relayUrl: string;
  grant: ShareGrant;
  /** The connected chat app. Older shares do not have it. */
  client?: string;
  /** Another vault is open in the app, so refuse everything. */
  paused?: boolean;
}

export interface BackgroundDependencies {
  /** The share as it is right now, or null once the user has ended it. */
  loadShare(): Promise<BackgroundShare | null>;
  /** Whether AI features are currently disabled on this device. */
  isAiDisabled?: () => Promise<boolean>;
  /** Forgets this share, unless another one has replaced it. */
  forgetShare(key: string): Promise<void>;
  /** Stores a new end for this share, unless the user has ended it. */
  renewShare(key: string, expiresAt: number): Promise<void>;
  /** Reads the vault as it is stored on this device now. */
  openVault(
    share: BackgroundShare,
    envelope?: RequestEnvelope,
  ): Promise<OpenedVault>;
  /** Stores a change for the page. See `ChangeStore.add`. */
  addChange(
    share: BackgroundShare,
    change: StoredChange,
    seen: StoredChange[],
    envelope?: RequestEnvelope,
  ): Promise<AddResult>;
  /** Optional exclusive lock wrapping openVault, planning, and addChange in `store`. */
  withStoreLock?: <T>(vaultId: string, work: () => Promise<T>) => Promise<T>;
  /** A change is stored, and so many are waiting for the page in all. */
  onStored(change: StoredChange, waiting: number): Promise<void>;
  /** A change is waiting at a relay that leaves it to the page. */
  onWaitingWrite(): Promise<void>;
  /** The chat app asks for a picture, which only the page in front may send. */
  onWaitingPicture?(): Promise<void>;
  /** Something was refused because another vault is open. */
  onPaused?(): Promise<void>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
  appOrigin?: string;
  multiVaultEnabled?: boolean;
  /** A signal that aborts after this long. */
  timeLimit?: (ms: number) => AbortSignal;
  /** Optional safe build identifier (e.g. `__APP_VERSION__`) for relay diagnostics. */
  clientVersion?: string;
}

/** The stored vault, and which of its entries players cannot see. */
export interface OpenedVault extends StoredVault {
  isSecret: (entry: VaultEntry) => boolean;
  /** True when AI features were disabled on this device as the vault opened. */
  aiDisabled?: boolean;
}

function toVaultNoteSummary(
  entry: VaultEntry,
  text: { content: string; lore: string },
  hidden: boolean,
  includeBodies = true,
): VaultNoteSummary {
  return {
    id: entry.id,
    title: entry.title,
    type: entry.type,
    labels: normalizeEntityLabels(entry.labels),
    aliases: normalizeEntityAliases(entry.aliases),
    hidden,
    ...optionalEntryFields(entry),
    ...(includeBodies
      ? { content: text.content, lore: text.lore }
      : {
          hasDescription: hasEntityDescription({
            summary: entry.summary,
            content: text.content,
            lore: text.lore,
          }),
        }),
    textLoaded: true,
    ...(entry.image !== undefined ? { image: entry.image } : {}),
    ...(typeof entry.parent === "string" ? { parent: entry.parent } : {}),
    ...(entry.connections !== undefined
      ? { connections: entry.connections }
      : {}),
  };
}

const utf8Encoder = new TextEncoder();

function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

/** A vault as stored on this device: entries, and their text by entry ID. */
export function storedVault<Entry extends VaultEntry>(
  vaultId: string,
  entries: Entry[],
  texts: Map<string, { content: string; lore: string }>,
  isSecret: (entry: Entry) => boolean,
  aiDisabled = false,
): NoteSource {
  let cachedById: Map<string, Entry> | null = null;
  const getById = () =>
    (cachedById ??= new Map(entries.map((entry) => [entry.id, entry])));
  const read = (id: string, maxBytes?: number) => {
    if (aiDisabled) return null;
    const entry = getById().get(id);
    const text = texts.get(id);
    // Without its text, an entry would look empty, so say nothing instead.
    if (!entry || !text) return null;
    if (maxBytes !== undefined) {
      const byteSize =
        measureUtf8Bytes(text.content) + measureUtf8Bytes(text.lore);
      if (byteSize > maxBytes) {
        throw new VaultGraphAnalysisLimitError("entities", byteSize, maxBytes);
      }
    }
    return toSharedNote(entry, text, isSecret(entry));
  };
  return {
    activeVaultId: () => vaultId,
    readNote: async (id, options) => read(id, options?.maxBytes),
    findNotes: async (query, limit) =>
      aiDisabled
        ? []
        : rankNotes(
            entries.map(({ id }) => read(id)).filter((note) => note !== null),
            query,
            limit,
          ),
    connectionsOf: (id) =>
      aiDisabled
        ? []
        : connectionsOf(id, (other) => getById().get(other), entries, isSecret),
    listLabels: async () =>
      aiDisabled
        ? []
        : aggregateLabels(
            (function* () {
              for (const entry of entries) {
                if (texts.has(entry.id)) {
                  yield { labels: entry.labels, hidden: isSecret(entry) };
                }
              }
            })(),
          ),
    listNotes: async (options) => {
      if (aiDisabled) return [];
      const maxExamined = options?.maxExamined;
      const includeBodies = options?.includeBodies !== false;
      const summaries: VaultNoteSummary[] = [];
      let examined = 0;
      for (let i = 0; i < entries.length; i++) {
        examined++;
        if (maxExamined !== undefined && examined > maxExamined) {
          throw new VaultGraphAnalysisLimitError(
            "entities",
            examined,
            maxExamined,
          );
        }
        const entry = entries[i];
        const text = texts.get(entry.id);
        if (!text) continue;
        summaries.push(
          toVaultNoteSummary(entry, text, isSecret(entry), includeBodies),
        );
      }
      return summaries;
    },
    readEntityImages: async (id) => {
      if (aiDisabled) return null;
      const entry = getById().get(id);
      return entry && texts.has(id)
        ? toEntityImageDiscoverySource(entry, isSecret(entry))
        : null;
    },
  };
}

interface Work {
  reads: Request[];
  writes: number;
  /** Requests for a picture. Missing at a relay that does not wait for them. */
  pictures?: number;
  /**
   * The IDs behind `writes` and `pictures`, which a paused share refuses.
   * Missing at an older relay.
   */
  forPage?: string[];
  /** Missing at a relay that leaves changes to the page. */
  changes?: Request[];
  /** A change came in while this waited. Ask again to get it. */
  again?: boolean;
  /** When the share ends now. Missing at a relay that never renews. */
  expiresAt?: number;
}
type Request = { id: string } & BridgeCommand;

/** One wake-up. Each round reads the share again, as the user can end it. */
class BackgroundRun {
  private readonly send: NonNullable<BackgroundDependencies["fetch"]>;
  private readonly now: () => number;
  private readonly timeLimit: (ms: number) => AbortSignal;
  /**
   * The relay uses no cookies. This only picks which of the browser's two sets
   * of open connections to use, see `post`.
   */
  private credentials: "omit" | "include" = "omit";

  constructor(private readonly deps: BackgroundDependencies) {
    this.send = deps.fetch ?? ((url, init) => fetch(url, init));
    this.now = deps.now ?? (() => Date.now());
    this.timeLimit = deps.timeLimit ?? ((ms) => AbortSignal.timeout(ms));
  }

  private get multiVaultEnabled(): boolean {
    return this.deps.multiVaultEnabled === true;
  }

  private isDisabled(): Promise<boolean> {
    return this.deps.isAiDisabled
      ? this.deps.isAiDisabled()
      : Promise.resolve(false);
  }

  async run(): Promise<void> {
    const stopAt = this.now() + MAX_RUN_MS;
    let limits = FIRST_MS;
    while (this.now() < stopAt) {
      if (await this.isDisabled()) return;
      const share = await this.deps.loadShare();
      const work = share && (await this.take(share, limits));
      if (!work) return;
      limits = work.again ? QUICK_MS : WAITING_MS;
      // Asked again, because the relay can take a while to hand over work.
      if (!this.multiVaultEnabled && (await this.isPaused(share))) {
        await this.refusePaused(share, work);
        continue;
      }
      // In order and first, so that a read after a change shows it.
      if (!(await this.storeChanges(share, work.changes ?? []))) return;
      await this.handle(share, work);
    }
  }

  private async isPaused({ key }: BackgroundShare): Promise<boolean> {
    const saved = await this.deps.loadShare();
    return saved?.key === key && saved.paused === true;
  }

  private async refusePaused(
    share: BackgroundShare,
    { reads, changes = [], forPage = [] }: Work,
  ): Promise<void> {
    const ids = [...changes, ...reads].map(({ id }) => id).concat(forPage);
    await Promise.all(ids.map((id) => this.replyPaused(share, id)));
  }

  private async replyPaused(share: BackgroundShare, id: string) {
    const { ok } = await this.post(share, "/answer", {
      id,
      refused: "true",
      paused: "true",
    });
    // If not, the page answered it or is saving it, so nothing was refused.
    if (ok) await this.deps.onPaused?.();
  }

  private async storeChanges(
    share: BackgroundShare,
    changes: Request[],
  ): Promise<boolean> {
    for (const change of changes) {
      if (await this.isDisabled()) return false;
      await this.store(share, change);
    }
    return !(await this.isDisabled());
  }

  /** What is waiting. Null when there is nothing, or the share has ended. */
  private async take(
    share: BackgroundShare,
    limits: number[],
  ): Promise<Work | null> {
    const expired = this.now() >= share.grant.expiresAt;
    const response = expired
      ? null
      : await this.post(
          share,
          "/take",
          {
            changes: "true",
            asksAgain: "true",
            ...buildWorkerMetaFields(this.deps.clientVersion),
          },
          limits,
        );
    if (!response || response.status === 410 || response.status === 403) {
      await this.deps.forgetShare(share.key);
      return null;
    }
    if (!response.ok) return null;
    const work = (await response.json()) as Work;
    const { expiresAt } = work;
    if (Number.isFinite(expiresAt) && expiresAt !== share.grant.expiresAt)
      await this.deps.renewShare(share.key, expiresAt!);
    // The relay already waited for a while, so an empty answer is the end.
    const count =
      work.reads.length +
      work.writes +
      (work.pictures ?? 0) +
      (work.changes ?? []).length;
    return count > 0 || work.again ? work : null;
  }

  private readAuthKey(read: Request, defaultVaultId: string): string {
    const env = read.envelope;
    if (!env) return defaultVaultId;
    return JSON.stringify([
      env.vaultId,
      env.grantId,
      env.connectionId,
      env.clientId,
      env.scope,
      env.grantVersion,
    ]);
  }

  private groupReadsByAuth(
    reads: Request[],
    defaultVaultId: string,
  ): Map<string, { targetVaultId: string; reads: Request[] }> {
    const groups = new Map<
      string,
      { targetVaultId: string; reads: Request[] }
    >();
    for (const read of reads) {
      const targetVaultId = read.envelope?.vaultId ?? defaultVaultId;
      const key = this.readAuthKey(read, defaultVaultId);
      const group = groups.get(key);
      if (group) group.reads.push(read);
      else groups.set(key, { targetVaultId, reads: [read] });
    }
    return groups;
  }

  private async answerVaultReads(
    share: BackgroundShare,
    targetVaultId: string,
    reads: Request[],
  ): Promise<void> {
    const vault = await this.deps.openVault(share, reads[0]?.envelope);
    if (vault.aiDisabled || (await this.isDisabled())) return;
    const { byId, texts } = withChanges(vault);
    const source = storedVault(
      targetVaultId,
      [...byId.values()],
      texts,
      vault.isSecret,
      vault.aiDisabled,
    );
    await Promise.all(
      reads.map((read) => this.answer(share, source, vault.changes, read)),
    );
  }

  private async handleMultiVaultReads(
    share: BackgroundShare,
    reads: Request[],
  ): Promise<void> {
    const groups = this.groupReadsByAuth(reads, share.grant.vaultId);
    for (const { targetVaultId, reads: groupReads } of groups.values()) {
      if (await this.isDisabled()) return;
      await this.answerVaultReads(share, targetVaultId, groupReads);
    }
  }

  private async handle(
    share: BackgroundShare,
    { reads, writes, pictures = 0 }: Work,
  ) {
    if (await this.isDisabled()) return;
    if (pictures > 0) await this.deps.onWaitingPicture?.();
    if (writes > 0) await this.deps.onWaitingWrite();
    if (reads.length === 0) return;
    if (this.multiVaultEnabled) {
      await this.handleMultiVaultReads(share, reads);
      return;
    }
    await this.answerVaultReads(share, share.grant.vaultId, reads);
  }

  private effectiveGrantFor(
    share: BackgroundShare,
    envelope?: RequestEnvelope,
  ): ShareGrant {
    if (!this.multiVaultEnabled || !envelope) return share.grant;
    return {
      ...share.grant,
      vaultId: envelope.vaultId,
      expiresAt: envelope.expiresAt,
      grantId: envelope.grantId,
      connectionId: envelope.connectionId,
      clientId: envelope.clientId,
      scope: envelope.scope,
    };
  }

  private hasExpiredBeforeReply(
    latest: BackgroundShare,
    effectiveGrant: ShareGrant,
    envelope?: RequestEnvelope,
  ): boolean {
    const currentNow = this.now();
    return (
      currentNow >= latest.grant.expiresAt ||
      currentNow >= effectiveGrant.expiresAt ||
      Boolean(envelope && !isEnvelopeCurrent(envelope, currentNow, false))
    );
  }

  private async isBackgroundShareLive(
    share: BackgroundShare,
    effectiveGrant: ShareGrant,
    envelope?: RequestEnvelope,
  ): Promise<boolean> {
    if (await this.isDisabled()) return false;
    const latest = await this.deps.loadShare();
    if (!latest || latest.key !== share.key) return false;
    if (latest.grant.vaultId !== share.grant.vaultId) return false;
    if (
      share.grant.grantId !== undefined &&
      latest.grant.grantId !== share.grant.grantId
    ) {
      return false;
    }
    if (!this.multiVaultEnabled && latest.paused) return false;
    return !this.hasExpiredBeforeReply(latest, effectiveGrant, envelope);
  }

  private async answer(
    share: BackgroundShare,
    source: NoteSource,
    changes: StoredChange[],
    { id, ...command }: Request,
  ) {
    const envelope = command.envelope;
    const effectiveGrant = this.effectiveGrantFor(share, envelope);
    let text: string | null;
    let refusedBeforeRun = false;
    if (
      envelope &&
      (!isEnvelopeCurrent(envelope, this.now(), false) ||
        (!this.multiVaultEnabled && envelope.vaultId !== share.grant.vaultId))
    ) {
      text = null;
      refusedBeforeRun = true;
    } else if (command.name === "get_image_transfer_status") {
      text = this.answerTransferStatus(
        effectiveGrant,
        source,
        changes,
        command.value,
        envelope,
      );
    } else {
      const isLive = () =>
        this.isBackgroundShareLive(share, effectiveGrant, envelope);
      const diagnostics = makeClientDiagnostics(
        "background",
        this.deps.clientVersion,
      );
      text = await answerCommand(
        command,
        effectiveGrant,
        source,
        this.now,
        isLive,
        {
          includeRevision: true,
          structuredErrors: true,
          diagnostics,
        },
      ).catch(async (err) =>
        (await isLive()) ? buildHandlerErrorReply(err, diagnostics) : null,
      );
    }
    // The user can end the share or disable AI while the vault loads.
    if (await this.isDisabled()) return;
    const latest = await this.deps.loadShare();
    if (latest?.key !== share.key) return;
    if (
      !refusedBeforeRun &&
      this.hasExpiredBeforeReply(latest, effectiveGrant, envelope)
    ) {
      return;
    }
    if (!this.multiVaultEnabled && latest.paused)
      await this.replyPaused(share, id);
    else await this.reply(share, id, text);
  }

  private answerTransferStatus(
    grant: ShareGrant,
    source: NoteSource,
    changes: StoredChange[],
    rawValue: string,
    envelope?: RequestEnvelope,
  ): string | null {
    const now = this.now();
    if (!isGrantCurrent(grant, source, now, envelope)) return null;
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawValue);
    } catch {
      return null;
    }
    const query = parseImageTransferStatusQuery(parsedJson);
    if (!query) return null;
    const match = changes.find(
      (change): change is Extract<StoredChange, { kind: "image-transfer" }> =>
        change.kind === "image-transfer" &&
        change.transferId === query.transferId,
    );
    if (!match) return null;
    const isScoped = envelope?.contractVersion === 2;
    if (
      (match.vaultId !== undefined && match.vaultId !== grant.vaultId) ||
      (envelope?.grantId &&
        match.grantId !== undefined &&
        match.grantId !== envelope.grantId)
    ) {
      return isScoped
        ? JSON.stringify({
            status: "unavailable",
            errorCode: "scope_mismatch",
            vaultId: grant.vaultId,
            message:
              "This image transfer belongs to a different vault or grant.",
          })
        : null;
    }
    return attachVaultIdToReply(
      formatTransferStatusReply({
        transferId: match.transferId,
        state: now >= match.expiresAt ? "expired" : "awaiting_upload",
        entityId: match.command.entityId,
        intent: match.command.intent,
        expiresAt: match.expiresAt,
      }),
      isScoped ? grant.vaultId : undefined,
    );
  }

  private validateStoreEnvelope(
    envelope: Request["envelope"],
    vaultId: string,
  ): { ok: true } | { ok: false; text: string | null } {
    if (!envelope) return { ok: true };
    const now = this.now();
    if (
      isEnvelopeCurrent(envelope, now, true) &&
      (this.multiVaultEnabled || envelope.vaultId === vaultId)
    ) {
      return { ok: true };
    }
    const errorCode =
      now >= envelope.expiresAt
        ? "grant_expired"
        : envelope.vaultId !== vaultId
          ? "vault_mismatch"
          : "insufficient_scope";
    const text =
      envelope.contractVersion === 2
        ? JSON.stringify({
            status: errorCode === "vault_mismatch" ? "invalid" : "unavailable",
            errorCode,
            vaultId,
            message: "Nothing was changed. The request scope is not valid.",
          })
        : null;
    return { ok: false, text };
  }

  private async store(share: BackgroundShare, { id, ...command }: Request) {
    const { openVault, addChange, onStored, appOrigin } = this.deps;
    const envelope = command.envelope;
    const envelopeCheck = this.validateStoreEnvelope(
      envelope,
      share.grant.vaultId,
    );
    if (!envelopeCheck.ok) {
      await this.reply(share, id, envelopeCheck.text);
      return;
    }
    const effectiveGrant: ShareGrant =
      this.multiVaultEnabled && envelope
        ? {
            ...share.grant,
            vaultId: envelope.vaultId,
            expiresAt: envelope.expiresAt,
            grantId: envelope.grantId,
            connectionId: envelope.connectionId,
            clientId: envelope.clientId,
            scope: envelope.scope,
          }
        : share.grant;
    const targetVaultId =
      this.multiVaultEnabled && envelope?.vaultId
        ? envelope.vaultId
        : share.grant.vaultId;
    const runStore = () =>
      storeChange(
        command,
        {
          open: async () => {
            const vault = await openVault(share, envelope);
            if (vault.aiDisabled) throw new Error("AI disabled");
            if (!this.multiVaultEnabled && (await this.isPaused(share)))
              throw new Error("Paused");
            return vault;
          },
          add: (change, seen) => addChange(share, change, seen, envelope),
        },
        {
          now: this.now,
          appOrigin,
          grant: effectiveGrant,
          envelope,
          sessionKey: share.key,
        },
      );
    // An error means that it was not stored, which is what a refusal says.
    const answer = await (
      this.deps.withStoreLock
        ? this.deps.withStoreLock(targetVaultId, runStore)
        : runStore()
    ).catch(() => null);
    if (await this.isDisabled()) return;
    if (!answer && !this.multiVaultEnabled && (await this.isPaused(share)))
      return this.replyPaused(share, id);
    // One that was stored just before a pause still waits for its own vault.
    await this.reply(share, id, answer?.text ?? null);
    if (answer?.added)
      await onStored(answer.added.change, answer.added.waiting);
  }

  private reply(share: BackgroundShare, id: string, text: string | null) {
    const answer = text === null ? { refused: "true" } : { text };
    return this.post(share, "/answer", {
      id,
      ...answer,
      ...buildWorkerMetaFields(this.deps.clientVersion),
    });
  }

  /**
   * After a network change, the browser can keep using a connection that is
   * dead. It may take minutes to notice, and a plain retry goes to the same one.
   * Calls with and without credentials never share a connection, so switching
   * gets a fresh one (#6588). The relay ignores a repeated answer, so trying
   * again is safe.
   */
  private async post(
    share: BackgroundShare,
    path: string,
    fields = {},
    limits = QUICK_MS,
  ) {
    for (let tries = 0; ; tries++) {
      const { credentials } = this;
      try {
        return await this.send(share.relayUrl + path, {
          method: "POST",
          body: new URLSearchParams({ key: share.key, ...fields }),
          credentials,
          signal: this.timeLimit(limits[tries]),
        });
      } catch (error) {
        // Several answers can fail together, and only the first may switch.
        if (this.credentials === credentials)
          this.credentials = credentials === "omit" ? "include" : "omit";
        if (tries === limits.length - 1) throw error;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }
}

/** Answers what is waiting at the relay, then stays for follow-ups. */
export const answerInBackground = (deps: BackgroundDependencies) =>
  new BackgroundRun(deps).run();

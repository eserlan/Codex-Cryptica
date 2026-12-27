import { browser as defaultBrowser } from "$app/env";
import DOMPurify from "dompurify";
import { appEventBus as defaultAppEventBus } from "@codex/events";
import { ORACLE_EVENTS } from "@codex/oracle-engine";
import { clipboardService as defaultClipboardService } from "#lib/services/ClipboardService.js";
import { parserService as defaultParserService } from "#lib/services/parser.js";
import { revisionService as defaultRevisionService } from "#lib/services/RevisionService.svelte.js";
import { graph as defaultGraph } from "#lib/stores/graph.svelte.js";
import {
  oracle as defaultOracle,
  type ChatMessage,
} from "#lib/stores/oracle.svelte.js";
import { vault as defaultVault } from "#lib/stores/vault.svelte.js";
import { isVisibleDiscoveryProposal } from "./discovery-proposal-filter";
import {
  type DomPurifyLike,
  type HtmlParserLike,
  type ParsedChatMessage,
  renderMessageHtml,
} from "./chat-message.helpers";
import { ChatMessageActions } from "./chat-message.actions";

type OracleLike = typeof defaultOracle;
type VaultLike = typeof defaultVault;
type GraphLike = typeof defaultGraph;
type RevisionServiceLike = typeof defaultRevisionService;
type DiscoveryProposal = NonNullable<ChatMessage["proposals"]>[number];

interface ClipboardServiceLike {
  copyHtmlAndText(html: string, text: string): Promise<boolean>;
}

interface SavedStateCallbacks {
  setSaved(saved: boolean): void;
}

interface ChatMessageActionsLike {
  applySmart(
    params: {
      message: ChatMessage;
      parsed: ParsedChatMessage;
      activeEntityId: string | null;
    } & SavedStateCallbacks,
  ): Promise<void> | void;
  createAsNode(
    params: {
      message: ChatMessage;
      parsed: ParsedChatMessage;
    } & SavedStateCallbacks,
  ): Promise<void> | void;
  copyToChronicle(
    params: {
      message: ChatMessage;
      activeEntityId: string | null;
    } & SavedStateCallbacks,
  ): Promise<void> | void;
  copyToLore(
    params: {
      message: ChatMessage;
      activeEntityId: string | null;
    } & SavedStateCallbacks,
  ): Promise<void> | void;
  undo(): Promise<void> | void;
}

export interface ChatMessageControllerDeps {
  oracle?: OracleLike;
  vault?: VaultLike;
  graph?: GraphLike;
  parserService?: HtmlParserLike;
  clipboardService?: ClipboardServiceLike;
  domPurify?: DomPurifyLike;
  appEventBus?: typeof defaultAppEventBus;
  revisionService?: RevisionServiceLike;
  browser?: boolean;
  actions?: ChatMessageActionsLike;
  streamRenderIntervalMs?: number;
  now?: () => number;
}

export class ChatMessageController {
  isSaved = $state(false);
  activeAction = $state<"apply" | "create" | "chronicle" | "lore" | null>(null);
  isCopied = $state(false);
  showDiscoveryChips = $state(false);
  isSelectingEntity = $state(false);
  selectedEntityId = $state<string | null>(null);
  htmlCache = $state("");
  renderedContent = $state("");

  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingMessage: Pick<ChatMessage, "content"> | null = null;
  private lastRenderAt: number | null = null;
  private renderGeneration = 0;
  private isDestroyed = false;
  private undoUnsubscribe: (() => void) | null = null;
  private readonly oracle: OracleLike;
  private readonly vault: VaultLike;
  private readonly parserService: HtmlParserLike;
  private readonly clipboardService: ClipboardServiceLike;
  private readonly domPurify: DomPurifyLike;
  private readonly appEventBus: typeof defaultAppEventBus;
  private readonly revisionService: RevisionServiceLike;
  private readonly browser: boolean;
  private readonly actions: ChatMessageActionsLike;
  private readonly streamRenderIntervalMs: number;
  private readonly now: () => number;

  constructor(deps: ChatMessageControllerDeps = {}) {
    this.oracle = deps.oracle ?? defaultOracle;
    this.vault = deps.vault ?? defaultVault;
    const graph = deps.graph ?? defaultGraph;
    this.parserService = deps.parserService ?? defaultParserService;
    this.clipboardService = deps.clipboardService ?? defaultClipboardService;
    this.domPurify = deps.domPurify ?? DOMPurify;
    this.appEventBus = deps.appEventBus ?? defaultAppEventBus;
    this.revisionService = deps.revisionService ?? defaultRevisionService;
    this.browser = deps.browser ?? defaultBrowser;
    this.streamRenderIntervalMs = deps.streamRenderIntervalMs ?? 100;
    this.now = deps.now ?? Date.now;
    this.actions =
      deps.actions ??
      new ChatMessageActions({
        oracle: this.oracle,
        vault: this.vault,
        graph,
        revisionService: this.revisionService,
      });
  }

  private clearRenderTimer() {
    if (this.renderTimer) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }
    this.pendingMessage = null;
  }

  destroy() {
    this.isDestroyed = true;
    this.renderGeneration++;
    this.clearRenderTimer();
    if (this.copyResetTimer) {
      clearTimeout(this.copyResetTimer);
      this.copyResetTimer = null;
    }
    if (this.undoUnsubscribe) {
      this.undoUnsubscribe();
    }
  }

  subscribeToUndo(message: Pick<ChatMessage, "id">) {
    if (this.undoUnsubscribe) {
      this.undoUnsubscribe();
    }

    const unsubscribe = this.appEventBus.subscribe(
      ORACLE_EVENTS.UNDO_PERFORMED,
      (event) => {
        if (
          event.type === ORACLE_EVENTS.UNDO_PERFORMED &&
          event.payload.messageId === message.id
        ) {
          this.isSaved = false;
        }
      },
    );

    let isActive = true;
    const cleanup = () => {
      if (!isActive) return;
      isActive = false;
      unsubscribe();
      if (this.undoUnsubscribe === cleanup) {
        this.undoUnsubscribe = null;
      }
    };

    this.undoUnsubscribe = cleanup;
    return cleanup;
  }

  async consumeSelectedEntity(message: Pick<ChatMessage, "id">) {
    if (!this.selectedEntityId) return;

    const id = this.selectedEntityId;
    this.isSelectingEntity = false;
    this.selectedEntityId = null;

    try {
      await this.oracle.updateMessageEntity(message.id, id);
    } catch {
      // Link selection is non-critical; avoid a noisy toast from this UI path.
    }
  }

  resetSavedWhenDraftCleared(
    message: Pick<ChatMessage, "content">,
    isLastAction: boolean,
  ) {
    if (this.isSaved && !this.revisionService.pendingDraft && message.content) {
      if (!isLastAction) {
        this.isSaved = false;
      }
    }
  }

  getVisibleProposals(message: Pick<ChatMessage, "proposals">) {
    const raw = (message.proposals ?? []).filter(isVisibleDiscoveryProposal);
    const seen = new Set<string>();
    const deduped = raw.filter((proposal) => {
      const key = this.discoveryProposalKey(proposal);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (this.vault.isGuest) {
      return deduped.filter(
        (proposal) =>
          proposal.entityId && this.vault.entities[proposal.entityId],
      );
    }

    return deduped;
  }

  discoveryProposalKey(proposal: DiscoveryProposal) {
    return `${proposal.entityId ?? "new"}:${proposal.title}`;
  }

  private getCachedHtmlFor(message: Pick<ChatMessage, "content">) {
    return message.content === this.renderedContent ? this.htmlCache : "";
  }

  private isStaleRender(
    generation: number,
    message: Pick<ChatMessage, "content">,
    currentContent: string,
  ): boolean {
    return (
      this.isDestroyed ||
      generation !== this.renderGeneration ||
      currentContent !== message.content
    );
  }

  private scheduleTrailingRender(
    message: Pick<ChatMessage, "content">,
    remainingMs: number,
  ) {
    this.pendingMessage = message;
    if (this.renderTimer) return;
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      const target = this.pendingMessage;
      this.pendingMessage = null;
      if (this.isDestroyed || !target?.content) return;
      if (target.content === this.renderedContent) return;
      this.lastRenderAt = this.now();
      void this.executeRender(target);
    }, remainingMs);
  }

  private async executeRender(message: Pick<ChatMessage, "content">) {
    if (this.isDestroyed || !message.content) return;
    const currentContent = message.content;
    if (currentContent === this.renderedContent) return;

    const generation = ++this.renderGeneration;
    try {
      const html = await renderMessageHtml(
        currentContent,
        this.parserService,
        this.browser,
        this.domPurify,
      );
      if (this.isStaleRender(generation, message, currentContent)) return;
      this.htmlCache = html;
      this.renderedContent = currentContent;
    } catch (err) {
      if (this.isStaleRender(generation, message, currentContent)) return;
      console.error("[ChatMessage] Parsing failed:", err);
      this.htmlCache = `<p class="text-red-400">Failed to render chronicle.</p>`;
    }
  }

  async renderContent(
    message: Pick<ChatMessage, "content">,
    options: { isStreaming?: boolean } = {},
  ) {
    if (this.isDestroyed) return;
    const isStreaming = options.isStreaming ?? false;

    if (!isStreaming) {
      this.clearRenderTimer();
      this.lastRenderAt = null;
    }
    if (!message.content) {
      this.clearRenderTimer();
      return;
    }
    if (message.content === this.renderedContent) return;

    if (isStreaming && this.streamRenderIntervalMs > 0) {
      const currentTime = this.now();
      const elapsed =
        this.lastRenderAt === null ? Infinity : currentTime - this.lastRenderAt;
      if (elapsed < this.streamRenderIntervalMs) {
        const remaining = Math.max(0, this.streamRenderIntervalMs - elapsed);
        this.scheduleTrailingRender(message, remaining);
        return;
      }
      this.clearRenderTimer();
      this.lastRenderAt = currentTime;
    }

    await this.executeRender(message);
  }

  async copyToClipboard(message: Pick<ChatMessage, "content">) {
    if (this.isDestroyed || !message.content) return;

    try {
      let contentToCopy = this.getCachedHtmlFor(message);
      if (!contentToCopy) {
        this.clearRenderTimer();
        const currentContent = message.content;
        const generation = ++this.renderGeneration;
        contentToCopy = await renderMessageHtml(
          currentContent,
          this.parserService,
          this.browser,
          this.domPurify,
        );
        if (
          !this.isDestroyed &&
          generation === this.renderGeneration &&
          currentContent === message.content
        ) {
          this.htmlCache = contentToCopy;
          this.renderedContent = currentContent;
        }
      }

      if (this.isDestroyed) return;

      const success = await this.clipboardService.copyHtmlAndText(
        contentToCopy,
        message.content,
      );

      if (success && !this.isDestroyed) {
        this.isCopied = true;
        if (this.copyResetTimer) clearTimeout(this.copyResetTimer);
        this.copyResetTimer = setTimeout(() => {
          this.isCopied = false;
          this.copyResetTimer = null;
        }, 2000);
      }
    } catch (err) {
      console.error("[ChatMessage] Clipboard copy failed:", err);
    }
  }

  async applySmart(params: {
    message: ChatMessage;
    parsed: ParsedChatMessage;
    activeEntityId: string | null;
  }) {
    this.activeAction = "apply";
    try {
      await this.actions.applySmart({
        ...params,
        setSaved: (saved) => {
          this.isSaved = saved;
        },
      });
    } finally {
      this.activeAction = null;
    }
  }

  async createAsNode(params: {
    message: ChatMessage;
    parsed: ParsedChatMessage;
  }) {
    this.activeAction = "create";
    try {
      await this.actions.createAsNode({
        ...params,
        setSaved: (saved) => {
          this.isSaved = saved;
        },
      });
    } finally {
      this.activeAction = null;
    }
  }

  async copyToChronicle(params: {
    message: ChatMessage;
    activeEntityId: string | null;
  }) {
    this.activeAction = "chronicle";
    try {
      await this.actions.copyToChronicle({
        ...params,
        setSaved: (saved) => {
          this.isSaved = saved;
        },
      });
    } finally {
      this.activeAction = null;
    }
  }

  async copyToLore(params: {
    message: ChatMessage;
    activeEntityId: string | null;
  }) {
    this.activeAction = "lore";
    try {
      await this.actions.copyToLore({
        ...params,
        setSaved: (saved) => {
          this.isSaved = saved;
        },
      });
    } finally {
      this.activeAction = null;
    }
  }

  async undo() {
    await this.actions.undo();
  }
}

import type { ChatMessage } from "./types";
import {
  systemClock,
  systemIdGenerator,
  type Clock,
  type IdGenerator,
} from "./runtime";
import {
  StreamUpdateCoalescer,
  systemFrameScheduler,
  type FrameScheduler,
} from "./stream-coalescer";

interface AppSettingsStore {
  appSettings: {
    get(key: string): Promise<{ value: any } | undefined>;
    put(record: { key: string; value: any; updatedAt: number }): Promise<void>;
  };
}

interface ChatHistoryRecord extends Omit<ChatMessage, "imageBlob"> {
  imageBlob?: Blob;
  [key: string]: any;
}

export class ChatHistoryService {
  messages = $state<ChatMessage[]>([]);
  lastUpdated = $state<number>(0);
  streamingMessageId = $state<string | null>(null);
  private db: AppSettingsStore | null = null;
  private debounceTimeout: ReturnType<typeof setTimeout> | null = null;
  private vaultId: string | null = null;
  private switchSequence = 0;
  private streamCoalescer: StreamUpdateCoalescer<ChatMessage>;

  constructor(
    private clock: Clock = systemClock,
    private idGenerator: IdGenerator = systemIdGenerator,
    private frameScheduler: FrameScheduler = systemFrameScheduler,
  ) {
    this.streamCoalescer = new StreamUpdateCoalescer<ChatMessage>(
      (id, updates) => {
        this.applyMessageUpdateInPlace(id, updates);
      },
      this.frameScheduler,
    );
  }

  private get key() {
    return `chat_history_${this.vaultId ?? "default"}`;
  }

  private clearPendingSave(): void {
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
      this.debounceTimeout = null;
    }
  }

  private scheduleSave(delayMs = 500): void {
    this.clearPendingSave();
    this.debounceTimeout = setTimeout(() => {
      this.debounceTimeout = null;
      void this.saveToDB();
    }, delayMs);
  }

  private applyMessageUpdateInPlace(
    id: string,
    updates: Partial<ChatMessage>,
  ): boolean {
    const msgIndex = this.messages.findIndex((m) => m.id === id);
    if (msgIndex === -1) return false;
    Object.assign(this.messages[msgIndex], updates);
    this.lastUpdated = this.clock.now();
    return true;
  }

  setStreamingMessageId(id: string | null): void {
    this.streamingMessageId = id;
  }

  flushStreamUpdates(id?: string): void {
    this.streamCoalescer.flush(id);
  }

  cancelStreamUpdates(id?: string): void {
    this.streamCoalescer.cancel(id);
  }

  async init(db: AppSettingsStore, vaultId: string) {
    this.streamCoalescer.cancel();
    this.streamingMessageId = null;
    this.clearPendingSave();
    this.db = db;
    this.vaultId = vaultId;

    let saved = await db.appSettings.get(this.key);

    if (!saved?.value) {
      const legacyScoped = await db.appSettings.get(`chat_history:${vaultId}`);
      if (legacyScoped?.value && Array.isArray(legacyScoped.value)) {
        saved = legacyScoped;
      }
    }

    if (!saved?.value) {
      const legacyFlat = await db.appSettings.get("chat_history");
      if (legacyFlat?.value && Array.isArray(legacyFlat.value)) {
        saved = legacyFlat;
      }
    }

    if (saved?.value && Array.isArray(saved.value)) {
      this.messages = saved.value.map((msg: ChatHistoryRecord) => {
        if (msg.imageBlob && !msg.imageUrl) {
          msg.imageUrl = URL.createObjectURL(msg.imageBlob);
        }
        return msg;
      });

      await db.appSettings.put({
        key: this.key,
        value: saved.value,
        updatedAt: this.clock.now(),
      });
    } else {
      this.messages = [];
    }

    this.lastUpdated = this.clock.now();
  }

  async switchVault(newVaultId: string) {
    const seq = ++this.switchSequence;

    const wasStreaming = this.streamingMessageId !== null;
    const hadPendingStream = this.streamCoalescer.hasPending();
    this.flushStreamUpdates();
    this.streamingMessageId = null;

    const hadPendingDebounce = this.debounceTimeout !== null;
    this.clearPendingSave();

    if (wasStreaming || hadPendingStream || hadPendingDebounce) {
      await this.saveToDB();
    }

    if (seq !== this.switchSequence) return;

    this.messages.forEach((m) => {
      if (m.imageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(m.imageUrl);
      }
    });

    this.messages = [];
    this.vaultId = newVaultId;
    if (!this.db) return;

    const saved = await this.db.appSettings.get(this.key);
    if (seq !== this.switchSequence) return;

    if (saved?.value && Array.isArray(saved.value)) {
      this.messages = saved.value.map((msg: ChatHistoryRecord) => {
        if (msg.imageBlob && !msg.imageUrl) {
          msg.imageUrl = URL.createObjectURL(msg.imageBlob);
        }
        return msg;
      });
    }

    this.lastUpdated = this.clock.now();
  }

  destroy() {
    this.cancelStreamUpdates();
    this.streamingMessageId = null;
    this.clearPendingSave();
    this.messages.forEach((m) => {
      if (m.imageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(m.imageUrl);
      }
    });
  }

  async addMessage(msg: ChatMessage) {
    this.messages = [...this.messages, { ...msg }];
    this.lastUpdated = this.clock.now();
    this.clearPendingSave();
    await this.saveToDB();
  }

  async removeMessage(id: string) {
    this.cancelStreamUpdates(id);
    if (this.streamingMessageId === id) {
      this.streamingMessageId = null;
    }
    const msg = this.messages.find((m) => m.id === id);
    if (msg?.imageUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(msg.imageUrl);
    }
    this.messages = this.messages.filter((m) => m.id !== id);
    this.lastUpdated = this.clock.now();
    this.clearPendingSave();
    await this.saveToDB();
  }

  async clearMessages() {
    this.cancelStreamUpdates();
    this.streamingMessageId = null;
    this.messages.forEach((m) => {
      if (m.imageUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(m.imageUrl);
      }
    });
    this.messages = [];
    this.lastUpdated = this.clock.now();
    this.clearPendingSave();
    await this.saveToDB();
  }

  async clear() {
    return this.clearMessages();
  }

  async updateMessage(
    id: string,
    updates: Partial<ChatMessage>,
    persist = true,
  ) {
    if (!persist) {
      // A message accepted as the active stream remains in the history until
      // the stream is cancelled or the history is replaced. Avoid rescanning
      // the full history for every chunk in that stream.
      if (
        this.streamingMessageId !== id &&
        !this.messages.some((m) => m.id === id)
      ) {
        return;
      }
      this.streamingMessageId = id;
      this.streamCoalescer.enqueue(id, updates);
      return;
    }

    this.flushStreamUpdates(id);
    if (this.applyMessageUpdateInPlace(id, updates)) {
      this.clearPendingSave();
      await this.saveToDB();
    }
  }

  async addProposal(messageId: string, proposal: any) {
    const msgIndex = this.messages.findIndex((m) => m.id === messageId);
    if (msgIndex !== -1) {
      const msg = this.messages[msgIndex];
      const existing = msg.proposals || [];
      if (existing.some((p: any) => p.title === proposal.title)) return;

      const proposals = [...existing, proposal];
      this.messages[msgIndex].proposals = proposals;
      this.lastUpdated = this.clock.now();

      this.scheduleSave(500);
    }
  }

  async saveToDB() {
    if (!this.db || !this.vaultId) return;
    try {
      const messagesToPersist = $state.snapshot(this.messages).map((msg) => {
        const toPersist = { ...msg };
        if (toPersist.imageUrl?.startsWith("blob:")) {
          delete toPersist.imageUrl;
        }
        return toPersist;
      });

      await this.db.appSettings.put({
        key: this.key,
        value: messagesToPersist,
        updatedAt: this.clock.now(),
      });
    } catch {
      // non-critical persistence failure
    }
  }

  async setMessages(messages: ChatMessage[]) {
    this.cancelStreamUpdates();
    this.streamingMessageId = null;
    this.messages = messages;
    this.lastUpdated = this.clock.now();
    this.clearPendingSave();
    await this.saveToDB();
  }

  async startWizard(type: "connection" | "merge") {
    await this.addMessage({
      id: this.idGenerator.uuid(),
      role: "assistant",
      content: `Starting ${type} wizard...`,
      type: "wizard",
      wizardType: type,
    });
  }

  updateMessageEntity(messageId: string, entityId: string | null) {
    const target = this.messages.find((m) => m.id === messageId);
    if (target) {
      this.flushStreamUpdates(messageId);
      target.archiveTargetId = entityId || undefined;
      void this.setMessages([...this.messages]);
    }
  }

  async addTestImageMessage(
    content: string,
    imageUrl: string,
    imageBlob: Blob,
    entityId?: string,
  ) {
    await this.addMessage({
      id: this.idGenerator.uuid(),
      role: "assistant",
      content,
      type: "image",
      imageUrl,
      imageBlob,
      entityId,
    });
  }
}

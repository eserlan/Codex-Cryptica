import { getVaultDir } from "../utils/opfs";
import { vaultRegistry } from "./vault-registry.svelte";
import {
  saveCanvasToDisk,
  loadCanvasesFromDisk,
  deleteCanvasFromDisk,
} from "./vault/io";
import type { KeyedTaskQueue } from "@codex/vault-engine";
import {
  CanvasSchema,
  type Canvas,
  type CanvasNode,
} from "@codex/canvas-engine";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "./guest-vault.svelte";
import { updateLastInternalChange } from "./vault/registry";
import {
  type Clock,
  systemClock,
  type IdGenerator,
  systemIdGenerator,
} from "#lib/utils/runtime-deps.js";
import { toRouteSlug } from "#lib/utils/slug.js";

export interface CanvasAddResult {
  canvasId: string;
  added: string[];
  skipped: string[];
  errors: Array<{ entityId: string; error: string }>;
}

interface CanvasLoadRequest {
  vaultId: string;
  generation: number;
  promise: Promise<void>;
}

interface PendingCanvasSave {
  canvasId: string;
  vaultId: string;
  generation: number;
  promise: Promise<boolean>;
}

export class CanvasImportInterruptedError extends Error {
  constructor() {
    super("Canvas import was interrupted by a vault switch");
    this.name = "CanvasImportInterruptedError";
  }
}

export class CanvasRegistryStore {
  _canvases = $state<Record<string, Canvas>>({});
  get canvases() {
    if (sessionModeStore.isGuestMode) {
      const record: Record<string, Canvas> = {};
      for (const c of guestVault.canvases) {
        record[c.id] = c;
      }
      return record;
    }
    return this._canvases;
  }
  set canvases(val: Record<string, Canvas>) {
    this._canvases = val;
  }
  status = $state<"idle" | "loading" | "saving" | "error">("idle");
  isLoaded = $state(false);
  pendingEntities = $state<
    { id: string; position?: { x: number; y: number } }[]
  >([]);
  private saveQueue: KeyedTaskQueue | null = null;
  private loadRequest: CanvasLoadRequest | undefined;
  private pendingSaves = new Map<string, PendingCanvasSave>();
  private registryGeneration = 0;
  private readonly clock: Clock;
  private idGenerator: IdGenerator;

  constructor(deps: { clock?: Clock; idGenerator?: IdGenerator } = {}) {
    this.clock = deps.clock ?? systemClock;
    this.idGenerator = deps.idGenerator ?? systemIdGenerator;
  }

  allCanvases = $derived.by(() => {
    if (sessionModeStore.isGuestMode) {
      return [...guestVault.canvases].sort(
        (a, b) => (b.lastModified || 0) - (a.lastModified || 0),
      );
    }
    return Object.values(this.canvases).sort(
      (a, b) => (b.lastModified || 0) - (a.lastModified || 0),
    );
  });

  init(saveQueue: KeyedTaskQueue) {
    this.saveQueue = saveQueue;
  }

  clear() {
    this.registryGeneration += 1;
    this.loadRequest = undefined;
    this.canvases = {};
    this.isLoaded = false;
  }

  queueEntities(
    entities: { id: string; position?: { x: number; y: number } }[],
  ) {
    this.pendingEntities = [...this.pendingEntities, ...entities];
  }

  consumePending(): { id: string; position?: { x: number; y: number } }[] {
    const pending = this.pendingEntities;
    this.pendingEntities = [];
    return pending;
  }

  loadFromVault(vaultId: string): Promise<void> {
    if (!vaultRegistry.rootHandle) return Promise.resolve();
    // First-run Canvas routing and deferred vault initialization can request
    // the same registry concurrently. A second stale disk read must not
    // replace the imported canvas after the first reader marks it loaded.
    if (this.loadRequest?.vaultId === vaultId) return this.loadRequest.promise;
    const request: CanvasLoadRequest = {
      vaultId,
      generation: this.registryGeneration,
      promise: Promise.resolve(),
    };
    this.loadRequest = request;
    request.promise = this.readVaultCanvases(request);
    return request.promise;
  }

  private async waitForPendingSaves(request: CanvasLoadRequest) {
    while (this.loadRequest === request) {
      const inFlight = Array.from(this.pendingSaves.values())
        .filter((pending) => pending.vaultId === request.vaultId)
        .map((pending) => pending.promise);
      if (inFlight.length === 0) return;
      await Promise.allSettled(inFlight);
    }
  }

  private async readVaultCanvases(request: CanvasLoadRequest) {
    this.status = "loading";
    try {
      await this.waitForPendingSaves(request);
      if (this.loadRequest !== request) return;
      const vaultDir = await getVaultDir(
        vaultRegistry.rootHandle!,
        request.vaultId,
      );
      const canvases = await loadCanvasesFromDisk(vaultDir);
      if (this.loadRequest !== request) return;
      const merged: Record<string, Canvas> = { ...canvases };
      for (const [canvasId, pending] of this.pendingSaves) {
        if (
          pending.vaultId === request.vaultId &&
          pending.generation === request.generation &&
          this.canvases[canvasId]
        ) {
          merged[canvasId] = this.canvases[canvasId];
        }
      }
      this.canvases = merged;
      this.status = "idle";
      this.isLoaded = true;
    } catch (e) {
      if (this.loadRequest !== request) return;
      console.error("[CanvasRegistryStore] Failed to load canvases", e);
      this.status = "error";
    } finally {
      if (this.loadRequest === request) this.loadRequest = undefined;
    }
  }

  private generateSlug(name: string, id: string): string {
    const base = toRouteSlug(name);

    // If base is empty (e.g. name only had symbols), fallback to ID
    if (!base) return id.slice(0, 8);

    // Check for collisions with other canvases (excluding current ID)
    // ⚡ Bolt Optimization: Loop over keys instead of Object.values() to avoid array allocation
    let exists = false;
    for (const key in this.canvases) {
      if (Object.prototype.hasOwnProperty.call(this.canvases, key)) {
        const c = this.canvases[key];
        if (c.slug === base && c.id !== id) {
          exists = true;
          break;
        }
      }
    }

    if (exists) {
      // Append short ID to ensure uniqueness
      return `${base}-${id.slice(0, 4)}`;
    }

    return base;
  }

  async create(name: string): Promise<string | null> {
    const id = this.idGenerator.uuid();
    const slug = this.generateSlug(name, id);

    this.canvases[id] = {
      id,
      name,
      slug,
      nodes: [],
      edges: [],
      lastModified: this.clock.now(),
    };

    await this.saveCanvas(id);
    return slug;
  }

  async delete(id: string) {
    if (!vaultRegistry.rootHandle || !vaultRegistry.activeVaultId) {
      console.warn(
        "[CanvasRegistryStore] Cannot delete: rootHandle or activeVaultId missing",
      );
      return;
    }

    const data = this.canvases[id];
    if (!data) {
      console.warn(
        `[CanvasRegistryStore] Cannot delete: canvas with id ${id} not found`,
      );
      return;
    }

    if (
      !(await notificationStore.confirm({
        title: "Delete Canvas",
        message: `Are you sure you want to delete canvas "${data.name}"?`,
        confirmLabel: "Delete",
        isDangerous: true,
      }))
    ) {
      return;
    }

    try {
      const vaultDir = await getVaultDir(
        vaultRegistry.rootHandle,
        vaultRegistry.activeVaultId,
      );
      await deleteCanvasFromDisk(vaultDir, id);

      await updateLastInternalChange(vaultRegistry.activeVaultId!, {
        kind: "canvas",
        ids: [id],
        deleted: true,
      });

      const nextCanvases = { ...this.canvases };
      delete nextCanvases[id];
      this.canvases = nextCanvases;

      notificationStore.notify(`Deleted workspace "${data.name}"`, "success");
    } catch (e: any) {
      console.error("[CanvasRegistryStore] Failed to delete canvas file", e);
      notificationStore.notify(
        `Failed to delete canvas: ${e.message}`,
        "error",
      );
    }
  }

  async rename(id: string, newName: string): Promise<string | null> {
    const canvas = this.canvases[id];
    if (!canvas) return null;

    canvas.name = newName;
    canvas.slug = this.generateSlug(newName, id);
    canvas.lastModified = this.clock.now();

    await this.saveCanvas(id);
    return canvas.slug;
  }

  async touch(id: string) {
    const canvas = this.canvases[id];
    if (canvas) {
      canvas.lastModified = this.clock.now();
    }
  }

  async saveCanvas(
    id: string,
    options?: { explicitVaultId?: string },
  ): Promise<boolean> {
    if (!vaultRegistry.rootHandle || !this.saveQueue) return false;

    const vaultId = options?.explicitVaultId || vaultRegistry.activeVaultId;
    if (!vaultId) return false;

    const data = this.canvases[id];
    if (!data) return false;

    const generation = this.registryGeneration;
    this.status = "saving";
    const promise = this.saveQueue.enqueue(`canvas-${id}`, async () => {
      try {
        const vaultDir = await getVaultDir(vaultRegistry.rootHandle!, vaultId);
        await saveCanvasToDisk(vaultDir, id, data);
      } catch (err) {
        console.error("[CanvasRegistryStore] Failed to save canvas", id, err);
        this.status = "error";
        notificationStore.notify(
          "Failed to save canvas data. Please check your storage quota.",
          "error",
        );
        return false;
      }
      // The file is written, so the save succeeded: callers that roll back on
      // false must not drop state that is already on disk (#6061).
      try {
        await updateLastInternalChange(vaultId, {
          kind: "canvas",
          ids: [id],
        });
      } catch (err) {
        console.warn(
          "[CanvasRegistryStore] Canvas saved but change record failed",
          id,
          err,
        );
      }
      this.status = "idle";
      return true;
    });

    const pending: PendingCanvasSave = {
      canvasId: id,
      vaultId,
      generation,
      promise,
    };
    this.pendingSaves.set(id, pending);
    try {
      return await promise;
    } finally {
      if (this.pendingSaves.get(id) === pending) {
        this.pendingSaves.delete(id);
      }
    }
  }

  async addEntities(
    canvasId: string,
    entityIds: string[],
  ): Promise<CanvasAddResult> {
    const canvas = this.canvases[canvasId];
    if (!canvas) {
      return {
        canvasId,
        added: [],
        skipped: [],
        errors: [{ entityId: "", error: "Canvas not found" }],
      };
    }

    if (!entityIds || entityIds.length === 0) {
      return { canvasId, added: [], skipped: [], errors: [] };
    }

    const existingEntityIds = new Set(
      canvas.nodes
        .filter((node) => node.type === "entity")
        .map((node) => node.entityId),
    );
    const added: string[] = [];
    const skipped: string[] = [];
    const errors: Array<{ entityId: string; error: string }> = [];

    // Batch updates to avoid triggering reactivity on every iteration
    const newNodes = [...(canvas.nodes || [])];
    const spacing = 250;
    const itemsPerRow = 3;

    for (const entityId of entityIds) {
      if (!entityId || !entityId.trim()) {
        errors.push({ entityId, error: "Invalid entity ID" });
        continue;
      }
      if (existingEntityIds.has(entityId)) {
        skipped.push(entityId);
      } else {
        const index = newNodes.length;
        const row = Math.floor(index / itemsPerRow);
        const col = index % itemsPerRow;

        const newNode: CanvasNode = {
          id: `node-${this.idGenerator.uuid()}`,
          type: "entity",
          entityId,
          position: {
            x: 400 + col * spacing,
            y: 300 + row * spacing,
          },
        };
        newNodes.push(newNode);
        existingEntityIds.add(entityId);
        added.push(entityId);
      }
    }
    canvas.nodes = newNodes;

    canvas.lastModified = this.clock.now();
    await this.saveCanvas(canvasId);

    return { canvasId, added, skipped, errors };
  }

  async createCanvas(
    entityIds: string[],
    title?: string,
  ): Promise<{ id: string; slug: string; name: string } | null> {
    // Normalize entity IDs: trim, filter invalid/empty, and deduplicate
    const normalizedEntityIds = Array.from(
      new Set(
        entityIds
          .map((id) => (id ? id.trim() : ""))
          .filter((id): id is string => !!id),
      ),
    );

    if (normalizedEntityIds.length === 0) {
      return null;
    }

    const name =
      title ||
      `${normalizedEntityIds.length} ${
        normalizedEntityIds.length === 1 ? "entity" : "entities"
      }`;
    const id = this.idGenerator.uuid();
    const slug = this.generateSlug(name, id);

    const spacing = 250;
    const itemsPerRow = 3;
    const nodes: CanvasNode[] = normalizedEntityIds.map((entityId, index) => {
      const row = Math.floor(index / itemsPerRow);
      const col = index % itemsPerRow;
      return {
        id: `node-${this.idGenerator.uuid()}`,
        type: "entity",
        entityId,
        position: {
          x: 400 + col * spacing,
          y: 300 + row * spacing,
        },
      };
    });

    this.canvases[id] = {
      id,
      name,
      slug,
      nodes,
      edges: [],
      lastModified: this.clock.now(),
    };

    await this.saveCanvas(id);
    return { id, slug, name };
  }

  findCanvasForEntity(entityId: string, title?: string): Canvas | undefined {
    const list = this.allCanvases;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if ((c as any).metadata?.sourceEntityId === entityId) return c;
      if (c.id === entityId || c.slug === entityId) return c;
      if (title && c.name?.toLowerCase() === title.toLowerCase()) return c;
    }
    return undefined;
  }

  private pendingRegistryRead() {
    return this.loadRequest?.promise;
  }

  async importCanvas(doc: any): Promise<string> {
    const registryGeneration = this.registryGeneration;
    const vaultId = vaultRegistry.activeVaultId;
    await this.pendingRegistryRead();
    if (
      this.registryGeneration !== registryGeneration ||
      vaultRegistry.activeVaultId !== vaultId
    ) {
      throw new CanvasImportInterruptedError();
    }
    const id = doc.id || this.idGenerator.uuid();
    const name = doc.name || doc.title || "Delve Canvas Map";
    const slug = doc.slug || this.generateSlug(name, id);

    const canvasData = CanvasSchema.parse({
      id,
      name,
      slug,
      nodes: doc.nodes || [],
      edges: doc.edges || [],
      metadata: doc.metadata || {},
      lastModified: doc.lastModified || this.clock.now(),
    });

    this.canvases[id] = canvasData;

    await this.saveCanvas(id);
    return slug;
  }
}

export const canvasRegistry = new CanvasRegistryStore();

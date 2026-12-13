import type {
  SharedTokenImageState,
  VTTMessage,
  Token,
} from "../../../types/vtt";
import { revealEntityPatch } from "schema";
import type { VaultStore } from "../vault.svelte";
import { debugStore } from "../debug.svelte";

export interface VTTMediaDependencies {
  emit: (message: VTTMessage) => void;
  getTokens: () => Record<string, Token>;
  getVault: () => VaultStore;
  /**
   * Told whether sharing an entity's image managed to reveal that entity to
   * guests (`revealed`), or tried and failed to save the change.
   */
  onReveal?: (title: string, revealed: boolean) => void;
}

export class VTTMediaManager {
  sharedTokenImage = $state<SharedTokenImageState | null>(null);
  /** Most recent image path shared by the host via `SHOW_TOKEN_IMAGE`. */
  activeSharedImagePath = $state<string | null>(null);

  constructor(private deps: VTTMediaDependencies) {}

  reset() {
    this.sharedTokenImage = null;
    this.activeSharedImagePath = null;
  }

  handleRemoteShowTokenImage(title: string, imagePath: string) {
    this.sharedTokenImage = {
      title,
      imagePath,
    };
  }

  clearSharedTokenImage() {
    this.sharedTokenImage = null;
    this.activeSharedImagePath = null;
  }

  showTokenImageToPlayers(tokenId: string) {
    const tokens = this.deps.getTokens();
    const token = tokens[tokenId];
    if (!token) {
      console.warn("[MapSession] showTokenImageToPlayers missing token", {
        tokenId,
      });
      return false;
    }

    const vault = this.deps.getVault();
    const entityImage = token.entityId
      ? (vault.entities[token.entityId]?.image ?? null)
      : null;
    const imagePath = entityImage ?? token.imageUrl;
    if (!imagePath) {
      console.warn("[MapSession] showTokenImageToPlayers missing image", {
        tokenId,
        tokenImageUrl: token.imageUrl,
        entityId: token.entityId,
        entityImage,
      });
      return false;
    }

    debugStore.log("[MapSession] showTokenImageToPlayers", {
      tokenId,
      title: token.name,
      imagePath,
      tokenImageUrl: token.imageUrl,
      entityImage,
    });

    this.activeSharedImagePath = imagePath;
    this.deps.emit({
      type: "SHOW_TOKEN_IMAGE",
      title: token.name,
      imagePath,
    });
    if (token.entityId) this.revealForGuests(token.entityId);

    return true;
  }

  /**
   * Shows an image to every guest. Sharing an entity's image also reveals
   * that entity to guests, so they can open what they were just shown.
   */
  showImageToPlayers(title: string, imagePath: string, entityId?: string) {
    if (!imagePath) {
      console.warn("[MapSession] showImageToPlayers missing imagePath");
      return false;
    }

    debugStore.log("[MapSession] showImageToPlayers", {
      title,
      imagePath,
    });

    this.activeSharedImagePath = imagePath;
    this.deps.emit({
      type: "SHOW_TOKEN_IMAGE",
      title,
      imagePath,
    });
    const owner = entityId ?? this.entityWithImage(imagePath);
    if (owner) this.revealForGuests(owner);

    return true;
  }

  private entityWithImage(imagePath: string): string | undefined {
    const entities = this.deps.getVault().entities ?? {};
    for (const id in entities) {
      const e = entities[id];
      if (e?.image === imagePath || e?.thumbnail === imagePath) return id;
    }
    return undefined;
  }

  private revealForGuests(entityId: string) {
    const vault = this.deps.getVault();
    const entity = vault.entities?.[entityId];
    if (!entity) return;
    const patch = revealEntityPatch(entity, vault.defaultVisibility);
    if (!patch) return;
    void vault.updateEntity(entityId, patch).then(
      (saved) => this.deps.onReveal?.(entity.title, saved !== false),
      () => this.deps.onReveal?.(entity.title, false),
    );
  }
}

import { asset } from "$app/paths";
import type { LocalEntity } from "#lib/stores/vault/types.js";
import { themeStore } from "#lib/stores/theme.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";

export const SAMPLE_VAULT_NAME = "Sample World";

/** How an entry looks in `static/vault-samples`. */
interface SampleEntry {
  id: string;
  title: string;
  type: string;
  tags?: string[];
  connections?: LocalEntity["connections"];
  content?: string;
  lore?: string;
  image?: string;
}

export interface SampleVaultDependencies {
  fetch: (url: string) => Promise<Response>;
  vault: Pick<
    typeof vault,
    | "activeVaultId"
    | "status"
    | "createVault"
    | "switchVault"
    | "deleteVault"
    | "batchCreateEntities"
    | "saveImageToVault"
    | "updateEntity"
  >;
  setTheme: (theme: "fantasy") => Promise<unknown>;
}

const defaults = (): SampleVaultDependencies => ({
  fetch: (url) => fetch(url),
  vault,
  setTheme: (theme) => themeStore.setTheme(theme),
});

/** A new, ordinary vault with a few sample entries. Other vaults stay as they are. */
export class SampleVault {
  private readonly deps: SampleVaultDependencies;

  constructor(deps: Partial<SampleVaultDependencies> = {}) {
    this.deps = { ...defaults(), ...deps };
  }

  /** Creates and opens it. If that fails, the vault from before is open again. */
  async create(): Promise<void> {
    const { vault } = this.deps;
    // Loaded first, so that being offline leaves nothing behind.
    const samples = await this.load();
    const images = await Promise.all(samples.map((s) => this.image(s)));
    const before = vault.activeVaultId;
    let created: string | null = null;
    try {
      created = await vault.createVault(SAMPLE_VAULT_NAME);
      await this.deps.setTheme("fantasy");
      await vault.batchCreateEntities(samples.map(toEntity));
      // Saving does not report a failure in any other way.
      if (vault.status === "error") throw new Error("Could not save entries.");
      await Promise.all(
        images.map((blob, i) => blob && this.keepImage(samples[i].id, blob)),
      );
    } catch (error) {
      await this.undo(created, before);
      throw error;
    }
  }

  private async load(): Promise<SampleEntry[]> {
    const response = await this.deps.fetch(asset("vault-samples/fantasy.json"));
    if (!response.ok) throw new Error("Could not load the sample.");
    const { entities } = (await response.json()) as {
      entities: Record<string, SampleEntry>;
    };
    return Object.values(entities);
  }

  private async image({ image }: SampleEntry): Promise<Blob | null> {
    if (!image) return null;
    try {
      const response = await this.deps.fetch(image);
      const blob = response.ok ? await response.blob() : null;
      return blob?.type.startsWith("image/") ? blob : null;
    } catch {
      return null;
    }
  }

  /** ChatGPT can only see images that are in the vault itself. */
  private async keepImage(id: string, blob: Blob): Promise<void> {
    const { vault } = this.deps;
    try {
      await vault.updateEntity(id, await vault.saveImageToVault(blob, id));
    } catch (error) {
      // The entry still shows the image from the web.
      console.warn("[SampleVault] Could not save an image", error);
    }
  }

  private async undo(created: string | null, before: string | null) {
    const { vault } = this.deps;
    try {
      if (before && vault.activeVaultId !== before)
        await vault.switchVault(before);
      if (created) await vault.deleteVault(created);
    } catch (error) {
      console.error("[SampleVault] Could not clean up", error);
    }
  }
}

const toEntity = (sample: SampleEntry) =>
  ({
    id: sample.id,
    title: sample.title,
    type: sample.type,
    status: "active",
    labels: sample.tags ?? [],
    aliases: [],
    connections: sample.connections ?? [],
    content: sample.content ?? "",
    lore: sample.lore ?? "",
    image: sample.image,
  }) as LocalEntity;

export const sampleVault = new SampleVault();

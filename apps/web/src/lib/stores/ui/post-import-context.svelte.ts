export interface PostImportContext {
  entityId: string;
  vaultId: string | null;
  sourceGeneratorType: string | null;
  importedCount: number;
  isFirstRunVault: boolean;
}

/**
 * Transient, in-memory context for the freshly imported entity from a public
 * generator handoff. Never persisted to OPFS, IndexedDB, localStorage, or URLs.
 */
export class PostImportContextStore {
  current = $state<PostImportContext | null>(null);

  recordImport(context: PostImportContext): void {
    this.current = { ...context };
  }

  dismiss(): void {
    this.current = null;
  }

  matches(
    entityId: string | null | undefined,
    vaultId?: string | null,
  ): boolean {
    if (!this.current || !entityId) return false;
    if (this.current.entityId !== entityId) return false;
    if (vaultId !== undefined && this.current.vaultId !== vaultId) return false;
    return true;
  }

  clearForVaultChange(nextVaultId: string | null): void {
    if (this.current && this.current.vaultId !== nextVaultId) {
      this.current = null;
    }
  }
}

export const postImportContextStore = new PostImportContextStore();

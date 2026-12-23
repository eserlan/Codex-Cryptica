import type { AdventureSessionRepository } from "#lib/services/adventure/adventure-session-repository.js";
import { SoloSaveError } from "./solo-save-model.js";
function safeBackupSlug(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "solo-adventure";
}

export async function exportSessionBackup(
  repository: Pick<AdventureSessionRepository, "load">,
  isGuest: () => boolean,
  vaultId: string,
  sessionId: string,
): Promise<{ filename: string; json: string }> {
  if (isGuest()) {
    throw new SoloSaveError(
      "guest-restricted",
      "Backups are not available in guest mode.",
    );
  }
  const loaded = await repository.load(vaultId, sessionId);
  if (loaded.condition === "unreadable") {
    throw new SoloSaveError(
      "missing-save",
      "This adventure save could not be read for backup.",
      { cause: loaded.error },
    );
  }
  const payload =
    loaded.condition === "migration-recovery"
      ? loaded.exportDocument
      : loaded.session;
  const slug = safeBackupSlug(loaded.session.title);
  const filename = `${slug}-${sessionId.slice(0, 12)}.solo-adventure.json`;
  return { filename, json: JSON.stringify(payload, null, 2) };
}
export function downloadSoloBackupFile(payload: {
  filename: string;
  json: string;
}): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([payload.json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = payload.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

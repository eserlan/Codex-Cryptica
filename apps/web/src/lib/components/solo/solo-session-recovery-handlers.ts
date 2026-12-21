import type { SoloAdventureSessionController } from "./solo-adventure-session.svelte.js";
export function buildSoloRecoveryHandlers(
  controller: SoloAdventureSessionController,
) {
  return {
    onEnableAi: () => controller.enableAi(),
    onSaveApiKey: (key: string) => controller.saveApiKey(key),
    onUseSharedAi: () => controller.useSharedAi(),
    onRetry: () => controller.retryRecovery(),
    onReload: async () => {
      await controller.reloadPreservingDraft();
    },
    onDismiss: () => controller.dismissRecovery(),
  };
}

/** Compatibility entry point for inactive-vault access. */
export type {
  InactiveVaultErrorCode,
  InactiveVaultAccessDeps,
  InactiveVaultResult,
} from "./chat-bridge-vault-types";
export { MAX_DIAGNOSTICS_OPFS_BYTES } from "./chat-bridge-vault-budgets";
export {
  resolveInactiveVaultHandle,
  resolveInactiveVaultVisibility,
} from "./chat-bridge-vault-storage";
export { readInactiveVaultEntity } from "./chat-bridge-vault-read";
export { listInactiveVaultEntities } from "./chat-bridge-vault-list";
export {
  createInactiveVaultCommitNote,
  createInactiveVaultCommitLabels,
  createInactiveVaultCommitAliases,
  createInactiveVaultCommitMove,
} from "./chat-bridge-vault-mutations";
export { createInactiveVaultCommitRelationship } from "./chat-bridge-vault-relationships";
export { createInactiveVaultCreateRecord } from "./chat-bridge-vault-create";
export { resolveVaultLocalImageSegments } from "#lib/stores/chat-bridge-outbound-images.js";

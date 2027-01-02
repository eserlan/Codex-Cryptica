import type { RequestEnvelope } from "schema";
import { isEnvelopeCurrent } from "./scope";

export const OUTBOUND_TAB_OFFLINE_MESSAGE =
  "Codex Cryptica is not open in a browser tab with the paired vault (it may be behind another tab), so the vault image could not be read or exported. Ask the user to keep Codex Cryptica open in a browser tab with the paired vault and retry.";

export type OutboundProbeKind = "direct_image" | "outbound_image";

export interface DirectImageReadinessAck {
  visible: boolean;
  tabLive: boolean;
  tabVisible: boolean;
  directTransferConsented: boolean;
  wrongVaultActive?: true;
  reason?: "wrong_vault_active";
}

export interface OutboundImageReadinessAck {
  visible: boolean;
  tabLive: boolean;
  tabVisible: boolean;
  outboundImageConsented: boolean;
  wrongVaultActive?: true;
  reason?: "wrong_vault_active";
}

export type ImageReadinessAck =
  | DirectImageReadinessAck
  | OutboundImageReadinessAck;

export interface ImageReadinessInput {
  tabVisible: boolean;
  directTransferConsented: boolean;
  outboundImageConsented: boolean;
  wrongVaultActive?: boolean;
}

export interface ScopedImageProbeOptions {
  kind: string;
  envelope: RequestEnvelope;
  activeVaultId: string | null;
  authorisedVaultIds: ReadonlySet<string>;
  now: number;
  tabVisible: boolean;
  directTransferConsented: boolean;
  outboundImageConsented: boolean;
}

/**
 * Builds the `awake` probe ack payload for `direct_image` and `outbound_image`.
 * Preserves consent-first ordering: when consent is false, never advertises
 * readiness or leaks wrong-vault details.
 */
export function buildImageReadinessAck(
  kind: string,
  input: ImageReadinessInput,
): ImageReadinessAck | null {
  const wrongVault = input.wrongVaultActive === true;
  if (kind === "direct_image") {
    if (!input.directTransferConsented) {
      return {
        visible: !wrongVault,
        tabLive: !wrongVault,
        tabVisible: input.tabVisible,
        directTransferConsented: false,
      };
    }
    if (wrongVault) {
      return {
        visible: false,
        tabLive: false,
        tabVisible: input.tabVisible,
        directTransferConsented: true,
        wrongVaultActive: true,
        reason: "wrong_vault_active",
      };
    }
    return {
      visible: true,
      tabLive: true,
      tabVisible: input.tabVisible,
      directTransferConsented: true,
    };
  }
  if (kind === "outbound_image") {
    if (!input.outboundImageConsented) {
      return {
        visible: !wrongVault,
        tabLive: !wrongVault,
        tabVisible: input.tabVisible,
        outboundImageConsented: false,
      };
    }
    if (wrongVault) {
      return {
        visible: false,
        tabLive: false,
        tabVisible: input.tabVisible,
        outboundImageConsented: true,
        wrongVaultActive: true,
        reason: "wrong_vault_active",
      };
    }
    return {
      visible: true,
      tabLive: true,
      tabVisible: input.tabVisible,
      outboundImageConsented: true,
    };
  }
  return null;
}

/**
 * Evaluates an `awake` image readiness probe carrying a multi-vault v2
 * `RequestEnvelope`. Fails closed (`{ refused: true }`) when the envelope is
 * expired or targets an unauthorised vault, never enumerating unauthorised vaults.
 */
export function resolveScopedImageProbeReply(
  options: ScopedImageProbeOptions,
): { refused: true } | { text: string } | null {
  if (options.kind !== "direct_image" && options.kind !== "outbound_image") {
    return null;
  }
  if (!isEnvelopeCurrent(options.envelope, options.now, false)) {
    return { refused: true };
  }
  if (!options.authorisedVaultIds.has(options.envelope.vaultId)) {
    return { refused: true };
  }
  const ack = buildImageReadinessAck(options.kind, {
    tabVisible: options.tabVisible,
    directTransferConsented: options.directTransferConsented,
    outboundImageConsented: options.outboundImageConsented,
    wrongVaultActive: options.activeVaultId !== options.envelope.vaultId,
  });
  return ack ? { text: JSON.stringify(ack) } : null;
}

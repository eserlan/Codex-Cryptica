/**
 * Lightweight reactive mirror of active P2P host state so `/` entry-graph
 * modules (header, solo-play guard) can react to hosting without statically
 * importing `cloud-bridge/p2p` or `stores/vtt`.
 */
class P2PRuntimeState {
  isHosting = $state(false);
}

export const p2pRuntimeState = new P2PRuntimeState();

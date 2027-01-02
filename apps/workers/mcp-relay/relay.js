// fallow-ignore-file unused-class-member -- Public facade members are used through injected Relay owners in sibling modules.
import * as vaultSelection from "./relay-vault-selection.js";
import * as router from "./relay-router.js";
import * as session from "./relay-session.js";
import * as background from "./relay-background.js";
import * as requests from "./relay-requests.js";
import * as sockets from "./relay-sockets.js";
import * as directBuffer from "./relay-direct-buffer.js";
import * as foreground from "./relay-foreground.js";
import * as outboundPage from "./relay-outbound-page.js";
import * as outboundExport from "./relay-outbound-export.js";
import * as directTransfer from "./relay-direct-transfer.js";
import { ConnectRequest } from "./connect-request.js";
import { GrantMetadataStore } from "./grants.js";
import { OutboundExportStore } from "./outbound-export.js";
import { Waker } from "./wake.js";

/**
 * One object per pairing. State stays on this facade for runtime and API compatibility.
 */
export class Relay {
  pending = new Map();

  stagedTransfers = new Map();

  activeDirectTransfers = new Map();

  stagedTransferBytes = 0;

  inFlightDirectFetches = 0;

  activeVaultId = null;

  selection = null;

  selectionQueue = Promise.resolve();

  outbound = new OutboundExportStore();

  get stagedExports() {
    return this.outbound.stagedExports;
  }

  get stagedExportBytes() {
    return this.outbound.stagedExportBytes;
  }

  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.env = env;
    // The runtime answers these itself, so an idle session costs nothing.
    ctx.setWebSocketAutoResponse?.(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
    this.waker = new Waker(ctx.storage, env);
    this.connectRequest = new ConnectRequest(ctx.storage);
    this.grants = new GrantMetadataStore(ctx.storage);
  }
  activeGrants(...args) {
    return vaultSelection.activeGrants(this, ...args);
  }
  ensureGrantsLoaded(...args) {
    return vaultSelection.ensureGrantsLoaded(this, ...args);
  }
  runSelectionSerialized(...args) {
    return vaultSelection.runSelectionSerialized(this, ...args);
  }
  ensureSelectionLoaded(...args) {
    return vaultSelection.ensureSelectionLoaded(this, ...args);
  }
  reconcileSelection(...args) {
    return vaultSelection.reconcileSelection(this, ...args);
  }
  ensureActiveVaultId(...args) {
    return vaultSelection.ensureActiveVaultId(this, ...args);
  }
  setActiveVaultId(...args) {
    return vaultSelection.setActiveVaultId(this, ...args);
  }
  resolveScopeRoute(...args) {
    return vaultSelection.resolveScopeRoute(this, ...args);
  }
  vaultContextRoute(...args) {
    return vaultSelection.vaultContextRoute(this, ...args);
  }
  runtimeContextRoute(...args) {
    return vaultSelection.runtimeContextRoute(this, ...args);
  }
  runtimeProbeRoute(...args) {
    return vaultSelection.runtimeProbeRoute(this, ...args);
  }
  selectVaultRoute(...args) {
    return vaultSelection.selectVaultRoute(this, ...args);
  }
  vaultAvailabilityRoute(...args) {
    return vaultSelection.vaultAvailabilityRoute(this, ...args);
  }
  fetchHttpBinaryRoute(...args) {
    return router.fetchHttpBinaryRoute(this, ...args);
  }
  // Called by the Workers runtime.
  fetch(...args) {
    return router.fetch(this, ...args);
  }
  dispatchJsonRoute(...args) {
    return router.dispatchJsonRoute(this, ...args);
  }
  open(...args) {
    return session.open(this, ...args);
  }
  live(...args) {
    return session.live(this, ...args);
  }
  claim(...args) {
    return session.claim(this, ...args);
  }
  renew(...args) {
    return session.renew(this, ...args);
  }
  connect(...args) {
    return session.connect(this, ...args);
  }
  revoke(...args) {
    return session.revoke(this, ...args);
  }
  // Called by the Workers runtime.
  alarm(...args) {
    return session.alarm(this, ...args);
  }
  end(...args) {
    return session.end(this, ...args);
  }
  serve(...args) {
    return background.serve(this, ...args);
  }
  take(...args) {
    return background.take(this, ...args);
  }
  asleep(...args) {
    return background.asleep(this, ...args);
  }
  accept(...args) {
    return background.accept(this, ...args);
  }
  read(...args) {
    return requests.read(this, ...args);
  }
  fail(...args) {
    return requests.fail(this, ...args);
  }
  offer(...args) {
    return requests.offer(this, ...args);
  }
  sendWrite(...args) {
    return requests.sendWrite(this, ...args);
  }
  broadcastState(...args) {
    return sockets.broadcastState(this, ...args);
  }
  adopt(...args) {
    return sockets.adopt(this, ...args);
  }
  dismiss(...args) {
    return sockets.dismiss(this, ...args);
  }
  socket(...args) {
    return sockets.socket(this, ...args);
  }
  announce(...args) {
    return sockets.announce(this, ...args);
  }
  handlePendingReply(...args) {
    return sockets.handlePendingReply(this, ...args);
  }
  // Called by the Workers runtime.
  webSocketMessage(...args) {
    return sockets.webSocketMessage(this, ...args);
  }
  // Called by the Workers runtime.
  webSocketClose(...args) {
    return sockets.webSocketClose(this, ...args);
  }
  release(...args) {
    return sockets.release(this, ...args);
  }
  // Called by the Workers runtime.
  webSocketError(...args) {
    return sockets.webSocketError(this, ...args);
  }
  purgeTransfer(...args) {
    return directBuffer.purgeTransfer(this, ...args);
  }
  purgeAllTransfers(...args) {
    return directBuffer.purgeAllTransfers(this, ...args);
  }
  revokeDirectTransfers(...args) {
    return directBuffer.revokeDirectTransfers(this, ...args);
  }
  verifyTransferCredentials(...args) {
    return directBuffer.verifyTransferCredentials(this, ...args);
  }
  pullTransfer(...args) {
    return directBuffer.pullTransfer(this, ...args);
  }
  hasTransferCapacity(...args) {
    return directBuffer.hasTransferCapacity(this, ...args);
  }
  stageAndDispatchDirectTransfer(...args) {
    return directBuffer.stageAndDispatchDirectTransfer(this, ...args);
  }
  probeSocket(...args) {
    return foreground.probeSocket(this, ...args);
  }
  notifyCancelDirectTransfer(...args) {
    return foreground.notifyCancelDirectTransfer(this, ...args);
  }
  notifyCancelOutboundExport(...args) {
    return foreground.notifyCancelOutboundExport(this, ...args);
  }
  sendOutboundOp(...args) {
    return foreground.sendOutboundOp(this, ...args);
  }
  sendDirectTransfer(...args) {
    return foreground.sendDirectTransfer(this, ...args);
  }
  revokeOutboundExports(...args) {
    return outboundPage.revokeOutboundExports(this, ...args);
  }
  prepareOutboundCall(...args) {
    return outboundPage.prepareOutboundCall(this, ...args);
  }
  probeOutbound(...args) {
    return outboundPage.probeOutbound(this, ...args);
  }
  waitForFront(...args) {
    return outboundPage.waitForFront(this, ...args);
  }
  readyOutboundPage(...args) {
    return outboundPage.readyOutboundPage(this, ...args);
  }
  outboundPreview(...args) {
    return outboundPage.outboundPreview(this, ...args);
  }
  finishOutboundOutcome(...args) {
    return outboundPage.finishOutboundOutcome(this, ...args);
  }
  reserveAndDispatchExport(...args) {
    return outboundExport.reserveAndDispatchExport(this, ...args);
  }
  finalizeResourceExport(...args) {
    return outboundExport.finalizeResourceExport(this, ...args);
  }
  finalizeUrlExport(...args) {
    return outboundExport.finalizeUrlExport(this, ...args);
  }
  parseStagedReply(...args) {
    return outboundExport.parseStagedReply(this, ...args);
  }
  verifyReadyForExport(...args) {
    return outboundExport.verifyReadyForExport(this, ...args);
  }
  revalidateExportEnvelope(...args) {
    return outboundExport.revalidateExportEnvelope(this, ...args);
  }
  verifyStagedExportOutcome(...args) {
    return outboundExport.verifyStagedExportOutcome(this, ...args);
  }
  outboundExport(...args) {
    return outboundExport.outboundExport(this, ...args);
  }
  probeAndFetchDirectImage(...args) {
    return directTransfer.probeAndFetchDirectImage(this, ...args);
  }
  unwrapDirectFailure(...args) {
    return directTransfer.unwrapDirectFailure(this, ...args);
  }
  formatDirectOutcome(...args) {
    return directTransfer.formatDirectOutcome(this, ...args);
  }
  runAuthorizedDirectTransfer(...args) {
    return directTransfer.runAuthorizedDirectTransfer(this, ...args);
  }
  directTransfer(...args) {
    return directTransfer.directTransfer(this, ...args);
  }
}

export { IDLE_MS } from "./relay-protocol.js";
export {
  parseCredential,
  openSession,
  claimSession,
  revokeSession,
  askSession,
  connectBrowser,
  pullRelayTransfer,
  resolveScopeThrough,
  readThrough,
  directTransferThrough,
  outboundPreviewThrough,
  outboundExportThrough,
  pushOutboundExport,
  pullOutboundExport,
} from "./relay-client.js";

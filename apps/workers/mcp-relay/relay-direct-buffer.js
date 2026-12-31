import { isMultiVaultEnabled } from "./grants.js";
import { hashesMatch, newSecret, sha256Bytes } from "./outbound-export.js";
import { revalidateEnvelope } from "./scope.js";
import {
  STAGED_TRANSFER_TTL_MS,
  MAX_STAGED_TRANSFERS_PER_SESSION,
  MAX_STAGED_TRANSFER_BYTES_PER_SESSION,
  DIRECT_TRANSFER_ID_RE,
  DIRECT_TRANSFER_TOKEN_RE,
  MAX_WAITING,
  CONSENT_REQUIRED_MESSAGE,
  newTransferId,
  empty,
  abortedDirectResponse,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function purgeTransfer(relay, transferId) {
  const entry = relay.stagedTransfers.get(transferId);
  if (!entry) return false;
  clearTimeout(entry.timer);
  relay.stagedTransfers.delete(transferId);
  relay.stagedTransferBytes = Math.max(
    0,
    relay.stagedTransferBytes - entry.byteLength,
  );
  entry.bytes = null;
  return true;
}

export function purgeAllTransfers(relay) {
  for (const transferId of [...relay.stagedTransfers.keys()]) {
    relay.purgeTransfer(transferId);
  }
}

export function revokeDirectTransfers(relay) {
  for (const controller of [...relay.activeDirectTransfers.keys()]) {
    controller.abort("consent_revoked");
  }
  for (const item of [...relay.pending.values()]) {
    if (item.isDirectProbe) {
      item.onProbeAck?.({
        text: JSON.stringify({
          visible: true,
          tabLive: true,
          directTransferConsented: false,
        }),
      });
    } else if (item.isDirectTransfer) {
      item.done(
        403,
        JSON.stringify({
          status: "unavailable",
          transferState: "failed",
          errorCode: "consent_required",
          message: CONSENT_REQUIRED_MESSAGE,
        }),
      );
    }
  }
  relay.purgeAllTransfers();
}

export async function verifyTransferCredentials(
  relay,
  transferId,
  entry,
  secret,
  token,
) {
  const session = await relay.live();
  if (!session) {
    relay.purgeTransfer(transferId);
    return 410;
  }
  if (typeof secret !== "string" || !secret) return 403;
  const expectedSecret = Uint8Array.from(
    session.browser.split(",").map(Number),
  );
  if (!hashesMatch(expectedSecret, await sha256Bytes(secret))) return 403;

  const validToken =
    typeof token === "string" &&
    DIRECT_TRANSFER_TOKEN_RE.test(token) &&
    hashesMatch(entry.tokenHash, await sha256Bytes(token));
  if (!validToken) {
    relay.purgeTransfer(transferId);
    return 403;
  }
  return null;
}

export async function pullTransfer(relay, transferId, secret, token) {
  if (!DIRECT_TRANSFER_ID_RE.test(transferId)) return empty(404);
  const entry = relay.stagedTransfers.get(transferId);
  if (!entry) return empty(404);
  if (Date.now() >= entry.expiresAt) {
    relay.purgeTransfer(transferId);
    return empty(404);
  }
  const denied = await relay.verifyTransferCredentials(
    transferId,
    entry,
    secret,
    token,
  );
  if (denied) return empty(denied);

  // Re-check after async credential awaits so concurrent pulls fail closed with 404.
  if (relay.stagedTransfers.get(transferId) !== entry || !entry.bytes) {
    return empty(404);
  }
  if (entry.envelope && isMultiVaultEnabled(relay.env)) {
    return scopedTransferResponse(relay, transferId, entry);
  }
  return consumeTransfer(relay, transferId, entry);
}

export function hasTransferCapacity(relay, extraBytes = 0) {
  return (
    relay.pending.size < MAX_WAITING &&
    relay.stagedTransfers.size + relay.inFlightDirectFetches <
      MAX_STAGED_TRANSFERS_PER_SESSION &&
    relay.stagedTransferBytes + extraBytes <=
      MAX_STAGED_TRANSFER_BYTES_PER_SESSION
  );
}

export async function stageAndDispatchDirectTransfer(
  relay,
  { ws, command, fetched, fileName, signal, envelope = null },
  failJson,
) {
  const abortedBefore = abortedDirectResponse(signal, failJson, !!ws);
  if (abortedBefore) return abortedBefore;
  if (
    relay.stagedTransfers.size >= MAX_STAGED_TRANSFERS_PER_SESSION ||
    relay.stagedTransferBytes + fetched.bytes.byteLength >
      MAX_STAGED_TRANSFER_BYTES_PER_SESSION
  ) {
    return {
      ok: false,
      response: failJson(
        429,
        "transfer_busy",
        "Too many direct image transfers are currently in progress. Wait a moment and try again.",
        !!ws,
      ),
    };
  }

  const transferId = newTransferId();
  const relayTransferToken = newSecret();
  const tokenHash = await sha256Bytes(relayTransferToken);
  const abortedAfterHash = abortedDirectResponse(signal, failJson, !!ws);
  if (abortedAfterHash) return abortedAfterHash;
  const byteLength = storeDirectBuffer(
    relay,
    transferId,
    tokenHash,
    fetched,
    envelope,
  );

  const payloadValue = directPayload(
    command,
    transferId,
    relayTransferToken,
    fetched,
    fileName,
    envelope,
  );

  return { ok: true, transferId, byteLength, payloadValue };
}

async function scopedTransferResponse(relay, transferId, entry) {
  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  const check = revalidateEnvelope({
    envelope: entry.envelope,
    session,
    grantsState: grants?.cached,
    toolName: "request_image_transfer",
  });
  if (!check.ok) {
    relay.purgeTransfer(transferId);
    return empty(check.status);
  }
  return consumeTransfer(relay, transferId, entry);
}

function consumeTransfer(relay, transferId, entry) {
  // Keep consumption synchronous after validation: no extra await may separate them.
  const bytes = entry.bytes;
  relay.purgeTransfer(transferId);
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

function storeDirectBuffer(relay, transferId, tokenHash, fetched, envelope) {
  const byteLength = fetched.bytes.byteLength;
  const timer = setTimeout(
    () => relay.purgeTransfer(transferId),
    STAGED_TRANSFER_TTL_MS,
  );
  relay.stagedTransfers.set(transferId, {
    bytes: fetched.bytes,
    byteLength,
    tokenHash,
    ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
    ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
    ...(envelope ? { envelope } : {}),
    expiresAt: Date.now() + STAGED_TRANSFER_TTL_MS,
    timer,
  });
  relay.stagedTransferBytes += byteLength;
  return byteLength;
}

function directPayload(
  command,
  transferId,
  relayTransferToken,
  fetched,
  fileName,
  envelope,
) {
  const byteLength = fetched.bytes.byteLength;
  return JSON.stringify({
    ...command,
    transferId,
    relayTransferToken,
    byteLength,
    mimeType: fetched.mimeType,
    ...(fileName ? { fileName } : {}),
    ...(envelope?.vaultId ? { vaultId: envelope.vaultId } : {}),
    ...(envelope?.grantId ? { grantId: envelope.grantId } : {}),
  });
}

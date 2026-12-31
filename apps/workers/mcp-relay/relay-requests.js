import { isMultiVaultEnabled } from "./grants.js";
import { resolveRelayScope } from "./scope.js";
import { resolveEffectiveSelection } from "./vaults.js";
import {
  IDLE_MS,
  RENEW_STEP_MS,
  HOLD_MS,
  GRACE_MS,
  MAX_WAITING,
  READS,
  PROBE,
  empty,
  refusal,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function read(
  relay,
  { client, command, vaultId, envelope = null },
) {
  const session = await relay.live();
  const grants = await relay.ensureGrantsLoaded();
  let effectiveEnvelope = envelope;
  if (
    !effectiveEnvelope &&
    isMultiVaultEnabled(relay.env) &&
    grants?.version > 0
  ) {
    await relay.reconcileSelection();
    const { activeGrants, effectiveGrant, isNoSelection } =
      resolveEffectiveSelection(relay.selection, grants.cached);
    if (isNoSelection && activeGrants.length > 0 && !vaultId) {
      return empty(403);
    }
    const activeVaultId = effectiveGrant?.vaultId ?? null;
    const resolved = resolveRelayScope({
      env: relay.env,
      session,
      grantsState: grants.cached,
      activeVaultId: vaultId ?? activeVaultId,
      sessionId: session?.id ?? "",
      clientId: client,
      canWrite: session?.client?.canWrite === true,
      toolName: command.name,
      expectedVaultId: vaultId,
    });
    if (!resolved.ok) return empty(resolved.status);
    effectiveEnvelope = resolved.envelope;
  }
  const status = refusal(
    session,
    {
      client,
      command,
      vaultId: effectiveEnvelope?.vaultId ?? vaultId,
      envelope: effectiveEnvelope,
    },
    grants,
  );
  if (status) return empty(status);
  // Only the paired client's own requests keep a session alive.
  if (Date.now() + IDLE_MS - session.until >= RENEW_STEP_MS)
    await relay.renew(session);
  if (relay.pending.size >= MAX_WAITING) return empty(429);
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    // `sent` means a write has gone out, so it may have run.
    const item = {
      id,
      client,
      command,
      vaultId: effectiveEnvelope?.vaultId ?? vaultId,
      envelope: effectiveEnvelope,
      ws: null,
      sent: false,
    };
    const timers = [];
    const later = (run, ms) => timers.push(setTimeout(run, ms));
    later(() => relay.fail(item, 503), HOLD_MS);
    const askedAt = Date.now();
    const hadPage = !!relay.socket();
    item.done = (status, text = null) => {
      // For `wrangler tail` only, which stores nothing. Never add names,
      // entry IDs or text: relay may show how it went, not what it was.
      console.log({
        request: id,
        kind: READS.has(command.name) ? "read" : "write",
        status,
        ms: Date.now() - askedAt,
        hadPage,
        neededWorker: item.asleep === true,
        // Tells a lost wake-up from a worker that came but could not answer.
        ...(item.asleep
          ? {
              push: relay.waker.lastPush,
              workerCame:
                item.answered === true || relay.waker.arrivedAt >= askedAt,
            }
          : {}),
      });
      timers.forEach(clearTimeout);
      relay.pending.delete(id);
      resolve(new Response(text, { status }));
    };
    relay.pending.set(id, item);
    const ws = relay.socket();
    // Before the offer, because an answer clears the timers.
    later(
      () => {
        // The page is awake and saving, so there is nobody to wake.
        if (item.sent) return;
        item.asleep = true;
        void relay.waker.wake(later);
      },
      ws ? GRACE_MS : 0,
    );
    if (ws) relay.offer(item, ws);
  });
}

export function fail(relay, item, status) {
  item.done(
    item.sent && !item.isDirectTransfer && !item.isOutboundOp ? 504 : status,
  );
}

export function offer(relay, item, ws) {
  item.ws = ws;
  const isRead = READS.has(item.command.name);
  const command = isRead ? item.command : PROBE;
  try {
    ws.send(
      JSON.stringify({
        type: "read",
        id: item.id,
        ...command,
        ...(isRead && item.envelope ? { envelope: item.envelope } : {}),
      }),
    );
  } catch {
    item.ws = null;
  }
}

export async function sendWrite(relay, item) {
  // Set before waiting, so that nothing can send it a second time.
  item.sent = true;
  const grants = await relay.ensureGrantsLoaded();
  const status = refusal(await relay.live(), item, grants);
  if (!relay.pending.has(item.id)) return;
  if (status) return item.done(status);
  try {
    item.ws.send(
      JSON.stringify({
        type: "read",
        id: item.id,
        ...item.command,
        ...(item.envelope ? { envelope: item.envelope } : {}),
      }),
    );
  } catch {
    relay.fail(item, 503);
  }
}

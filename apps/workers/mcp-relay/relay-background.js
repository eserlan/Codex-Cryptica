import { isMultiVaultEnabled } from "./grants.js";
import { PAUSED } from "./paused.js";
import {
  MAX_MESSAGE_CHARS,
  READS,
  partitionTakeItems,
  hash,
  empty,
  refusal,
} from "./relay-protocol.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export async function serve(relay, path, body) {
  const offered = await hash(body.secret);
  const session = await relay.live();
  if (!session) return empty(410);
  if (session.browser !== offered) return empty(403);
  if (path === "/grants/sync") return syncGrants(relay, body, session);
  if (path === "/take") return relay.take(body);
  if (path === "/answer") return relay.accept(session, body);
  return empty((await relay.waker.subscribe(body.address)) ? 204 : 400);
}

export async function take(relay, { changes, asksAgain }) {
  const wantsChanges = changes === "true";
  relay.waker.arrived();
  const waited = relay.asleep().length === 0;
  if (waited) await relay.waker.listen();
  const session = await relay.live();
  if (!session) return empty(410);
  const grants = await relay.ensureGrantsLoaded();
  const items = relay
    .asleep()
    .filter((item) => !refusal(session, item, grants));
  const { reads, workerWrites, pageWrites, pictures } = partitionTakeItems(
    items,
    wantsChanges,
  );
  const describe = ({ id, command, envelope }) => ({
    id,
    ...command,
    ...(envelope ? { envelope } : {}),
  });
  // The line may have died while the worker waited. A change that is handed
  // over is never sent again, so first let it show that it is still there.
  if (waited && wantsChanges && asksAgain === "true" && workerWrites.length > 0)
    return Response.json({
      reads: reads.map(describe),
      writes: 0,
      changes: [],
      again: true,
      expiresAt: session.until,
    });
  markHandedOff(workerWrites, pageWrites, pictures);
  return Response.json({
    reads: reads.map(describe),
    // Counted once and no more, for writes that must wait for the page.
    writes: pageWrites.length,
    // Told once too. The worker asks the user to open the app, and never
    // answers these itself.
    ...(pictures.length > 0 ? { pictures: pictures.length } : {}),
    ...(wantsChanges ? { changes: workerWrites.map(describe) } : {}),
    expiresAt: session.until,
  });
}

export function asleep(relay) {
  return [...relay.pending.values()].filter(
    (item) => item.asleep && !item.sent && !item.told,
  );
}

export async function accept(relay, session, { id, text, refused, paused }) {
  const item = relay.pending.get(id);
  const isTheirs = item?.taken || READS.has(item?.command.name);
  if (!item?.asleep || !isTheirs) return empty(404);
  const grants = await relay.ensureGrantsLoaded();
  const status = refusal(session, item, grants);
  const usable = typeof text === "string" && text.length <= MAX_MESSAGE_CHARS;
  if (!status && !refused && !usable) return empty(400);
  return completeWorkerReply(item, status, { text, refused, paused });
}

async function syncGrants(relay, body, session) {
  if (!isMultiVaultEnabled(relay.env)) return empty(404);
  await relay.ensureSelectionLoaded();
  const res = await relay.grants.sync(body.payload, session, {
    onBroadcast: () => {},
  });
  if (res.status === 200) {
    const reconciled = await relay.reconcileSelection();
    if (
      !reconciled.changed &&
      relay.grants.cached?.grants?.length === 0 &&
      relay.selection.selectionVersion === 0
    ) {
      await relay.runSelectionSerialized(async () => {
        relay.selection = {
          selectedVaultId: null,
          selectionVersion: 1,
        };
        relay.activeVaultId = null;
        await relay.ctx.storage.put("selection", relay.selection);
      });
    }
    relay.broadcastState(session);
  }
  return res;
}

function completeWorkerReply(item, status, { text, refused, paused }) {
  // For the log. A worker that was already waiting did not arrive since.
  item.answered = true;
  if (status) {
    item.done(status);
    return empty(status === 403 ? 403 : 204);
  }
  if (refused) item.done(paused === "true" ? PAUSED : 404);
  else item.done(200, text);
  return empty(204);
}

function markHandedOff(workerWrites, pageWrites, pictures) {
  for (const item of [...pageWrites, ...pictures]) item.told = true;
  for (const item of workerWrites) {
    // From here it may be stored, so the page must never get it as well.
    item.sent = item.taken = true;
    item.ws = null;
  }
}

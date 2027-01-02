import {
  hasRequiredCapability,
  isOutdatedReplyText,
  parseClientMeta,
  setWorkerMeta,
  socketSupportsCommand,
} from "./client-meta.js";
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

export async function take(relay, body) {
  const { changes, asksAgain } = body;
  const workerMeta = setWorkerMeta(relay, parseClientMeta(body));
  const wantsChanges = changes === "true";
  relay.waker.arrived();
  const waited = relay.asleep().length === 0;
  if (waited) await relay.waker.listen();
  const session = await relay.live();
  if (!session) return empty(410);
  const grants = await relay.ensureGrantsLoaded();
  const items = relay
    .asleep()
    .filter((item) => !refusal(session, item, grants))
    .filter((item) => !shouldHoldForCompatibleTab(item, workerMeta));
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
  const forPage = [...pageWrites, ...pictures].map(({ id }) => id);
  return Response.json({
    reads: reads.map(describe),
    // Counted once and no more, for writes that must wait for the page.
    writes: pageWrites.length,
    // Told once too. The worker asks the user to open the app.
    ...(pictures.length > 0 ? { pictures: pictures.length } : {}),
    // Of both, so that a paused worker can refuse them (#6658). It can do
    // nothing else with these, see `accept`.
    ...(forPage.length > 0 ? { forPage } : {}),
    ...(wantsChanges ? { changes: workerWrites.map(describe) } : {}),
    expiresAt: session.until,
  });
}

export function asleep(relay) {
  return [...relay.pending.values()].filter(
    (item) => item.asleep && !item.sent && !item.told,
  );
}

/**
 * Whether the worker may give this answer. One that waits for the page can only
 * be refused because of a pause, and not after the page has been sent it: the
 * page may be saving it then.
 */
function isWorkersToAnswer(relay, { id, refused, paused }) {
  const item = relay.pending.get(id);
  if (!item?.asleep) return false;
  if (item.taken || READS.has(item.command.name)) return true;
  return item.told && !item.sent && Boolean(refused) && paused === "true";
}

export async function accept(relay, session, body) {
  const { id, text, refused, paused } = body;
  const workerMeta = setWorkerMeta(relay, parseClientMeta(body));
  const item = relay.pending.get(id);
  if (!isWorkersToAnswer(relay, body)) return empty(404);
  const grants = await relay.ensureGrantsLoaded();
  // Again, because the page may have got it meanwhile.
  if (!isWorkersToAnswer(relay, body)) return empty(404);
  const status = refusal(session, item, grants);
  const usable = typeof text === "string" && text.length <= MAX_MESSAGE_CHARS;
  if (!status && !refused && !usable) return empty(400);
  const isStaleRefusal =
    !status &&
    ((Boolean(refused) && paused !== "true") || isOutdatedReplyText(text));
  if (isStaleRefusal && shouldHoldForCompatibleTab(item, workerMeta)) {
    item.workerMeta = workerMeta;
    if (isOutdatedReplyText(text)) item.workerOutdated = true;
    else item.workerRefused = true;
    return empty(204);
  }
  return completeWorkerReply(
    item,
    status,
    { text, refused, paused },
    workerMeta,
  );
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

function shouldHoldForCompatibleTab(item, workerMeta) {
  if (!READS.has(item.command.name)) return false;
  if (item.ws?.readyState !== 1) return false;
  if (!socketSupportsCommand(item.ws, item.command.name)) return false;
  return !hasRequiredCapability(workerMeta, item.command.name);
}

function completeWorkerReply(
  item,
  status,
  { text, refused, paused },
  workerMeta,
) {
  // For the log. A worker that was already waiting did not arrive since.
  item.answered = true;
  item.responder = "background";
  item.responderMeta = workerMeta;
  if (status) {
    item.done(status);
    return empty(status === 403 ? 403 : 204);
  }
  if (refused) {
    if (paused !== "true") item.responderReason = "legacy_refusal";
    item.done(paused === "true" ? PAUSED : 404);
  } else {
    if (isOutdatedReplyText(text)) item.responderReason = "app_outdated";
    item.done(200, text);
  }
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

import { readThrough } from "./relay.js";

/**
 * Adding a label or moving an entry is complete without `revision` and
 * `requestId`, so ChatGPT is not asked for them (#6647). The app still needs
 * both, so they are added here. Values that a client does send are kept: it may
 * still have the older tool definitions.
 *
 * Returns the completed arguments, or the failed response of the lookup.
 */
export async function fillIn(env, props, args, envelope = null) {
  const filled = { requestId: crypto.randomUUID(), ...args };
  if (Object.hasOwn(filled, "revision")) return { args: filled };
  const response = await readThrough(env, props, {
    name: "get_entity",
    value: args.id,
    envelope,
  });
  if (!response.ok) return { failed: response.status };
  const revision = revisionIn(await response.text());
  return revision ? { args: { ...filled, revision } } : { failed: "entry" };
}

/** Missing when there is no such entry, or it is too long to change. */
function revisionIn(answer) {
  try {
    return JSON.parse(answer)?.revision;
  } catch {
    return undefined;
  }
}

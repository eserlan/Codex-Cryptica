/**
 * The status of a request that the app refused because another vault is open.
 * The relay never learns which one, so the message cannot name it.
 */
export const PAUSED = 409;
export const PAUSED_MESSAGE =
  "The connection is paused, because another vault is open in Codex Cryptica. Ask the user to open the vault they connected to ChatGPT, then try again. They do not need to connect again.";

export const isPausedReply = (message) =>
  message?.refused === true && message.paused === true;

/** For the image tools, which answer with an error code. */
export const pausedJson = () =>
  Response.json(
    {
      status: "unavailable",
      errorCode: "vault_paused",
      message: PAUSED_MESSAGE,
    },
    { status: PAUSED },
  );

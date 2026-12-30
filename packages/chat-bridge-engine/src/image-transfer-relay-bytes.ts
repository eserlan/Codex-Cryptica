import {
  MAX_IMAGE_TRANSFER_INPUT_BYTES,
  readBoundedImageBytes,
  type ImageTransferErrorCode,
} from "schema";

type RelayByteFetchResult =
  | { ok: true; bytes: Uint8Array }
  | {
      ok: false;
      errorCode: ImageTransferErrorCode | "unavailable";
      message: string;
    };

const downloadFailed = () => ({
  ok: false as const,
  errorCode: "unavailable" as const,
  message: "Could not download the staged image from the relay.",
});

const downloadCancelled = () => ({
  ok: false as const,
  errorCode: "unavailable" as const,
  message: "Direct image download was cancelled or timed out.",
});

/** Pulls single-use staged bytes from the relay with a hard 10 MiB streaming cap. */
export async function fetchRelayTransferBytes(options: {
  relayUrl: string;
  transferId: string;
  sessionKey: string;
  relayTransferToken: string;
  signal?: AbortSignal;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}): Promise<RelayByteFetchResult> {
  if (options.signal?.aborted) return downloadCancelled();
  const send = options.fetch ?? ((url, init) => fetch(url, init));
  const url = `${options.relayUrl.replace(/\/+$/, "")}/transfer/${options.transferId}`;
  let response: Response;
  try {
    response = await send(url, {
      method: "GET",
      headers: {
        "X-Browser-Secret": options.sessionKey,
        "X-Relay-Transfer-Token": options.relayTransferToken,
      },
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      signal: options.signal,
    });
  } catch {
    return downloadFailed();
  }
  if (!response.ok) return downloadFailed();
  return readBoundedImageBytes(response, {
    maxBytes: MAX_IMAGE_TRANSFER_INPUT_BYTES,
    signal: options.signal,
    onAbort: downloadCancelled,
    onReadError: downloadFailed,
  });
}

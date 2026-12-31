import type { RelayGrantSummary } from "schema";
import type { BridgeDependencies } from "./types";

/** A chat client's sign-in that waits for the user's answer. */
export interface ConnectRequest {
  /** It chose this name itself, so it is a label and not proof. */
  client: string;
  expiresAt: number;
}

export type ConnectRequestFailure = "expired" | "refused" | "unreachable";

export type ConnectRequestResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: ConnectRequestFailure };

const fail = (reason: ConnectRequestFailure) =>
  ({ ok: false, reason }) as const;

function secureAddress(value: unknown): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const { protocol, hostname } = new URL(value);
  // Claude Code listens on this computer, so its answer stays off the network.
  const staysHere =
    protocol === "http:" && ["localhost", "127.0.0.1"].includes(hostname);
  return protocol === "https:" || staysHere ? value : null;
}

/** Reads and answers a sign-in with the ticket from the relay's page. */
export class ConnectRequests {
  private readonly send: NonNullable<BridgeDependencies["fetch"]>;

  constructor(
    private readonly deps: Pick<BridgeDependencies, "relayUrl" | "fetch">,
  ) {
    this.send = deps.fetch ?? ((url, init) => fetch(url, init));
  }

  show(ticket: string): Promise<ConnectRequestResult<ConnectRequest>> {
    return this.post("/request", { request: ticket }, (body) =>
      typeof body.client === "string" && typeof body.expiresAt === "number"
        ? { client: body.client, expiresAt: body.expiresAt }
        : null,
    );
  }

  /**
   * Gives the client the session that this pairing code belongs to. The result
   * is the client's address, which the sign-in page must open. Never retried,
   * because the ticket is used up even when the answer gets lost.
   */
  approve(
    ticket: string,
    pairingCode: string,
    initialGrant?: RelayGrantSummary,
  ): Promise<ConnectRequestResult<string>> {
    return this.post(
      "/approve",
      {
        request: ticket,
        code: pairingCode,
        ...(initialGrant ? { initialGrant: JSON.stringify(initialGrant) } : {}),
      },
      (body) => secureAddress(body.redirectTo),
    );
  }

  /** Says no. The result is the client's address, as for an approval. */
  decline(ticket: string): Promise<ConnectRequestResult<string>> {
    return this.post("/decline", { request: ticket }, (body) =>
      secureAddress(body.redirectTo),
    );
  }

  private async post<T>(
    path: string,
    fields: Record<string, string>,
    read: (body: Record<string, unknown>) => T | null,
  ): Promise<ConnectRequestResult<T>> {
    try {
      const response = await this.send(this.deps.relayUrl + path, {
        method: "POST",
        body: new URLSearchParams(fields),
        credentials: "omit",
      });
      if (response.status === 410) return fail("expired");
      if (!response.ok) return fail("refused");
      const value = read((await response.json()) as Record<string, unknown>);
      return value === null ? fail("refused") : { ok: true, value };
    } catch {
      return fail("unreachable");
    }
  }
}

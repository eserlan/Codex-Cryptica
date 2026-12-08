import { type IGDriveAuthService } from "@codex/sync-engine";
import { type Clock, systemClock } from "./runtime";

async function waitUntil(
  predicate: () => boolean,
  { intervalMs = 100, timeoutMs }: { intervalMs?: number; timeoutMs: number },
): Promise<boolean> {
  const deadline = systemClock.now() + timeoutMs;
  while (!predicate()) {
    const remaining = deadline - systemClock.now();
    if (remaining <= 0) return false;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(intervalMs, remaining)),
    );
  }
  return true;
}

const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
let gisLoadPromise: Promise<boolean> | null = null;
type GisDocument = Pick<Document, "head" | "createElement">;
type GisDocumentProvider = () => GisDocument | null;

function getBrowserDocument(): GisDocument | null {
  return typeof document === "undefined" ? null : document;
}

function isGisReady(): boolean {
  return typeof google !== "undefined" && !!google.accounts?.oauth2;
}

async function ensureGisLoaded(
  timeoutMs = 5000,
  doc: GisDocument | null = getBrowserDocument(),
): Promise<boolean> {
  if (isGisReady()) return true;
  const head = doc?.head;
  if (!head) {
    return waitUntil(isGisReady, { intervalMs: 100, timeoutMs });
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<boolean>((resolve) => {
    const existing = head.querySelector(
      `script[src="${GIS_SCRIPT_URL}"]`,
    ) as HTMLScriptElement | null;
    if (existing) {
      void waitUntil(isGisReady, { intervalMs: 100, timeoutMs }).then(resolve);
      return;
    }

    const script = doc.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
      if (!ok) script.remove();
      resolve(ok);
    };

    const onLoad = () => {
      if (isGisReady()) {
        finish(true);
      } else {
        void waitUntil(isGisReady, { intervalMs: 50, timeoutMs: 1000 }).then(
          finish,
        );
      }
    };
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(isGisReady()), timeoutMs);

    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    head.appendChild(script);
  }).finally(() => {
    gisLoadPromise = null;
  });

  return gisLoadPromise;
}

const browser = typeof window !== "undefined";

/**
 * Manages Google Drive authentication using Google Identity Services (GIS).
 * Holds the access token in memory only.
 */
export class GDriveAuthService implements IGDriveAuthService {
  private accessToken: string | null = null;
  private tokenExpiry: number = 0;
  private tokenClients = new Map<string, google.accounts.oauth2.TokenClient>();
  private pendingClients = new Map<
    string,
    Promise<google.accounts.oauth2.TokenClient>
  >();
  private activeScope: string;
  private readonly getDocument: GisDocumentProvider;

  private readonly SCOPES = "https://www.googleapis.com/auth/drive.file";
  private readonly CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

  constructor(
    private clock: Clock = systemClock,
    deps: { getDocument?: GisDocumentProvider } = {},
  ) {
    this.getDocument = deps.getDocument ?? getBrowserDocument;
    this.activeScope = this.SCOPES;

    if (browser && !this.CLIENT_ID) {
      console.warn(
        "VITE_GOOGLE_CLIENT_ID is not configured. Google Drive sync will be disabled.",
      );
    }
  }

  private resolvers: Array<{
    resolve: (token: string) => void;
    reject: (err: any) => void;
    scope: string;
  }> = [];

  /**
   * Initializes the GIS token client.
   */
  private async initTokenClient(
    scope = this.SCOPES,
  ): Promise<google.accounts.oauth2.TokenClient> {
    const existingClient = this.tokenClients.get(scope);
    if (existingClient) return existingClient;

    const pending = this.pendingClients.get(scope);
    if (pending) return pending;

    const promise = (async () => {
      // Lazy-load Google Identity Services only when Drive auth is used (max 5s)
      const loaded = await ensureGisLoaded(5000, this.getDocument());

      if (!loaded) {
        throw new Error(
          "Google Identity Services library failed to load. Please check your internet connection.",
        );
      }

      if (!this.CLIENT_ID) {
        throw new Error(
          "Google Client ID (VITE_GOOGLE_CLIENT_ID) is not configured in the application environment.",
        );
      }

      console.log(
        "[GDriveAuth] Initializing Token Client with ID:",
        this.CLIENT_ID.substring(0, 10) + "...",
      );

      return new Promise<google.accounts.oauth2.TokenClient>((resolve) => {
        const tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: this.CLIENT_ID,
          scope,
          callback: (response) => {
            console.log(
              "[GDriveAuth] GIS Callback received",
              response.error ? "with error" : "successfully",
            );
            if (response.error) {
              this.resolvers
                .filter((r) => r.scope === scope)
                .forEach((r) => r.reject(response));
            } else {
              this.accessToken = response.access_token;
              this.activeScope = scope;
              this.tokenExpiry =
                this.clock.now() + Number(response.expires_in) * 1000;
              this.resolvers
                .filter((r) => r.scope === scope)
                .forEach((r) => r.resolve(response.access_token));
            }
            this.resolvers = this.resolvers.filter((r) => r.scope !== scope);
          },
        });

        this.tokenClients.set(scope, tokenClient);
        resolve(tokenClient);
      });
    })();

    this.pendingClients.set(scope, promise);
    try {
      return await promise;
    } finally {
      this.pendingClients.delete(scope);
    }
  }

  /**
   * Returns a valid access token. Triggers a popup if no token exists.
   */
  async getAccessToken(): Promise<string | null> {
    if (this.accessToken && this.clock.now() < this.tokenExpiry - 60000) {
      return this.accessToken;
    }

    console.log("[GDriveAuth] Requesting new access token...");
    try {
      const scope = this.activeScope;
      const client = await this.initTokenClient(scope);

      return new Promise((resolve, reject) => {
        this.resolvers.push({ resolve, reject, scope });

        // If this is the first request for THIS scope, trigger the popup
        if (this.resolvers.filter((r) => r.scope === scope).length === 1) {
          console.log(
            "[GDriveAuth] Triggering requestAccessToken popup for",
            scope,
          );
          client.requestAccessToken({
            prompt: this.accessToken ? "" : "select_account",
          });
        }
      });
    } catch (error) {
      console.error("[GDriveAuth] Failed to get access token:", error);
      throw error;
    }
  }

  /**
   * Requests a token with an explicit scope, creating a one-off token client.
   * Used when a workflow must keep renewing a non-default scope.
   */
  async getTokenWithScope(scope: string): Promise<string> {
    const client = await this.initTokenClient(scope);

    return new Promise((resolve, reject) => {
      this.resolvers.push({ resolve, reject, scope });
      client.requestAccessToken({ prompt: "consent" });
    });
  }

  /**
   * Signs the user out (revokes token and clears memory).
   */
  async signOut(): Promise<void> {
    if (
      this.accessToken &&
      typeof google !== "undefined" &&
      google.accounts?.oauth2
    ) {
      try {
        google.accounts.oauth2.revoke(this.accessToken, () => {
          console.log("[GDriveAuth] Token revoked");
        });
      } catch (e) {
        console.warn("[GDriveAuth] Failed to revoke token:", e);
      }
    }
    this.accessToken = null;
    this.tokenExpiry = 0;
    this.activeScope = this.SCOPES;
  }
}

// Export a default singleton
export const gdriveAuthService = new GDriveAuthService();

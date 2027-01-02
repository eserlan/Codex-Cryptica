import { clientMetaFromHeaders } from "./client-meta.js";
import { countToday } from "./limits.js";
import { revalidateEnvelope } from "./scope.js";

// Operations receive the owning Relay explicitly; transient state remains on the durable object.

export function fetchHttpBinaryRoute(relay, request, path) {
  if (path === "/connect")
    return relay.connect(
      request.headers.get("X-Browser-Secret"),
      clientMetaFromHeaders(request.headers),
    );
  if (request.method === "GET" && path.startsWith("/transfer/")) {
    return relay.pullTransfer(
      path.slice("/transfer/".length),
      request.headers.get("X-Browser-Secret"),
      request.headers.get("X-Relay-Transfer-Token"),
    );
  }
  if (request.method === "POST" && path.startsWith("/outbound/")) {
    return relay.outbound.handleUpload(
      request,
      path.slice("/outbound/".length),
      {
        liveSession: () => relay.live(),
        hasSocket: () => !!relay.socket(),
        revalidateScope: async (envelope, toolName = "export_entity_image") => {
          const session = await relay.live();
          const grants = await relay.ensureGrantsLoaded();
          return revalidateEnvelope({
            envelope,
            session,
            grantsState: grants?.cached,
            toolName,
          });
        },
      },
    );
  }
  if (request.method === "GET" && path.startsWith("/export/")) {
    return relay.outbound.handleDownload(
      path.slice("/export/".length),
      request.headers.get("X-Relay-Export-Download-Token") ?? "",
      () => relay.live(),
      async (envelope, toolName = "export_entity_image") => {
        const session = await relay.live();
        const grants = await relay.ensureGrantsLoaded();
        return revalidateEnvelope({
          envelope,
          session,
          grantsState: grants?.cached,
          toolName,
        });
      },
    );
  }
  return null;
}

export async function fetch(relay, request) {
  const path = new URL(request.url).pathname;
  const binary = relay.fetchHttpBinaryRoute(request, path);
  if (binary) return binary;
  const body = await request.json();
  return relay.dispatchJsonRoute(path, body);
}

export async function dispatchJsonRoute(relay, path, body) {
  const servePaths = new Set([
    "/subscribe",
    "/take",
    "/answer",
    "/grants/sync",
  ]);
  if (servePaths.has(path)) return relay.serve(path, body);
  const routes = {
    "/count": () => countToday(relay.ctx.storage, body),
    "/open": () => relay.open(body),
    "/claim": () => relay.claim(body),
    "/revoke": () => relay.revoke(body),
    "/request/open": () => relay.connectRequest.open(body),
    "/request/show": () => relay.connectRequest.show(body),
    "/request/take": () => relay.connectRequest.take(body),
    "/resolve-scope": () => relay.resolveScopeRoute(body),
    "/vault-context": () => relay.vaultContextRoute(body),
    "/runtime-context": () => relay.runtimeContextRoute(body),
    "/runtime-probe": () => relay.runtimeProbeRoute(body),
    "/select-vault": () => relay.selectVaultRoute(body),
    "/vault-availability": () => relay.vaultAvailabilityRoute(body),
    "/active-vault": async () => {
      await relay.setActiveVaultId(body.vaultId ?? null);
      return Response.json({ activeVaultId: relay.activeVaultId });
    },
    "/direct-transfer": () => relay.directTransfer(body),
    "/outbound-preview": () => relay.outboundPreview(body),
    "/outbound-export": () => relay.outboundExport(body),
  };
  const handler = routes[path];
  return handler ? handler() : relay.read(body);
}

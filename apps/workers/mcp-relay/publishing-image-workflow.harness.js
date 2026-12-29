import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { fileURLToPath } from "node:url";
import {
  computeImageRevision,
  isPlayerSafeEntity,
  normalizeEntityImagesForWrite,
} from "schema";
// Test only: exercises the real app bridge engine against the Worker handler & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import { unstable_dev } from "wrangler";
import { createRelayHarness } from "./publishing-vault.harness.js";
import { answerSignIn } from "./sign-in.harness.js";

const {
  ChatBridgeConnection,
  InMemoryTransferSessionStore,
  toEntityImageDiscoverySource,
} = engine;

export const publishingFixture = JSON.parse(
  readFileSync(
    new URL("../../../fixtures/mcp/publishing-vault.json", import.meta.url),
    "utf8",
  ),
);

const APP_ORIGIN = "https://app.example.org";
const CALLBACK = "https://chatgpt.com/connector_platform_oauth_redirect";
const PASSWORD = randomBytes(32).toString("hex");
const PUSH_KEY = JSON.stringify(
  generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
    format: "jwk",
  }),
);
const file = (name) => fileURLToPath(new URL(name, import.meta.url));
const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

function makePng(width, height, fillByte = 0, extra = 64) {
  const buf = new Uint8Array(24 + extra).fill(fillByte);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeJpeg(width, height, fillByte = 0) {
  const buf = new Uint8Array(40).fill(fillByte);
  buf.set([0xff, 0xd8, 0xff, 0xc0], 0);
  const view = new DataView(buf.buffer);
  view.setUint16(4, 17, false);
  buf[6] = 8;
  view.setUint16(7, height, false);
  view.setUint16(9, width, false);
  buf.set([0xff, 0xd9], 38);
  return buf;
}

function makeWebp(width, height, fillByte = 0) {
  const buf = new Uint8Array(32).fill(fillByte);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 24, true);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x4c], 12);
  view.setUint32(16, 12, true);
  buf[20] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  view.setUint32(21, bits >>> 0, true);
  return buf;
}

const asset = (bytes, mimeType, width, height) => ({
  bytes,
  mimeType,
  width,
  height,
  sha256: sha256Hex(bytes),
});

export const FIXTURE_IMAGES = {
  exterior: asset(makePng(1200, 800, 1), "image/png", 1200, 800),
  groundFloor: asset(makePng(1000, 750, 2), "image/png", 1000, 750),
  upperFloor: asset(makePng(1000, 750, 3), "image/png", 1000, 750),
  groundFloorV2: asset(makePng(1400, 1000, 4), "image/png", 1400, 1000),
  portrait: asset(makeJpeg(600, 800, 5), "image/jpeg", 600, 800),
  handout: asset(makeWebp(900, 600, 6), "image/webp", 900, 600),
};

async function availablePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  if (!address || typeof address === "string") {
    throw new Error("Could not find an available loopback port");
  }
  return address.port;
}

function cloneEntry(entry) {
  return {
    ...entry,
    labels: [...(entry.labels ?? [])],
    connections: (entry.connections ?? []).map((c) => ({ ...c })),
    ...(entry.imageArtDirection
      ? { imageArtDirection: { ...entry.imageArtDirection } }
      : {}),
    ...(entry.images
      ? {
          images: entry.images.map((item) => ({
            ...item,
            ...(item.provenance ? { provenance: { ...item.provenance } } : {}),
          })),
        }
      : {}),
  };
}

export async function createPublishingImageHarness() {
  const [workerPort, mockPort] = await Promise.all([
    availablePort(),
    availablePort(),
  ]);
  const base = `http://127.0.0.1:${workerPort}`;
  const mockOrigin = `http://127.0.0.1:${mockPort}`;
  const mockFetches = [];
  const sockets = [];
  let slowHandler = null;

  const mockRoutes = new Map([
    ["/exterior.png", FIXTURE_IMAGES.exterior],
    ["/ground-floor.png", FIXTURE_IMAGES.groundFloor],
    ["/upper-floor.png", FIXTURE_IMAGES.upperFloor],
    ["/ground-floor-v2.png", FIXTURE_IMAGES.groundFloorV2],
    ["/portrait.jpg", FIXTURE_IMAGES.portrait],
    ["/handout.webp", FIXTURE_IMAGES.handout],
  ]);

  const mockServer = createHttpServer((req, res) => {
    const pathname = new URL(req.url, mockOrigin).pathname;
    mockFetches.push(pathname);

    if (pathname === "/slow.png") {
      if (slowHandler) {
        slowHandler(req, res);
        return;
      }
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(FIXTURE_IMAGES.exterior.bytes.byteLength),
      });
      res.end(FIXTURE_IMAGES.exterior.bytes);
      return;
    }
    const fixtureAsset = mockRoutes.get(pathname);
    if (fixtureAsset) {
      res.writeHead(200, {
        "Content-Type": fixtureAsset.mimeType,
        "Content-Length": String(fixtureAsset.bytes.byteLength),
      });
      res.end(fixtureAsset.bytes);
      return;
    }
    if (pathname === "/bad.svg") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
      return;
    }
    if (pathname === "/oversize-header") {
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Content-Length": String(11 * 1024 * 1024),
      });
      res.end(FIXTURE_IMAGES.exterior.bytes);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve, reject) => {
    mockServer.once("error", reject);
    mockServer.listen(mockPort, "127.0.0.1", () => {
      mockServer.off("error", reject);
      resolve();
    });
  });

  const closeMockServer = () =>
    new Promise((resolve) => {
      mockServer.close(() => resolve());
    });

  let worker;
  try {
    worker = await unstable_dev(file("index.js"), {
      config: file("wrangler.toml"),
      env: "staging",
      ip: "127.0.0.1",
      port: workerPort,
      local: true,
      persist: false,
      logLevel: "error",
      vars: {
        ORIGIN: base,
        CALLBACK,
        PILOT_SECRET: PASSWORD,
        APP_ORIGIN,
        PUSH_KEY,
        IMAGE_FETCH_TEST_ORIGIN: mockOrigin,
      },
      experimental: { disableExperimentalWarning: true, testMode: true },
    });
  } catch (error) {
    await closeMockServer();
    throw error;
  }

  const post = (path, body, headers = {}) =>
    fetch(base + path, { method: "POST", body, headers, redirect: "manual" });
  const submit = (path, fields, origin = base) =>
    post(path, new URLSearchParams(fields), { origin });

  async function registerClient(clientName = "Publishing Test Client") {
    const res = await post(
      "/register",
      JSON.stringify({
        client_name: clientName,
        redirect_uris: [CALLBACK],
        token_endpoint_auth_method: "none",
      }),
      { "content-type": "application/json" },
    );
    if (!res.ok) throw new Error(`/register failed: ${res.status}`);
    return (await res.json()).client_id;
  }

  async function openPair() {
    const res = await submit("/pair", { secret: PASSWORD }, APP_ORIGIN);
    if (!res.ok) throw new Error(`/pair failed: ${res.status}`);
    return res.json();
  }

  async function authorize(code, clientId, scope = "vault:read vault:write") {
    const verifier = randomBytes(32).toString("base64url");
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: CALLBACK,
      response_type: "code",
      scope,
      state: "state-1",
      resource: `${base}/mcp`,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    const path = `/authorize?${query}`;
    const consent = await answerSignIn({ base, path, app: APP_ORIGIN, code });
    return { consent, verifier };
  }

  async function signIn(code, clientId, scope = "vault:read vault:write") {
    const { consent, verifier } = await authorize(code, clientId, scope);
    if (consent.status !== 200) {
      throw new Error(`/approve failed: ${consent.status}`);
    }
    const tokenRes = await post(
      "/token",
      new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code: new URL(consent.redirectTo).searchParams.get("code"),
        code_verifier: verifier,
        resource: `${base}/mcp`,
      }),
    );
    if (!tokenRes.ok) throw new Error(`/token failed: ${tokenRes.status}`);
    return (await tokenRes.json()).access_token;
  }

  async function callMcp(bearer, method, params) {
    const res = await post(
      "/mcp",
      JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      {
        authorization: `Bearer ${bearer}`,
        "content-type": "application/json",
      },
    );
    const raw = await res.text();
    let json = null;
    try {
      json = JSON.parse(raw);
    } catch {
      // Non-JSON responses are inspected via status.
    }
    return { status: res.status, json, raw };
  }

  async function callTool(bearer, name, args) {
    const rpc = await callMcp(bearer, "tools/call", { name, arguments: args });
    if (rpc.status !== 200 || !rpc.json) {
      return { httpStatus: rpc.status, rawText: rpc.raw };
    }
    if (rpc.json.error) {
      return { httpStatus: rpc.status, rpcError: rpc.json.error };
    }
    const text = rpc.json.result.content[0].text;
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Plain error string
    }
    return {
      httpStatus: rpc.status,
      isError: Boolean(rpc.json.result.isError),
      body,
      rawText: text,
    };
  }

  class TabSocket extends WebSocket {
    constructor(path, protocols, origin = APP_ORIGIN) {
      super(base.replace("http", "ws") + path, {
        protocols,
        headers: { origin },
      });
      sockets.push(this);
    }
  }

  return {
    base,
    mockOrigin,
    mockFetches,
    setSlowHandler: (fn) => {
      slowHandler = fn;
    },
    registerClient,
    openPair,
    authorize,
    signIn,
    callTool,
    revokeByKey: (key) => submit("/revoke", { key }, APP_ORIGIN),
    TabSocket,
    async stop() {
      for (const socket of sockets) {
        try {
          socket.close();
        } catch {
          // Ignore already closed sockets.
        }
      }
      try {
        await worker?.stop();
      } finally {
        await closeMockServer();
      }
    },
  };
}

async function requireFreshEntry(entries, snapshotId, expectedRev, current) {
  if (!current()) {
    return {
      ok: false,
      error: {
        outcome: "unavailable",
        code: "persistence_failed",
        message: "Vault share inactive.",
      },
    };
  }
  const entry = entries.get(snapshotId);
  if (
    !entry ||
    (await computeImageRevision(entry)) !== expectedRev.toLowerCase()
  ) {
    return {
      ok: false,
      error: {
        outcome: "conflict",
        message: "Nothing was changed. Entity images changed since last read.",
      },
    };
  }
  return { ok: true, entry };
}

function resolveStagedProvenance(command, staged) {
  if (command.provenance && !command.clearProvenance) {
    return {
      provenance: {
        ...command.provenance,
        sourceSha256: staged.asset.sourceSha256,
      },
      provenanceReset: false,
    };
  }
  return {
    provenance: {
      kind: "unknown",
      sourceSha256: staged.asset.sourceSha256,
    },
    provenanceReset: true,
  };
}

function resolveUnstagedProvenance(prev, command) {
  const sourceSha = prev.provenance?.sourceSha256;
  if (command.clearProvenance && prev.provenance) {
    return {
      provenance: {
        kind: "unknown",
        ...(sourceSha ? { sourceSha256: sourceSha } : {}),
      },
      provenanceReset: true,
    };
  }
  if (command.provenance) {
    return {
      provenance: {
        ...command.provenance,
        ...(sourceSha ? { sourceSha256: sourceSha } : {}),
      },
      provenanceReset: false,
    };
  }
  return {
    provenance: prev.provenance ? { ...prev.provenance } : undefined,
    provenanceReset: false,
  };
}

function resolveUpdatedProvenance(prev, command, staged) {
  return staged
    ? resolveStagedProvenance(command, staged)
    : resolveUnstagedProvenance(prev, command);
}

function applyOptionalFields(target, source, command, keys) {
  for (const key of keys) {
    if (command[key] === null) delete target[key];
    else if (command[key] !== undefined) target[key] = command[key];
    else if (source[key] !== undefined) target[key] = source[key];
  }
}

function buildUpdatedAttachment({
  prev,
  command,
  staged,
  paths,
  visibility,
  provenance,
  storedSha,
  now,
}) {
  const next = {
    ...prev,
    image: paths.image ?? prev.image,
    role: command.role ?? prev.role ?? "other",
    visibility,
    updatedAt: now,
  };
  if (paths.thumb) next.thumbnail = paths.thumb;
  applyOptionalFields(next, prev, command, ["label", "caption", "alt"]);
  if (provenance) next.provenance = provenance;
  if (staged) {
    next.mimeType = "image/webp";
    next.width = staged.asset.width;
    next.height = staged.asset.height;
    next.sha256 = storedSha;
  }
  return next;
}

function writeStagedOpfs(opfsFiles, prefix, bytes) {
  const imagePath = `images/${prefix}.webp`;
  const thumbPath = `images/${prefix}_thumb.webp`;
  opfsFiles.set(imagePath, new Uint8Array(bytes));
  opfsFiles.set(thumbPath, new Uint8Array([9, 8, 7]));
  return { image: imagePath, thumb: thumbPath };
}

function resolveUpdateVisibility(command, prev, isEntrySecret) {
  if (command.visibility === undefined) return prev.visibility ?? "visible";
  return isEntrySecret ? "hidden" : command.visibility;
}

function buildSavedImageReply(
  entityId,
  imageRevision,
  att,
  isPrimary,
  extra = {},
) {
  const out = {
    outcome: "saved",
    entityId,
    imageId: att.id,
    imageRevision,
    isPrimary,
    role: att.role,
    visibility: att.visibility,
    ...extra,
  };
  for (const key of ["mimeType", "width", "height", "sha256"]) {
    if (att[key] !== undefined) out[key] = att[key];
  }
  if (att.provenance?.sourceSha256) {
    out.sourceSha256 = att.provenance.sourceSha256;
  }
  return out;
}

function withFreshEntry(entries, entityLocks, fn) {
  return (snapshot, command, ...rest) => {
    const prev = entityLocks.get(snapshot.id) ?? Promise.resolve();
    const run = prev.then(async () => {
      const current = rest[rest.length - 1];
      const check = await requireFreshEntry(
        entries,
        snapshot.id,
        command.expectedImageRevision,
        current,
      );
      return check.ok
        ? fn(check.entry, snapshot, command, ...rest)
        : check.error;
    });
    const gate = run.then(
      () => undefined,
      () => undefined,
    );
    entityLocks.set(snapshot.id, gate);
    void gate.then(() => {
      if (entityLocks.get(snapshot.id) === gate) {
        entityLocks.delete(snapshot.id);
      }
    });
    return run;
  };
}

function buildVaultCommitHandlers({
  entries,
  opfsFiles,
  nextIdRef,
  replaceSeqRef,
  isSecret,
}) {
  const entityLocks = new Map();
  return {
    prepareEntity: async (entityId, current) => {
      if (!current()) {
        return {
          ok: false,
          outcome: "unavailable",
          message: "Vault share inactive.",
        };
      }
      const entry = entries.get(entityId);
      return entry
        ? {
            ok: true,
            snapshot: { ...cloneEntry(entry), hidden: isSecret(entry) },
          }
        : { ok: false, outcome: "invalid", message: "Entity not found." };
    },

    commitAdd: withFreshEntry(
      entries,
      entityLocks,
      async (entry, snapshot, command, staged) => {
        const imageId = `img_e2e_${nextIdRef.value++}`;
        const paths = writeStagedOpfs(
          opfsFiles,
          `img_${snapshot.id}_${imageId}`,
          staged.bytes,
        );
        const now = Date.now();
        const visibility = isSecret(entry)
          ? "hidden"
          : (command.visibility ?? publishingFixture.defaultVisibility);
        const attachment = {
          id: imageId,
          image: paths.image,
          thumbnail: paths.thumb,
          role: command.role,
          visibility,
          provenance: {
            ...(command.provenance ?? { kind: "unknown" }),
            sourceSha256: staged.asset.sourceSha256,
          },
          mimeType: "image/webp",
          width: staged.asset.width,
          height: staged.asset.height,
          sha256: sha256Hex(staged.bytes),
          createdAt: now,
          updatedAt: now,
        };
        applyOptionalFields(attachment, {}, command, [
          "label",
          "caption",
          "alt",
        ]);
        entry.images = [
          ...normalizeEntityImagesForWrite(entry, now),
          attachment,
        ];
        if (command.setAsPrimary === true) {
          entry.image = paths.image;
          entry.thumbnail = paths.thumb;
          entry.imageFocus = undefined;
        }
        return buildSavedImageReply(
          snapshot.id,
          await computeImageRevision(entry),
          attachment,
          command.setAsPrimary === true,
        );
      },
    ),

    commitUpdate: withFreshEntry(
      entries,
      entityLocks,
      async (entry, snapshot, command, staged) => {
        const now = Date.now();
        const baseImages = normalizeEntityImagesForWrite(entry, now);
        const idx = baseImages.findIndex((i) => i.id === command.imageId);
        if (idx === -1) {
          return {
            outcome: "invalid",
            code: "image_not_found",
            message: "Attachment not found.",
          };
        }
        const prev = baseImages[idx];
        const paths = staged
          ? writeStagedOpfs(
              opfsFiles,
              `img_${snapshot.id}_${command.imageId}_r${++replaceSeqRef.value}`,
              staged.bytes,
            )
          : { image: null, thumb: null };
        const wasPrimary = Boolean(entry.image && entry.image === prev.image);
        const isPrimary = wasPrimary || command.setAsPrimary === true;
        const visibility = resolveUpdateVisibility(
          command,
          prev,
          isSecret(entry),
        );
        const { provenance, provenanceReset } = resolveUpdatedProvenance(
          prev,
          command,
          staged,
        );
        const storedSha = staged ? sha256Hex(staged.bytes) : prev.sha256;
        const nextAtt = buildUpdatedAttachment({
          prev,
          command,
          staged,
          paths,
          visibility,
          provenance,
          storedSha,
          now,
        });

        entry.images = [...baseImages];
        entry.images[idx] = nextAtt;
        if (isPrimary && (staged || (!wasPrimary && command.setAsPrimary))) {
          entry.image = nextAtt.image;
          entry.thumbnail = nextAtt.thumbnail;
          entry.imageFocus = nextAtt.imageFocus;
        }
        return buildSavedImageReply(
          snapshot.id,
          await computeImageRevision(entry),
          nextAtt,
          isPrimary,
          {
            replacedBytes: Boolean(staged),
            ...(provenanceReset ? { provenanceReset: true } : {}),
          },
        );
      },
    ),

    commitDetach: withFreshEntry(
      entries,
      entityLocks,
      async (entry, snapshot, command) => {
        const baseImages = normalizeEntityImagesForWrite(entry, Date.now());
        const idx = baseImages.findIndex((i) => i.id === command.imageId);
        if (idx === -1) {
          return {
            outcome: "invalid",
            code: "image_not_found",
            message: "Attachment not found.",
          };
        }
        const wasPrimary = Boolean(
          entry.image && entry.image === baseImages[idx].image,
        );
        const remaining = baseImages.filter((_, i) => i !== idx);
        entry.images = remaining.length > 0 ? remaining : undefined;
        if (wasPrimary) {
          entry.image = undefined;
          entry.thumbnail = undefined;
          entry.imageFocus = undefined;
          entry.imageArtDirection = undefined;
        }
        return {
          outcome: "saved",
          entityId: snapshot.id,
          detachedImageId: command.imageId,
          clearedPrimary: wasPrimary,
          imageRevision: await computeImageRevision(entry),
          remainingCount: remaining.length,
        };
      },
    ),
  };
}

export function createSyntheticVault(persistedSnapshot = null) {
  const baseHarness = createRelayHarness();
  const baseVault = baseHarness.createVaultState();
  const entries = new Map(
    persistedSnapshot
      ? persistedSnapshot.entries.map((entry) => [entry.id, cloneEntry(entry)])
      : [...baseVault.entries.entries()].map(([id, entry]) => [
          id,
          cloneEntry(entry),
        ]),
  );
  const otherEntries = new Map(
    publishingFixture.otherVaultEntities.map((entry) => [
      entry.id,
      cloneEntry(entry),
    ]),
  );
  const opfsFiles = new Map(
    persistedSnapshot
      ? persistedSnapshot.opfsFiles.map(([path, bytes]) => [
          path,
          new Uint8Array(bytes),
        ])
      : [],
  );
  let activeVaultId =
    persistedSnapshot?.activeVaultId ?? publishingFixture.vaultId;
  const nextIdRef = { value: persistedSnapshot?.nextId ?? 1 };
  const replaceSeqRef = { value: persistedSnapshot?.replaceSeq ?? 0 };
  const activeMap = () =>
    activeVaultId === publishingFixture.vaultId ? entries : otherEntries;
  const isSecret = (entry) =>
    !isPlayerSafeEntity(entry, publishingFixture.defaultVisibility);

  const source = {
    ...baseVault.source,
    activeVaultId: () => activeVaultId,
    readNote: async (id) => {
      const entry = activeMap().get(id);
      return entry ? engine.toSharedNote(entry, entry, isSecret(entry)) : null;
    },
    readEntityImages: async (id) => {
      const entry = activeMap().get(id);
      return entry
        ? toEntityImageDiscoverySource(entry, isSecret(entry))
        : null;
    },
  };

  const commitEntityImage = buildVaultCommitHandlers({
    entries,
    opfsFiles,
    nextIdRef,
    replaceSeqRef,
    isSecret,
  });

  return {
    entries,
    otherEntries,
    opfsFiles,
    source,
    setActiveVaultId: (id) => {
      activeVaultId = id;
    },
    snapshot: () => ({
      activeVaultId,
      nextId: nextIdRef.value,
      replaceSeq: replaceSeqRef.value,
      entries: [...entries.values()].map(cloneEntry),
      opfsFiles: [...opfsFiles.entries()].map(([path, bytes]) => [
        path,
        new Uint8Array(bytes),
      ]),
    }),
    connectBridge: ({
      relayUrl,
      TabSocket,
      allowDirectImageTransfer = true,
      isForeground = () => true,
      transfers = new InMemoryTransferSessionStore(),
    }) => {
      let lastSocket = null;
      const bridge = new ChatBridgeConnection({
        relayUrl,
        source,
        transfers,
        appOrigin: APP_ORIGIN,
        commitNote: baseVault.commitNote,
        commitLabels: baseVault.commitLabels,
        createRecord: baseVault.createRecord,
        commitEntityImage,
        allowDirectImageTransfer,
        isForeground,
        fetch: (url, init) =>
          fetch(url, {
            ...init,
            headers: { ...init?.headers, origin: APP_ORIGIN },
          }),
        createSocket: (_url, protocols) => {
          lastSocket = new TabSocket("/connect", protocols, APP_ORIGIN);
          return lastSocket;
        },
      });
      return { bridge, transfers, getLastSocket: () => lastSocket };
    },
  };
}

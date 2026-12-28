// Test only: exercises the real app bridge engine against Wrangler unstable_dev & Relay.
// fallow-ignore-next-line boundary-violation
import * as engine from "chat-bridge-engine";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  createPublishingImageHarness,
  createSyntheticVault,
  FIXTURE_IMAGES,
  publishingFixture,
} from "./publishing-image-workflow.harness.js";
import { createRelayHarness } from "./publishing-vault.harness.js";
import {
  askSession,
  claimSession,
  openSession,
  parseCredential,
} from "./relay.js";

const { submitTransferBytes } = engine;

let h;
let clientId1;
let clientId2;
const cleanups = [];

async function pairVault(vault, clientId, opts = {}) {
  const paired = await h.openPair();
  const { bridge, transfers, getLastSocket } = vault.connectBridge({
    relayUrl: h.base,
    TabSocket: h.TabSocket,
    ...opts,
  });
  bridge.resume({
    key: paired.browserKey,
    grant: {
      vaultId: vault.source.activeVaultId(),
      expiresAt: paired.expiresAt,
    },
    pairingCode: paired.pairingCode,
    codeExpiresAt: paired.codeExpiresAt,
  });
  await expect.poll(() => bridge.state.status).toBe("waiting-for-client");
  const bearer = await h.signIn(paired.pairingCode, clientId);
  await expect.poll(() => bridge.state.status).toBe("paired");
  return { paired, bridge, transfers, getLastSocket, bearer };
}

async function listAllImages(bearer, id) {
  const first = await h.callTool(bearer, "list_entity_images", { id });
  expect(first.isError).toBe(false);
  return first.body;
}

describe("MCP publishing image workflow & regressions (#6597)", () => {
  beforeAll(async () => {
    h = await createPublishingImageHarness();
    clientId1 = await h.registerClient("ChatGPT Primary");
    clientId2 = await h.registerClient("ChatGPT Competing");
  }, 60_000);

  afterEach(async () => {
    vi.useRealTimers();
    h.setSlowHandler(null);
    while (cleanups.length > 0) {
      await cleanups.pop()();
    }
  });

  afterAll(async () => {
    await h?.stop();
  });

  it("Suite A: completes full tavern + portrait publishing lifecycle across Wrangler DO and survives reload", async () => {
    const vault = createSyntheticVault();
    const session1 = await pairVault(vault, clientId1);
    cleanups.push(() => session1.bridge.disconnect());

    const copper = vault.entries.get("the-crooked-copper");
    const initialProse = copper.content;
    const initialLore = copper.lore;

    // 1. Initial discovery shows 0 images and baseline imageRevision
    const initialEntity = await h.callTool(session1.bearer, "get_entity", {
      id: "the-crooked-copper",
    });
    expect(initialEntity.body).toMatchObject({
      id: "the-crooked-copper",
      hasImage: false,
      imageCount: 0,
    });
    expect(initialEntity.body.hiddenImageCount).toBeUndefined();

    const initialList = await listAllImages(
      session1.bearer,
      "the-crooked-copper",
    );
    expect(initialList).toMatchObject({
      entityId: "the-crooked-copper",
      total: 0,
      truncated: false,
      primaryImageId: null,
      images: [],
    });
    let rev = initialList.imageRevision;

    // 2. Direct ChatGPT openai/fileParams transfer -> Wrangler DO -> ready -> add_entity_image (exterior primary)
    const directExt = await h.callTool(
      session1.bearer,
      "request_image_transfer",
      {
        requestId: "wf-xfer-ext",
        entityId: "the-crooked-copper",
        intent: "add",
        roleHint: "exterior",
        labelHint: "Harbour Front",
        file: {
          download_url: `${h.mockOrigin}/exterior.png?token=secret-tok`,
          file_id: "file_ext_1",
          mime_type: "image/png",
          file_name: "exterior.png",
        },
      },
    );
    expect(directExt.isError).toBe(false);
    expect(directExt.body).toMatchObject({
      status: "ready",
      transferState: "ready",
      sourceSha256: FIXTURE_IMAGES.exterior.sha256,
      mimeType: "image/png",
      width: 1200,
      height: 800,
    });

    const addExt = await h.callTool(session1.bearer, "add_entity_image", {
      entityId: "the-crooked-copper",
      transferId: directExt.body.transferId,
      expectedImageRevision: rev,
      requestId: "wf-add-ext",
      role: "exterior",
      label: "Harbour Front",
      caption: "Timber facade above the tide line",
      alt: "Exterior of The Crooked Copper",
      setAsPrimary: true,
      provenance: {
        kind: "commissioned",
        creator: "M. Vale",
        license: "CC-BY-NC-4.0",
        attribution: "Illustrated by M. Vale",
      },
    });
    expect(addExt.isError).toBe(false);
    expect(addExt.body).toMatchObject({
      outcome: "saved",
      isPrimary: true,
      role: "exterior",
      visibility: "visible",
      sourceSha256: FIXTURE_IMAGES.exterior.sha256,
    });
    const exteriorId = addExt.body.imageId;
    rev = addExt.body.imageRevision;

    // 3. Path B handoff fallback (non-hydrated file + omitted file) for 4 more attachments (total 5)
    async function attachViaPathB(
      entityId,
      expectedRev,
      reqPrefix,
      asset,
      addOpts,
    ) {
      const reqArgs = {
        requestId: `${reqPrefix}-xfer`,
        entityId,
        intent: "add",
        roleHint: addOpts.role,
        ...(addOpts.useNonHydratedFallback ? { file: "chat_upload" } : {}),
      };
      const xfer = await h.callTool(
        session1.bearer,
        "request_image_transfer",
        reqArgs,
      );
      expect(xfer.isError).toBe(false);
      expect(xfer.body).toMatchObject({
        status: "saved",
        transferState: "awaiting_upload",
        ...(addOpts.useNonHydratedFallback
          ? { fallbackReason: "file_param_not_hydrated" }
          : {}),
      });
      expect(xfer.rawText).not.toContain("chat_upload");

      const staged = await submitTransferBytes(
        session1.transfers,
        xfer.body.transferId,
        asset.bytes,
      );
      expect(staged.ok).toBe(true);

      const status = await h.callTool(
        session1.bearer,
        "get_image_transfer_status",
        { transferId: xfer.body.transferId },
      );
      expect(status.body).toMatchObject({
        transferId: xfer.body.transferId,
        transferState: "ready",
        asset: {
          sourceSha256: asset.sha256,
          width: asset.width,
          height: asset.height,
        },
      });

      const { useNonHydratedFallback: _unused, ...cleanAddOpts } = addOpts;
      const added = await h.callTool(session1.bearer, "add_entity_image", {
        entityId,
        transferId: xfer.body.transferId,
        expectedImageRevision: expectedRev,
        requestId: `${reqPrefix}-add`,
        ...cleanAddOpts,
      });
      expect(added.isError).toBe(false);
      expect(added.body.outcome).toBe("saved");
      return added.body;
    }

    const addGround = await attachViaPathB(
      "the-crooked-copper",
      rev,
      "wf-gf",
      FIXTURE_IMAGES.groundFloor,
      {
        role: "floorplan",
        label: "Ground Floor",
        setAsPrimary: false,
        useNonHydratedFallback: true,
        provenance: { kind: "generated", generator: "test-gen" },
      },
    );
    const groundFloorId = addGround.imageId;
    rev = addGround.imageRevision;

    const addUpper = await attachViaPathB(
      "the-crooked-copper",
      rev,
      "wf-uf",
      FIXTURE_IMAGES.upperFloor,
      { role: "floorplan", label: "Upper Floor", setAsPrimary: false },
    );
    const upperFloorId = addUpper.imageId;
    rev = addUpper.imageRevision;

    const addHandout = await attachViaPathB(
      "the-crooked-copper",
      rev,
      "wf-ho",
      FIXTURE_IMAGES.handout,
      {
        role: "handout",
        visibility: "hidden",
        label: "Smuggler Tunnels",
      },
    );
    const handoutId = addHandout.imageId;
    rev = addHandout.imageRevision;

    const agathaInit = await listAllImages(session1.bearer, "agatha-whitcombe");
    const addPortrait = await attachViaPathB(
      "agatha-whitcombe",
      agathaInit.imageRevision,
      "wf-ag",
      FIXTURE_IMAGES.portrait,
      { role: "portrait", label: "Portrait", setAsPrimary: true },
    );
    const portraitId = addPortrait.imageId;

    // 4. get_entity summary checks
    const copperAfterAdd = await h.callTool(session1.bearer, "get_entity", {
      id: "the-crooked-copper",
    });
    expect(copperAfterAdd.body).toMatchObject({
      hasImage: true,
      imageCount: 4,
      hiddenImageCount: 1,
    });
    const agathaAfterAdd = await h.callTool(session1.bearer, "get_entity", {
      id: "agatha-whitcombe",
    });
    expect(agathaAfterAdd.body).toMatchObject({
      hasImage: true,
      imageCount: 1,
    });
    expect(agathaAfterAdd.body.hiddenImageCount).toBeUndefined();

    // 5. Paginated list_entity_images read-back & no raw OPFS/internalNotes/base64 leaks
    const page1 = await h.callTool(session1.bearer, "list_entity_images", {
      id: "the-crooked-copper",
      limit: 2,
    });
    expect(page1.body.total).toBe(4);
    expect(page1.body.truncated).toBe(true);
    expect(page1.body.primaryImageId).toBe(exteriorId);
    const page2 = await h.callTool(session1.bearer, "list_entity_images", {
      id: "the-crooked-copper",
      limit: 2,
      cursor: page1.body.nextCursor,
    });
    expect(page2.body.truncated).toBe(false);
    const allTavernImgs = [...page1.body.images, ...page2.body.images];
    expect(allTavernImgs.map((i) => i.id)).toEqual([
      exteriorId,
      groundFloorId,
      upperFloorId,
      handoutId,
    ]);
    expect(allTavernImgs[3]).toMatchObject({
      id: handoutId,
      visibility: "hidden",
      hiddenFromPlayers: true,
      mimeType: "image/webp",
    });
    expect(`${page1.rawText}${page2.rawText}`).not.toMatch(
      /images\/|internalNotes|data:image|base64/,
    );

    // 6. Metadata-only update_entity_image on exterior
    const opfsBeforeMeta = vault.opfsFiles.size;
    const metaUpd = await h.callTool(session1.bearer, "update_entity_image", {
      entityId: "the-crooked-copper",
      imageId: exteriorId,
      expectedImageRevision: rev,
      requestId: "wf-meta-ext",
      label: "Harbour Facade",
      caption: "Updated dusk illustration",
      alt: "Lantern-lit facade of The Crooked Copper",
      provenance: {
        kind: "commissioned",
        creator: "M. Vale",
        license: "CC-BY-NC-4.0",
        attribution: "Commissioned by Harbor Press",
      },
    });
    expect(metaUpd.isError).toBe(false);
    expect(metaUpd.body).toMatchObject({
      outcome: "saved",
      replacedBytes: false,
      isPrimary: true,
    });
    expect(vault.opfsFiles.size).toBe(opfsBeforeMeta);
    rev = metaUpd.body.imageRevision;

    // 7. Byte-replacing update_entity_image on ground floor with provenance reset
    const replaceXfer = await h.callTool(
      session1.bearer,
      "request_image_transfer",
      {
        requestId: "wf-xfer-gf2",
        entityId: "the-crooked-copper",
        intent: "replace",
        targetImageId: groundFloorId,
        file: {
          download_url: `${h.mockOrigin}/ground-floor-v2.png`,
          file_id: "file_gf2",
        },
      },
    );
    expect(replaceXfer.body.status).toBe("ready");
    const oldGroundPath = copper.images.find(
      (i) => i.id === groundFloorId,
    ).image;

    const replaceRes = await h.callTool(
      session1.bearer,
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: groundFloorId,
        expectedImageRevision: rev,
        requestId: "wf-replace-gf2",
        transferId: replaceXfer.body.transferId,
      },
    );
    expect(replaceRes.isError).toBe(false);
    expect(replaceRes.body).toMatchObject({
      outcome: "saved",
      imageId: groundFloorId,
      replacedBytes: true,
      provenanceReset: true,
      isPrimary: false,
      width: 1400,
      height: 1000,
      sourceSha256: FIXTURE_IMAGES.groundFloorV2.sha256,
    });
    expect(vault.opfsFiles.has(oldGroundPath)).toBe(true);
    expect(copper.content).toBe(initialProse);
    expect(copper.lore).toBe(initialLore);
    rev = replaceRes.body.imageRevision;

    // 8. Soft-detach upper floor (non-primary) + primary detach check on scenario entity
    const detachUpper = await h.callTool(
      session1.bearer,
      "detach_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: upperFloorId,
        expectedImageRevision: rev,
        requestId: "wf-det-uf",
      },
    );
    expect(detachUpper.isError).toBe(false);
    expect(detachUpper.body).toEqual({
      outcome: "saved",
      entityId: "the-crooked-copper",
      detachedImageId: upperFloorId,
      clearedPrimary: false,
      imageRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
      remainingCount: 3,
    });

    const scenInit = await listAllImages(
      session1.bearer,
      "crooked-copper-scenario",
    );
    const scenPrimary = await attachViaPathB(
      "crooked-copper-scenario",
      scenInit.imageRevision,
      "wf-sc1",
      FIXTURE_IMAGES.exterior,
      { role: "other", setAsPrimary: true },
    );
    const scenSecondary = await attachViaPathB(
      "crooked-copper-scenario",
      scenPrimary.imageRevision,
      "wf-sc2",
      FIXTURE_IMAGES.upperFloor,
      { role: "floorplan", setAsPrimary: false },
    );
    const detachPrimary = await h.callTool(
      session1.bearer,
      "detach_entity_image",
      {
        entityId: "crooked-copper-scenario",
        imageId: scenPrimary.imageId,
        expectedImageRevision: scenSecondary.imageRevision,
        requestId: "wf-det-scen-primary",
      },
    );
    expect(detachPrimary.body).toMatchObject({
      outcome: "saved",
      clearedPrimary: true,
      remainingCount: 1,
    });

    // 9. Reload persistence check into fresh bridge + TransferSessionStore
    const persisted = vault.snapshot();
    session1.bridge.disconnect();
    cleanups.pop();

    const reloadedVault = createSyntheticVault(persisted);
    const sessionReloaded = await pairVault(reloadedVault, clientId1);
    cleanups.push(() => sessionReloaded.bridge.disconnect());

    const reloadedEntity = await h.callTool(
      sessionReloaded.bearer,
      "get_entity",
      {
        id: "the-crooked-copper",
      },
    );
    expect(reloadedEntity.body).toMatchObject({
      hasImage: true,
      imageCount: 3,
      hiddenImageCount: 1,
      text: initialProse,
      gmOnlyLore: initialLore,
    });

    const reloadedImgs = await listAllImages(
      sessionReloaded.bearer,
      "the-crooked-copper",
    );
    expect(reloadedImgs.primaryImageId).toBe(exteriorId);
    expect(reloadedImgs.images.map((i) => i.id)).toEqual([
      exteriorId,
      groundFloorId,
      handoutId,
    ]);
    expect(reloadedImgs.images[0]).toMatchObject({
      label: "Harbour Facade",
      caption: "Updated dusk illustration",
      provenance: {
        kind: "commissioned",
        attribution: "Commissioned by Harbor Press",
      },
    });
    expect(reloadedImgs.images[1].provenance).toEqual({
      kind: "unknown",
      sourceSha256: FIXTURE_IMAGES.groundFloorV2.sha256,
    });

    const reloadedAgatha = await listAllImages(
      sessionReloaded.bearer,
      "agatha-whitcombe",
    );
    expect(reloadedAgatha.primaryImageId).toBe(portraitId);
    expect(reloadedAgatha.images[0].mimeType).toBe("image/webp");
    expect(reloadedAgatha.images[0].provenance?.sourceSha256).toBe(
      FIXTURE_IMAGES.portrait.sha256,
    );

    const reloadedScenario = await listAllImages(
      sessionReloaded.bearer,
      "crooked-copper-scenario",
    );
    expect(reloadedScenario.primaryImageId).toBeNull();
    expect(reloadedScenario.images.map((i) => i.id)).toEqual([
      scenSecondary.imageId,
    ]);
  });

  it("Suite B.1: handles offline tab (503/tab_offline), SW changes withholding, and reconnect recovery without duplicates", async () => {
    // (a) Backgrounded tab refuses direct transfer with 503 tab_offline & 0 upstream fetches
    const vault = createSyntheticVault();
    let foreground = false;
    const session = await pairVault(vault, clientId1, {
      isForeground: () => foreground,
    });
    cleanups.push(() => session.bridge.disconnect());

    const fetchesBefore = h.mockFetches.length;
    const bgReply = await h.callTool(session.bearer, "request_image_transfer", {
      requestId: "off-direct-1",
      entityId: "the-crooked-copper",
      intent: "add",
      file: { download_url: `${h.mockOrigin}/exterior.png`, file_id: "f_off" },
    });
    expect(bgReply.isError).toBe(true);
    expect(bgReply.body).toMatchObject({
      status: "unavailable",
      transferState: "failed",
      errorCode: "tab_offline",
    });
    expect(h.mockFetches.length).toBe(fetchesBefore);

    // (b) Stage transfer, drop socket, reconnect, and complete add_entity_image cleanly
    foreground = true;
    const xfer = await h.callTool(session.bearer, "request_image_transfer", {
      requestId: "off-pathb-1",
      entityId: "the-crooked-copper",
      intent: "add",
    });
    await submitTransferBytes(
      session.transfers,
      xfer.body.transferId,
      FIXTURE_IMAGES.exterior.bytes,
    );
    const rev0 = (await listAllImages(session.bearer, "the-crooked-copper"))
      .imageRevision;

    session.getLastSocket().close();
    await expect.poll(() => session.bridge.state.status).toBe("reconnecting");

    const droppedDirect = await h.callTool(
      session.bearer,
      "request_image_transfer",
      {
        requestId: "off-direct-2",
        entityId: "the-crooked-copper",
        intent: "add",
        file: {
          download_url: `${h.mockOrigin}/exterior.png`,
          file_id: "f_off2",
        },
      },
    );
    expect(droppedDirect.body.errorCode).toBe("tab_offline");

    session.bridge.reconnect();
    await expect.poll(() => session.bridge.state.status).toBe("paired");

    const addArgs = {
      entityId: "the-crooked-copper",
      transferId: xfer.body.transferId,
      expectedImageRevision: rev0,
      requestId: "off-add-1",
      role: "exterior",
      setAsPrimary: true,
    };
    const recovered = await h.callTool(
      session.bearer,
      "add_entity_image",
      addArgs,
    );
    expect(recovered.isError).toBe(false);
    expect(recovered.body.outcome).toBe("saved");
    expect(vault.entries.get("the-crooked-copper").images).toHaveLength(1);

    // (c) Fake-timer check: staged add/update/detach stay out of SW changes & resolve to 503 tab_offline
    vi.useFakeTimers();
    const relayH = createRelayHarness();
    cleanups.push(relayH.cleanup);
    const opened = await openSession(relayH.env);
    const relSession = await claimSession(relayH.env, opened.pairingCode, {
      id: "client-1",
      name: "ChatGPT",
      canWrite: true,
    });
    const cred = parseCredential(opened.browserKey);
    const ctx = {
      auth: { scope: ["vault:read", "vault:write"] },
      props: { session: relSession, client: "client-1", canWrite: true },
    };

    const pAdd = relayH.callTool(
      "add_entity_image",
      {
        entityId: "the-crooked-copper",
        transferId: "tr_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "sw-add",
        role: "exterior",
      },
      ctx,
    );
    const pUpd = relayH.callTool(
      "update_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "sw-upd",
        caption: "Hold test",
      },
      ctx,
    );
    const pDet = relayH.callTool(
      "detach_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "sw-det",
      },
      ctx,
    );
    await vi.advanceTimersByTimeAsync(1);
    const takeRes = await (
      await askSession(relayH.env, cred, "/take", {
        changes: "true",
        asksAgain: "true",
      })
    ).json();
    expect(takeRes).toMatchObject({ reads: [], writes: 3, changes: [] });

    await vi.advanceTimersByTimeAsync(25_000);
    for (const res of await Promise.all([pAdd, pUpd, pDet])) {
      expect(res.isError).toBe(true);
      expect(res.body).toMatchObject({
        outcome: "unavailable",
        code: "tab_offline",
      });
    }
  });

  it("Suite B.2: isolates competing clients, replaces stale sockets (4001), and serializes concurrent mutations", async () => {
    const vault = createSyntheticVault();
    const s1 = await pairVault(vault, clientId1);
    const s2 = await pairVault(vault, clientId2);
    cleanups.push(
      () => s1.bridge.disconnect(),
      () => s2.bridge.disconnect(),
    );

    // Competing client cannot reuse session 1's pairing code or Relay context
    const reuseAuth = await h.authorize(s1.paired.pairingCode, clientId2);
    expect(reuseAuth.consent.status).toBe(403);

    const relayH = createRelayHarness();
    cleanups.push(relayH.cleanup);
    const opened = await openSession(relayH.env);
    const relSession1 = await claimSession(relayH.env, opened.pairingCode, {
      id: clientId1,
      name: "ChatGPT 1",
      canWrite: true,
    });
    const crossClientRes = await relayH.env.SESSIONS.get(relSession1).fetch(
      "https://relay.test/read",
      {
        method: "POST",
        body: JSON.stringify({
          client: clientId2,
          command: {
            name: "list_entity_images",
            value: '{"id":"the-crooked-copper"}',
          },
        }),
      },
    );
    expect(crossClientRes.status).toBe(403);

    // Two paired sessions sharing the same vault concurrently mutate with the same expectedImageRevision
    const rev = (await listAllImages(s1.bearer, "the-crooked-copper"))
      .imageRevision;
    const x1 = await h.callTool(s1.bearer, "request_image_transfer", {
      requestId: "conc-x1",
      entityId: "the-crooked-copper",
      intent: "add",
    });
    const x2 = await h.callTool(s2.bearer, "request_image_transfer", {
      requestId: "conc-x2",
      entityId: "the-crooked-copper",
      intent: "add",
    });
    await submitTransferBytes(
      s1.transfers,
      x1.body.transferId,
      FIXTURE_IMAGES.exterior.bytes,
    );
    await submitTransferBytes(
      s2.transfers,
      x2.body.transferId,
      FIXTURE_IMAGES.groundFloor.bytes,
    );

    const [r1, r2] = await Promise.all([
      h.callTool(s1.bearer, "add_entity_image", {
        entityId: "the-crooked-copper",
        transferId: x1.body.transferId,
        expectedImageRevision: rev,
        requestId: "conc-add-1",
        role: "exterior",
      }),
      h.callTool(s2.bearer, "add_entity_image", {
        entityId: "the-crooked-copper",
        transferId: x2.body.transferId,
        expectedImageRevision: rev,
        requestId: "conc-add-2",
        role: "floorplan",
      }),
    ]);
    expect([r1.body.outcome, r2.body.outcome].sort()).toEqual([
      "conflict",
      "saved",
    ]);
    expect(vault.entries.get("the-crooked-copper").images).toHaveLength(1);

    // Second browser WebSocket with session 1's browserKey replaces old socket (4001) & aborts in-flight direct transfer
    let releaseSlow;
    let slowStarted;
    const slowReached = new Promise((resolve) => {
      slowStarted = resolve;
    });
    h.setSlowHandler((req, res) => {
      slowStarted();
      const gate = new Promise((resolve) => {
        releaseSlow = resolve;
      });
      req.on("close", () => releaseSlow?.());
      void gate.then(() => {
        if (!res.destroyed) {
          res.writeHead(200, { "Content-Type": "image/png" });
          res.end(FIXTURE_IMAGES.exterior.bytes);
        }
      });
    });

    const oldSocket = s1.getLastSocket();
    const oldEvents = [];
    oldSocket.addEventListener("message", (ev) =>
      oldEvents.push(JSON.parse(ev.data)),
    );
    const oldClose = new Promise((resolve) =>
      oldSocket.addEventListener("close", (ev) => resolve(ev.code), {
        once: true,
      }),
    );

    const inFlightDirect = h.callTool(s1.bearer, "request_image_transfer", {
      requestId: "race-direct-1",
      entityId: "the-crooked-copper",
      intent: "add",
      file: { download_url: `${h.mockOrigin}/slow.png`, file_id: "f_slow" },
    });
    await slowReached;

    const replacingSocket = new h.TabSocket("/connect", [
      "cc-relay",
      s1.paired.browserKey,
    ]);
    await expect.poll(() => replacingSocket.readyState).toBe(WebSocket.OPEN);
    expect(await oldClose).toBe(4001);
    expect(oldEvents).toContainEqual({ type: "ended", reason: "Replaced" });

    releaseSlow?.();
    const abortedRes = await inFlightDirect;
    expect(abortedRes.isError).toBe(true);
    expect(abortedRes.body.errorCode).toBe("tab_offline");
    replacingSocket.close();
  });

  it("Suite B.3–4: enforces read-only grant, POST /revoke, consent revocation, and vault swap isolation", async () => {
    // 3a. Legacy vault:read grant omits image write tools and refuses writes with -32602 / 403
    const roVault = createSyntheticVault();
    const relayH = createRelayHarness();
    cleanups.push(relayH.cleanup);
    const opened = await openSession(relayH.env);
    const roSession = await claimSession(relayH.env, opened.pairingCode, {
      id: clientId1,
      name: "RO Client",
      canWrite: false,
    });
    const roCtx = {
      auth: { scope: ["vault:read"] },
      props: { session: roSession, client: clientId1, canWrite: false },
    };
    const roTools = (
      await relayH.rpc("tools/list", {}, roCtx)
    ).result.tools.map((t) => t.name);
    for (const writeTool of [
      "request_image_transfer",
      "add_entity_image",
      "update_entity_image",
      "detach_entity_image",
    ]) {
      expect(roTools).not.toContain(writeTool);
    }
    const roDenied = await relayH.callTool(
      "detach_entity_image",
      {
        entityId: "the-crooked-copper",
        imageId: "img_1",
        expectedImageRevision: "a".repeat(64),
        requestId: "ro-det",
      },
      roCtx,
    );
    expect(roDenied.rpcError).toEqual({
      code: -32602,
      message: "Unknown tool",
    });
    const roRelayRes = await relayH.env.SESSIONS.get(roSession).fetch(
      "https://relay.test/read",
      {
        method: "POST",
        body: JSON.stringify({
          client: clientId1,
          command: { name: "add_entity_image", value: "{}" },
        }),
      },
    );
    expect(roRelayRes.status).toBe(403);

    // 3b. Consent revocation blocks direct transfer (403 consent_required) while Path B handoff stays usable
    let directAllowed = true;
    const sConsent = await pairVault(roVault, clientId1, {
      allowDirectImageTransfer: () => directAllowed,
    });
    cleanups.push(() => sConsent.bridge.disconnect());
    directAllowed = false;
    sConsent.bridge.revokeDirectImageTransfer();

    const fetchesBefore = h.mockFetches.length;
    const consentDenied = await h.callTool(
      sConsent.bearer,
      "request_image_transfer",
      {
        requestId: "consent-off-1",
        entityId: "the-crooked-copper",
        intent: "add",
        file: { download_url: `${h.mockOrigin}/exterior.png`, file_id: "f_co" },
      },
    );
    expect(consentDenied.isError).toBe(true);
    expect(consentDenied.body).toMatchObject({
      status: "unavailable",
      transferState: "failed",
      errorCode: "consent_required",
    });
    expect(h.mockFetches.length).toBe(fetchesBefore);

    const pathBStillWorks = await h.callTool(
      sConsent.bearer,
      "request_image_transfer",
      {
        requestId: "consent-off-pathb",
        entityId: "the-crooked-copper",
        intent: "add",
      },
    );
    expect(pathBStillWorks.isError).toBe(false);
    expect(pathBStillWorks.body.transferState).toBe("awaiting_upload");

    // 3c. POST /revoke closes socket 4001 & subsequent /mcp returns ended
    const s1Sock = sConsent.getLastSocket();
    const s1Close = new Promise((resolve) =>
      s1Sock.addEventListener("close", (ev) => resolve(ev.code), {
        once: true,
      }),
    );
    const revokeRes = await h.revokeByKey(sConsent.paired.browserKey);
    expect(revokeRes.status).toBe(204);
    expect(await s1Close).toBe(4001);
    const afterRevoke = await h.callTool(sConsent.bearer, "get_entity", {
      id: "the-crooked-copper",
    });
    expect(afterRevoke.isError).toBe(true);
    expect(afterRevoke.rawText).toContain("This connection has ended");
  });

  it("Suite B.5–6: enforces revision conflict, idempotent requestId replay across reconnect, SVG/oversize rejection & GM secrecy", async () => {
    const vault = createSyntheticVault();
    const s = await pairVault(vault, clientId1);
    cleanups.push(() => s.bridge.disconnect());

    // 6. Hidden entity enforces visibility: "hidden" & hiddenFromPlayers: true even if caller requests visible
    const brokerRev = (await listAllImages(s.bearer, "harbour-ledger-broker"))
      .imageRevision;
    const brokerXfer = await h.callTool(s.bearer, "request_image_transfer", {
      requestId: "sec-xfer-1",
      entityId: "harbour-ledger-broker",
      intent: "add",
    });
    await submitTransferBytes(
      s.transfers,
      brokerXfer.body.transferId,
      FIXTURE_IMAGES.handout.bytes,
    );
    const brokerAdd = await h.callTool(s.bearer, "add_entity_image", {
      entityId: "harbour-ledger-broker",
      transferId: brokerXfer.body.transferId,
      expectedImageRevision: brokerRev,
      requestId: "sec-add-1",
      role: "portrait",
      visibility: "visible",
      provenance: {
        kind: "generated",
        generator: "test-gen",
        seed: "gm-secret-seed",
      },
    });
    expect(brokerAdd.body.visibility).toBe("hidden");
    const brokerList = await listAllImages(s.bearer, "harbour-ledger-broker");
    expect(brokerList.images[0]).toMatchObject({
      visibility: "hidden",
      hiddenFromPlayers: true,
    });

    // Reject SVG & oversize on direct fetch
    for (const [path, code] of [
      ["/bad.svg", "unsupported_mime"],
      ["/oversize-header", "too_large"],
    ]) {
      const bad = await h.callTool(s.bearer, "request_image_transfer", {
        requestId: `bad-${path}`,
        entityId: "the-crooked-copper",
        intent: "add",
        file: { download_url: `${h.mockOrigin}${path}`, file_id: `f_${code}` },
      });
      expect(bad.isError).toBe(true);
      expect(bad.body.errorCode).toBe(code);
    }

    // 5. Stale expectedImageRevision conflict + idempotent requestId replay across reconnect
    const rev0 = (await listAllImages(s.bearer, "the-crooked-copper"))
      .imageRevision;
    const xfer = await h.callTool(s.bearer, "request_image_transfer", {
      requestId: "idem-xfer-1",
      entityId: "the-crooked-copper",
      intent: "add",
    });
    await submitTransferBytes(
      s.transfers,
      xfer.body.transferId,
      FIXTURE_IMAGES.exterior.bytes,
    );
    const addArgs = {
      entityId: "the-crooked-copper",
      transferId: xfer.body.transferId,
      expectedImageRevision: rev0,
      requestId: "idem-add-1",
      role: "exterior",
    };
    const saved = await h.callTool(s.bearer, "add_entity_image", addArgs);
    expect(saved.body.outcome).toBe("saved");

    // Drop & reconnect WebSocket, then replay same requestId -> exact saved outcome without duplicating
    s.getLastSocket().close();
    await expect.poll(() => s.bridge.state.status).toBe("reconnecting");
    s.bridge.reconnect();
    await expect.poll(() => s.bridge.state.status).toBe("paired");

    const replayed = await h.callTool(s.bearer, "add_entity_image", addArgs);
    expect(replayed).toEqual(saved);
    expect(vault.entries.get("the-crooked-copper").images).toHaveLength(1);

    // Same requestId with different payload -> conflict
    const diffPayload = await h.callTool(s.bearer, "add_entity_image", {
      ...addArgs,
      role: "interior",
    });
    expect(diffPayload.isError).toBe(true);
    expect(diffPayload.body.outcome).toBe("conflict");

    // Stale expectedImageRevision fails across add, update, and detach
    const staleUpd = await h.callTool(s.bearer, "update_entity_image", {
      entityId: "the-crooked-copper",
      imageId: saved.body.imageId,
      expectedImageRevision: rev0,
      requestId: "stale-upd-1",
      caption: "Stale",
    });
    expect(staleUpd.body.outcome).toBe("conflict");

    const staleDet = await h.callTool(s.bearer, "detach_entity_image", {
      entityId: "the-crooked-copper",
      imageId: saved.body.imageId,
      expectedImageRevision: rev0,
      requestId: "stale-det-1",
    });
    expect(staleDet.body.outcome).toBe("conflict");

    const xferStaleAdd = await h.callTool(s.bearer, "request_image_transfer", {
      requestId: "stale-xfer-add",
      entityId: "the-crooked-copper",
      intent: "add",
    });
    await submitTransferBytes(
      s.transfers,
      xferStaleAdd.body.transferId,
      FIXTURE_IMAGES.groundFloor.bytes,
    );
    const staleAdd = await h.callTool(s.bearer, "add_entity_image", {
      entityId: "the-crooked-copper",
      transferId: xferStaleAdd.body.transferId,
      expectedImageRevision: rev0,
      requestId: "stale-add-1",
      role: "floorplan",
    });
    expect(staleAdd.body.outcome).toBe("conflict");

    // 4. Swapped vault mid-session ends session ("vault-changed"), revokes, and protects other-vault
    const swapSock = s.getLastSocket();
    const swapClose = new Promise((resolve) =>
      swapSock.addEventListener("close", (ev) => resolve(ev.code), {
        once: true,
      }),
    );
    vault.setActiveVaultId(publishingFixture.otherVaultId);
    s.bridge.checkVault(publishingFixture.otherVaultId);
    expect(s.bridge.state.endReason).toBe("vault-changed");
    await swapClose;

    await expect
      .poll(async () => {
        const res = await h.callTool(s.bearer, "get_entity", {
          id: "private-other-entry",
        });
        return res.rawText;
      })
      .toContain("This connection has ended");
    expect(
      vault.otherEntries.get("private-other-entry").images,
    ).toBeUndefined();
  });
});

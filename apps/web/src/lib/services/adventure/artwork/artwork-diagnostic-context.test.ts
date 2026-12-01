import { describe, expect, it } from "vitest";
import { seedArtwork } from "@codex/adventure-artwork-engine/seed";
import { readyArtworkCatalogue } from "@codex/adventure-artwork-engine/demand";
import { collectArtworkDemandPayloads } from "@codex/adventure-artwork-engine";
import { exampleSession } from "../test-fixtures/adventure-review";
import {
  adventureDiagnosticDeltaJson,
  adventureDiagnosticJson,
} from "../adventure-diagnostic-snapshot";
import { diagnosticState } from "../adventure-diagnostic-state";
import { captureArtworkDiagnosticContext } from "./artwork-diagnostic-context";
import { replayDiagnosticSnapshot } from "./artwork-diagnostic-replay";
import { summarizeArtworkCues } from "./artwork-cue-summary";

describe("full diagnostic artwork context", () => {
  it("preserves linked identity and private choice without copying unrelated entities or paths", async () => {
    const catalogue = await readyArtworkCatalogue(seedArtwork);
    if (catalogue.status !== "ready") throw new Error("fixture catalogue");
    const session = exampleSession();
    session.places = [{ id: "place-1", name: "Temple", cues: ["temple"] }];
    session.currentPlaceId = "place-1";
    session.people = [
      {
        id: "person-1",
        name: "Fang",
        aliases: ["The Hound"],
        linkedFactIds: ["character-1"],
        sourceRecordId: "creature-1",
      },
    ];
    session.visibleState.activeCharacters = [
      {
        id: "character-1",
        text: "The Hound arrives",
        source: "provisional",
        cues: [],
      },
    ];
    session.artwork = {
      version: 1,
      associations: [
        {
          subject: { kind: "place", id: "place-1" },
          association: {
            version: 1,
            override: {
              kind: "snapshot",
              path: "images/artwork_secret.webp",
              thumbnailPath: "images/artwork_secret_thumb.webp",
              mime: "image/webp",
              bytes: 128,
              width: 16,
              height: 16,
              sha256: "a".repeat(64),
            },
          },
        },
      ],
    };
    const entities = {
      "creature-1": {
        id: "creature-1",
        title: "Fang",
        type: "creature",
        aliases: ["The Hound"],
        labels: ["wolf"],
        image: "images/private-fang.webp",
        description: "private character lore",
      },
      "hidden-entity": {
        id: "hidden-entity",
        title: "Secret Dragon",
        type: "creature",
        labels: ["dragon"],
      },
    };
    const context = captureArtworkDiagnosticContext(
      session,
      entities,
      "fantasy_dark",
      true,
      catalogue,
    );
    expect(context.entities).toHaveProperty("creature-1");
    expect(JSON.stringify(context)).not.toMatch(
      /hidden-entity|Secret Dragon|private-fang|private character lore|artwork_secret/,
    );
    const full = JSON.parse(
      adventureDiagnosticJson(session, { artworkContext: context }),
    );
    const live = summarizeArtworkCues(
      session,
      session.vaultId,
      entities,
      true,
      "fantasy_dark",
      seedArtwork,
    );
    const replay = replayDiagnosticSnapshot(full, seedArtwork, catalogue);
    expect(replay.status).toBe("ready");
    expect(replay.payloads).toEqual(
      collectArtworkDemandPayloads(live, catalogue),
    );
    expect(replay.payloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "monster",
          matchedAssetId: "vault-custom",
          outcome: "private",
        }),
        expect.objectContaining({
          type: "location",
          matchedAssetId: "vault-custom",
          outcome: "private",
        }),
      ]),
    );
    const baseline = {
      sessionId: session.id,
      revision: session.revision,
      turnCount: session.turns.length,
      state: diagnosticState(session),
    };
    const delta = JSON.parse(
      adventureDiagnosticDeltaJson(session, baseline, {
        artworkContext: context,
      }),
    );
    expect(delta).not.toHaveProperty("artworkContext");
    expect(
      replayDiagnosticSnapshot(delta, seedArtwork, catalogue),
    ).toMatchObject({ status: "delta-needs-full", payloads: [] });
  });

  it("preserves disabled/unavailable and opaque state rather than reporting a gap", async () => {
    const catalogue = await readyArtworkCatalogue(seedArtwork);
    if (catalogue.status !== "ready") throw new Error("fixture catalogue");
    const session = exampleSession();
    session.artwork = { version: 2, privateField: "private data" };
    const context = captureArtworkDiagnosticContext(
      session,
      {},
      "fantasy",
      true,
      { status: "failed" },
    );
    expect(context).toMatchObject({
      catalogueStatus: "failed",
      catalogueVersion: null,
      artwork: { version: 0 },
    });
    expect(JSON.stringify(context)).not.toContain("private data");
    const full = JSON.parse(
      adventureDiagnosticJson(session, { artworkContext: context }),
    );
    expect(
      replayDiagnosticSnapshot(full, seedArtwork, catalogue),
    ).toMatchObject({ status: "catalogue-unavailable", payloads: [] });
  });
});

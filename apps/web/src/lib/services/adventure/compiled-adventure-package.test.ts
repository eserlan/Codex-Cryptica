/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import { generateAdventureLocal } from "generator-engine";
import {
  buildAdventurePackageFilename,
  compileAdventureForExport,
  exportAdventurePackageFile,
} from "./compiled-adventure-package";

describe("compiled-adventure-package", () => {
  it("compiles a generated AdventureScenarioDocument and exports <slug>.adventure.v1.json", async () => {
    const generated = generateAdventureLocal({
      themeId: "fantasy",
      genre: "Classic Fantasy",
      archetype: "Investigation & Mystery",
      scale: "One-Shot (Single Session)",
      tone: "Tense",
      focus: "Sunken Bell Tower",
    });

    const compiled = await compileAdventureForExport(generated);
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    expect(compiled.package.formatVersion).toBe("adventure-json/v1");
    expect(compiled.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(compiled.preflight.status).toBe("valid");

    const downloader = vi.fn();
    const exported = exportAdventurePackageFile(compiled, downloader);
    expect(exported.filename).toBe(
      buildAdventurePackageFilename(compiled.package.title),
    );
    expect(exported.filename).toMatch(/^[a-z0-9-]+\.adventure\.v1\.json$/);
    expect(downloader).toHaveBeenCalledTimes(1);
    const [jsonText, filename, mime] = downloader.mock.calls[0]!;
    expect(filename).toBe(exported.filename);
    expect(mime).toBe("application/json");
    expect(JSON.parse(jsonText).title).toBe(compiled.package.title);
  });

  it("compiles an Adventure Canvas input cleanly", async () => {
    const compiled = await compileAdventureForExport({
      canvas: {
        name: "Mire Watchtower",
        nodes: [
          {
            id: "s1",
            type: "situation",
            data: {
              title: "Flood at Mire Watch",
              summary: "Black water rises round the gatehouse.",
              description: "Secure the floodgate before dawn.",
              hiddenTruth: "The gatekeeper Sabotaged the chains.",
            },
          },
          {
            id: "l1",
            type: "location",
            data: {
              title: "Gatehouse Arch",
              isEntry: true,
              description: "Moss-slick stone steps descend into murky water.",
            },
          },
        ],
        edges: [{ source: "s1", target: "l1", type: "leads_to" }],
      },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.package.title).toBe("Flood at Mire Watch");
    expect(compiled.package.scenes.length).toBeGreaterThanOrEqual(2);
  });

  it("returns structured failure feedback on empty input without throwing", async () => {
    const compiled = await compileAdventureForExport({
      title: "",
      content: "",
    });
    expect(compiled.ok).toBe(false);
    if (compiled.ok) return;
    expect(compiled.reason).toBe("empty-adventure-input");
    expect(compiled.error.length).toBeGreaterThan(0);
    expect(buildAdventurePackageFilename("!!!")).toBe(
      "adventure.adventure.v1.json",
    );
  });
});

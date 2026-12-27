/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GENERATOR_SLUGS, type ValidSlug } from "./generator-slugs";
import {
  FORM_LOADERS,
  createFormLoader,
  type FormComponent,
} from "./generator-page-form-loader";

const ALL_VALID_SLUGS = GENERATOR_SLUGS.filter(
  (slug): slug is ValidSlug => slug !== "random",
);

describe("generator-page-form-loader", () => {
  it("registers a dynamic loader for all 52 valid generator slugs", () => {
    expect(ALL_VALID_SLUGS).toHaveLength(52);
    expect(Object.keys(FORM_LOADERS).sort()).toEqual(
      [...ALL_VALID_SLUGS].sort(),
    );
  });

  it("does not statically import any leaf or group FormFields component or generator-config", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/components/seo/generator-page-form-loader.ts",
      ),
      "utf8",
    );
    expect(source).not.toMatch(/import\s+[^;]*FormFields\.svelte["']/);
    expect(source).not.toMatch(
      /from\s+["']#lib\/services\/seo\/generator-config/,
    );
  });

  it("caches resolved components and deduplicates concurrent in-flight loads", async () => {
    const FakeComponent = (() => null) as unknown as FormComponent;
    let resolveLoad!: (mod: { default: FormComponent }) => void;
    const npcLoader = vi.fn(
      () =>
        new Promise<{ default: FormComponent }>((resolvePromise) => {
          resolveLoad = resolvePromise;
        }),
    );

    const loader = createFormLoader({
      ...FORM_LOADERS,
      npc: npcLoader,
    });

    expect(loader.getCached("npc")).toBeNull();
    const first = loader.load("npc");
    const second = loader.load("npc");
    expect(npcLoader).toHaveBeenCalledTimes(1);

    resolveLoad({ default: FakeComponent });
    await expect(first).resolves.toBe(FakeComponent);
    await expect(second).resolves.toBe(FakeComponent);
    expect(loader.getCached("npc")).toBe(FakeComponent);

    await expect(loader.load("npc")).resolves.toBe(FakeComponent);
    expect(npcLoader).toHaveBeenCalledTimes(1);
  });

  it("evicts failed loads from cache so retrying re-invokes the loader and succeeds", async () => {
    const FakeComponent = (() => null) as unknown as FormComponent;
    const failingThenPassing = vi
      .fn<() => Promise<{ default: FormComponent }>>()
      .mockRejectedValueOnce(new Error("chunk load failed"))
      .mockResolvedValueOnce({ default: FakeComponent });

    const loader = createFormLoader({
      ...FORM_LOADERS,
      settlement: failingThenPassing,
    });

    await expect(loader.load("settlement")).rejects.toThrow(
      "chunk load failed",
    );
    expect(loader.getCached("settlement")).toBeNull();

    await expect(loader.load("settlement")).resolves.toBe(FakeComponent);
    expect(failingThenPassing).toHaveBeenCalledTimes(2);
    expect(loader.getCached("settlement")).toBe(FakeComponent);
  });

  it("rejects unknown generator slugs", async () => {
    const loader = createFormLoader();
    expect(loader.hasLoader("unknown-slug")).toBe(false);
    await expect(loader.load("unknown-slug" as ValidSlug)).rejects.toThrow(
      "Unknown generator slug: unknown-slug",
    );
  });
});

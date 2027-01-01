import { beforeEach, describe, expect, it, vi } from "vitest";
import { isStagingLocation } from "./index";

describe("isStagingLocation", () => {
  it("is true if hostname contains staging", () => {
    expect(
      isStagingLocation({
        hostname: "staging.codex-cryptica.com",
        pathname: "/",
      }),
    ).toBe(true);
  });

  it("is true if pathname starts with /staging", () => {
    expect(
      isStagingLocation({
        hostname: "codex-cryptica.com",
        pathname: "/staging/",
      }),
    ).toBe(true);
  });

  it("is false if neither hostname nor pathname indicates staging", () => {
    expect(
      isStagingLocation({ hostname: "codex-cryptica.com", pathname: "/app/" }),
    ).toBe(false);
  });
});

describe("shared schema.org metadata", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("describes Codex Cryptica as a local-first RPG campaign manager", async () => {
    const { SCHEMA_ORG } = await import("./index");
    const software = SCHEMA_ORG["@graph"].find(
      (entry) => entry["@id"] === "https://codexcryptica.com/#software",
    );

    expect(software).toMatchObject({
      "@type": "SoftwareApplication",
      name: "Codex Cryptica",
      applicationCategory: ["GameApplication", "UtilitiesApplication"],
      applicationSubCategory: ["RPG campaign manager", "worldbuilding tool"],
      operatingSystem: "Web browser",
      isAccessibleForFree: true,
      image: "https://codexcryptica.com/og-image.png",
      screenshot: "https://codexcryptica.com/screenshots/living-lore-graph.png",
      privacyPolicy: "https://codexcryptica.com/privacy",
      termsOfService: "https://codexcryptica.com/terms",
    });

    expect(software?.description).toContain("local-first RPG campaign manager");
    expect(software?.description).toContain("Markdown vaults");
    expect(software?.description).toContain("offline prep");
    expect(software?.featureList).toEqual(
      expect.arrayContaining([
        "Local-first Markdown vaults",
        "World Anvil JSON migration import",
        "Offline RPG campaign management",
        "Private browser-local OPFS storage",
        "Spatial canvas and flowcharts",
        "Optional AI Lore Oracle; vault works fully without AI",
      ]),
    );
    expect(software?.keywords).toContain("private worldbuilding tool");
    expect(software?.keywords).toContain("World Anvil alternative");
    expect(software?.keywords).toContain("Obsidian RPG alternative");
    expect(software?.keywords).toContain("Kanka alternative");
    expect(software?.offers).toMatchObject({
      "@type": "Offer",
      price: 0,
      priceCurrency: "USD",
    });
    expect(software?.publisher).toMatchObject({
      "@id": "https://codexcryptica.com/#organization",
    });
  });

  it("links official public community and project profiles", async () => {
    const { DISCORD_URL, PATREON_URL, GITHUB_URL, REDDIT_URL, SCHEMA_ORG } =
      await import("./index");
    const organization = SCHEMA_ORG["@graph"].find(
      (entry) => entry["@id"] === "https://codexcryptica.com/#organization",
    );

    expect(organization?.sameAs).toEqual(
      expect.arrayContaining([
        GITHUB_URL,
        DISCORD_URL,
        PATREON_URL,
        REDDIT_URL,
      ]),
    );
  });

  it("connects the website entity back to the software entity", async () => {
    const { SCHEMA_ORG } = await import("./index");
    const website = SCHEMA_ORG["@graph"].find(
      (entry) => entry["@id"] === "https://codexcryptica.com/#website",
    );

    expect(website?.about).toMatchObject({
      "@id": "https://codexcryptica.com/#software",
    });
  });
});

describe("isStagingLocation leading path segment rules", () => {
  it("matches /staging and /staging/... paths", () => {
    expect(
      isStagingLocation({
        hostname: "codexcryptica.com",
        pathname: "/staging",
      }),
    ).toBe(true);
    expect(
      isStagingLocation({
        hostname: "codexcryptica.com",
        pathname: "/staging/app",
      }),
    ).toBe(true);
  });

  it("does not match non-leading or partial /staging substrings", () => {
    expect(
      isStagingLocation({
        hostname: "codexcryptica.com",
        pathname: "/vault/staging",
      }),
    ).toBe(false);
    expect(
      isStagingLocation({
        hostname: "codexcryptica.com",
        pathname: "/answers/staging-guide",
      }),
    ).toBe(false);
    expect(
      isStagingLocation({
        hostname: "codexcryptica.com",
        pathname: "/staging-notes",
      }),
    ).toBe(false);
  });
});

import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";

const staging = unstable_readConfig({
  config: fileURLToPath(new URL("wrangler.toml", import.meta.url)),
  env: "staging",
});

describe("staging deploy configuration (#6622)", () => {
  it("carries every plain variable the Worker needs, so a deploy keeps them", () => {
    expect(staging.vars).toMatchObject({
      ORIGIN: "https://cc-mcp-staging.espen-erlandsen.workers.dev",
      CALLBACK: "https://chatgpt.com/connector_platform_oauth_redirect",
      APP_ORIGIN: "https://staging.codexcryptica.com",
    });
  });

  it("never carries the managed secrets", () => {
    expect(staging.vars).not.toHaveProperty("PILOT_SECRET");
    expect(staging.vars).not.toHaveProperty("PUSH_KEY");
  });
});

import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";
import { validateFileDownloadUrl } from "./image-fetch.js";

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

  it("allows the file host real ChatGPT uses, and none that only look like it (#6623)", () => {
    const check = (url) => validateFileDownloadUrl(url, staging.vars);
    const host = "oaisdmntprdenmarkeast.blob.core.windows.net";
    expect(check(`https://${host}/files/a/raw?se=1&sig=x`).ok).toBe(true);
    expect(check("https://files.oaiusercontent.com/a").ok).toBe(true);
    for (const [url, reason] of [
      ["https://oaisdmntprevil.blob.core.windows.net/a", "unapproved_host"],
      ["https://evil.blob.core.windows.net/a", "unapproved_host"],
      [`https://x.${host}/a`, "unapproved_host"],
      [`https://${host}.evil.example/a`, "unapproved_host"],
      [`https://evil.example/${host}`, "unapproved_host"],
      [`http://${host}/a`, "scheme"],
      [`https://${host}:8443/a`, "port"],
      [`https://${host}./a`, "trailing_dot"],
      [`https://user@${host}/a`, "userinfo"],
    ]) {
      expect([url, check(url)]).toMatchObject([url, { ok: false, reason }]);
    }
  });

  it("never carries the managed secrets", () => {
    expect(staging.vars).not.toHaveProperty("PILOT_SECRET");
    expect(staging.vars).not.toHaveProperty("PUSH_KEY");
  });
});

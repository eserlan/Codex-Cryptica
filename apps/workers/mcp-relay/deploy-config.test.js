import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { unstable_readConfig } from "wrangler";
import { clientFor, hasValidCallback } from "./clients.js";
import { validateFileDownloadUrl } from "./image-fetch.js";

const read = (env) =>
  unstable_readConfig({
    config: fileURLToPath(new URL("wrangler.toml", import.meta.url)),
    env,
  });
const staging = read("staging");
const production = read("production");

describe("production deploy configuration (#6646)", () => {
  it("lives at its own address, for the real app, without trial features", () => {
    expect(production.routes).toEqual([
      { pattern: "mcp.codexcryptica.com", custom_domain: true },
    ]);
    expect(production.workers_dev).toBe(false);
    expect(production.vars).toMatchObject({
      ORIGIN: "https://mcp.codexcryptica.com",
      APP_ORIGIN: "https://codexcryptica.com",
      CALLBACK: staging.vars.CALLBACK,
    });
    // Not before it is tested with a real Claude account (#6649).
    expect(staging.vars.ALLOW_CLAUDE).toBe("true");
    for (const name of ["TRIAL", "PILOT_SECRET", "PUSH_KEY", "ALLOW_CLAUDE"])
      expect(production.vars).not.toHaveProperty(name);
    expect(production.vars).not.toHaveProperty("TURNSTILE_SECRET_KEY");
  });

  // Without it, the next deploy breaks the proof OpenAI's listing relies on.
  it("keeps the proof to OpenAI that we own the address (#6647)", () => {
    expect(production.vars.OPENAI_CHALLENGE).toMatch(/^[\w-]{43}$/);
    expect(staging.vars).not.toHaveProperty("OPENAI_CHALLENGE");
  });

  it("accepts our listing in ChatGPT, next to servers added by hand (#6647)", () => {
    const { CALLBACK, LISTING_CALLBACK } = production.vars;
    expect(LISTING_CALLBACK).toBe(
      "https://chatgpt.com/connector/oauth/vZENUeCpJATq",
    );
    expect(hasValidCallback(production.vars)).toBe(true);
    for (const callback of [CALLBACK, LISTING_CALLBACK])
      expect(clientFor(production.vars, callback)?.name).toBe("ChatGPT");
    for (const callback of [
      "https://chatgpt.com/connector/oauth/another",
      LISTING_CALLBACK + "/",
      undefined,
    ])
      expect(clientFor(production.vars, callback)).toBeNull();
    expect(clientFor(staging.vars, LISTING_CALLBACK)).toBeNull();
  });

  it("refuses to run with a listing address that is not ChatGPT's", () => {
    const vars = {
      ...production.vars,
      LISTING_CALLBACK: "https://evil.example/",
    };
    expect(hasValidCallback(vars)).toBe(false);
  });

  it("shares no name or counter with staging, but the same limits", () => {
    expect(production.name).not.toBe(staging.name);
    const ids = ({ ratelimits }) => ratelimits.map((item) => item.namespace_id);
    expect(new Set([...ids(production), ...ids(staging)]).size).toBe(6);
    const limits = ({ ratelimits }) =>
      ratelimits.map(({ name, simple }) => ({ name, simple }));
    expect(limits(production)).toEqual(limits(staging));
  });
});

describe("staging deploy configuration (#6622)", () => {
  it("carries every plain variable the Worker needs, so a deploy keeps them", () => {
    expect(staging.vars).toMatchObject({
      ORIGIN: "https://cc-mcp-staging.espen-erlandsen.workers.dev",
      CALLBACK: "https://chatgpt.com/connector_platform_oauth_redirect",
      APP_ORIGIN: "https://staging.codexcryptica.com",
      MULTI_VAULT_ENABLED: "true",
    });
    expect(production.vars.MULTI_VAULT_ENABLED).toBe("false");
  });

  it("allows *.oaiusercontent.com and the verified Azure host, and none that only look like them (#6623)", () => {
    const check = (url) => validateFileDownloadUrl(url, staging.vars);
    const azureHost = "oaisdmntprdenmarkeast.blob.core.windows.net";
    const oaiRegionalHost = "sdmntprnortheu.oaiusercontent.com";
    expect(check(`https://${azureHost}/files/a/raw?se=1&sig=x`).ok).toBe(true);
    expect(check(`https://${oaiRegionalHost}/files/a/raw?se=1&sig=x`).ok).toBe(
      true,
    );
    expect(check("https://files.oaiusercontent.com/a").ok).toBe(true);
    for (const [url, reason] of [
      ["https://oaiusercontent.com/a", "unapproved_host"],
      ["https://evil-oaiusercontent.com/a", "unapproved_host"],
      [`https://${oaiRegionalHost}.evil.example/a`, "unapproved_host"],
      [`http://${oaiRegionalHost}/a`, "scheme"],
      [`https://${oaiRegionalHost}:8443/a`, "port"],
      [`https://${oaiRegionalHost}./a`, "trailing_dot"],
      [`https://user@${oaiRegionalHost}/a`, "userinfo"],
      ["https://oaisdmntprevil.blob.core.windows.net/a", "unapproved_host"],
      ["https://evil.blob.core.windows.net/a", "unapproved_host"],
      [`https://x.${azureHost}/a`, "unapproved_host"],
      [`https://${azureHost}.evil.example/a`, "unapproved_host"],
      [`https://evil.example/${azureHost}`, "unapproved_host"],
      [`http://${azureHost}/a`, "scheme"],
      [`https://${azureHost}:8443/a`, "port"],
      [`https://${azureHost}./a`, "trailing_dot"],
      [`https://user@${azureHost}/a`, "userinfo"],
    ]) {
      expect([url, check(url)]).toMatchObject([url, { ok: false, reason }]);
    }
  });

  it("limits callers and new connections (#6646)", () => {
    expect(Number(staging.vars.MAX_NEW_PER_DAY)).toBeGreaterThan(0);
    expect(staging.vars.ACCEPT_NEW).toBe("true");
    expect(staging.ratelimits.map(({ name }) => name).sort()).toEqual([
      "CONNECTION_LIMITER",
      "LIMITER",
      "PAGE_LIMITER",
    ]);
    const ids = staging.ratelimits.map((limit) => limit.namespace_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("never carries the managed secrets", () => {
    expect(staging.vars).not.toHaveProperty("PILOT_SECRET");
    expect(staging.vars).not.toHaveProperty("PUSH_KEY");
    expect(staging.vars).not.toHaveProperty("TURNSTILE_SECRET_KEY");
  });
});

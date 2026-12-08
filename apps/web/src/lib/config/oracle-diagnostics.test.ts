import { describe, expect, it } from "vitest";
import { isOracleDiagnosticsEnabled } from "./oracle-diagnostics";

const PROD_LOCATION = {
  hostname: "codexcryptica.com",
  pathname: "/app",
  search: "",
};

const STAGING_LOCATION = {
  hostname: "staging.codexcryptica.com",
  pathname: "/app",
  search: "",
};

describe("isOracleDiagnosticsEnabled", () => {
  it("is hidden by default in production", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: PROD_LOCATION,
      }),
    ).toBe(false);
  });

  it("is shown in production when ?diagnostics=1 is present", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?diagnostics=1" },
      }),
    ).toBe(true);
  });

  it("is shown in production when ?diagnostics=true is present (case-insensitive)", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?foo=bar&diagnostics=true" },
      }),
    ).toBe(true);

    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?diagnostics=TRUE" },
      }),
    ).toBe(true);
  });

  it("remains hidden in production for non-truthy diagnostics query values", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?diagnostics=0" },
      }),
    ).toBe(false);

    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?diagnostics=false" },
      }),
    ).toBe(false);
  });

  it("is shown on staging builds and staging locations", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        isStaging: true,
        location: PROD_LOCATION,
      }),
    ).toBe(true);

    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: false,
        location: STAGING_LOCATION,
      }),
    ).toBe(true);
  });

  it("is shown on dev builds", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: false,
        isDev: true,
        isStaging: false,
        location: PROD_LOCATION,
      }),
    ).toBe(true);
  });

  it("is always hidden in Guest mode, even on staging, dev, or with ?diagnostics=1", () => {
    expect(
      isOracleDiagnosticsEnabled({
        isGuest: true,
        isDev: false,
        isStaging: true,
        location: STAGING_LOCATION,
      }),
    ).toBe(false);

    expect(
      isOracleDiagnosticsEnabled({
        isGuest: true,
        isDev: true,
        isStaging: false,
        location: PROD_LOCATION,
      }),
    ).toBe(false);

    expect(
      isOracleDiagnosticsEnabled({
        isGuest: true,
        isDev: false,
        isStaging: false,
        location: { ...PROD_LOCATION, search: "?diagnostics=1" },
      }),
    ).toBe(false);
  });
});

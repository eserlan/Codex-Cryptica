import { describe, expect, it } from "vitest";
import { formatSoloLastPlayed } from "./solo-save-display.js";
describe("solo library last played display", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  it("formats elapsed minutes, hours and calendar dates", () => {
    expect(formatSoloLastPlayed("2026-12-20T11:58:00Z", now)).toBe("2m ago");
    expect(formatSoloLastPlayed("2026-12-20T10:00:00Z", now)).toBe("2h ago");
    expect(formatSoloLastPlayed("2026-12-18T12:00:00Z", now)).toBe(
      new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(
        new Date("2026-12-18T12:00:00Z"),
      ),
    );
  });
  it("ignores invalid timestamps and clamps future timestamps", () => {
    expect(formatSoloLastPlayed("invalid", now)).toBe("");
    expect(formatSoloLastPlayed(undefined, now)).toBe("");
    expect(formatSoloLastPlayed("2026-12-21T00:00:00Z", now)).toBe("Just now");
  });
});

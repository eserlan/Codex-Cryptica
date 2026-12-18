import { describe, expect, it } from "vitest";
import {
  holderName,
  opensIsDecision,
  stage3RouteProblem,
} from "./adventure-staged-route-hints";

describe("stage3RouteProblem", () => {
  it.each([
    [
      'Crucible location "Weir Mill" relies on a single independent route; add an alternate route or second location opening "Weir Mill".',
      'The climax location "Weir Mill" has only one independent way in. Add a discovery found at a different established location, with "opens": "Weir Mill" exactly, or move the climax to a location that already has two separate ways in.',
    ],
    [
      'Location "Ferry Causeway" is a single-point-of-failure chokepoint to a Crucible location; add an alternate route bypassing "Ferry Causeway".',
      'Every way to the climax location passes through "Ferry Causeway". Add a discovery found at an established location other than "Ferry Causeway" whose "opens" is the climax location\'s exact name, or move the climax.',
    ],
    [
      '"The Floating Tower of Veyr" (location) is unreachable from the initial situation.',
      '"The Floating Tower of Veyr" has no way in from the opening situation. Add a discovery found at a location the party can reach, with "opens": "The Floating Tower of Veyr" exactly.',
    ],
  ])("rewrites %s", (finding, rewritten) => {
    expect(stage3RouteProblem(finding)).toBe(rewritten);
  });

  it.each([
    '"Sluice Ledger" (clue) is unreachable from the initial situation.',
    'Key-behind-lock softlock: "Weir Mill" requires "Sluice Ledger", which cannot be reached without entering "Weir Mill".',
    "No unlocked entry location is reachable from the initial situation.",
    "",
  ])("leaves other findings as they are: %s", (finding) => {
    expect(stage3RouteProblem(finding)).toBe(finding);
  });
});

describe("opensIsDecision", () => {
  it.each([
    ["Decision to flee through the dry culvert", true],
    ["The party's choice between the guild and the ferry folk", true],
    ["Lets the party decide whether to warn Mira Tallow", true],
    ["Whom to choose as the new warden", true],
    ["Weir Mill", false],
    ["The dry culvert under the Chosen Gate", false],
    ["Decisive evidence against Oren Pell", false],
    ["", false],
  ])("%s → %s", (opens, expected) => {
    expect(opensIsDecision(opens)).toBe(expected);
  });
});

describe("holderName", () => {
  it.each([
    ["no one; trapped behind the breach", ""],
    ["No one", ""],
    ["noone", ""],
    ["none", ""],
    ["Nobody (lost in the flood)", ""],
    ["unheld, sealed in the vault", ""],
    ["Unknown", ""],
    ["n/a", ""],
    ["-", ""],
    ["  none  ", ""],
    ["Oren Pell", "Oren Pell"],
    ["the Unknown Hand", "the Unknown Hand"],
    ["Unknown Hand", "Unknown Hand"],
    ["Nobody's Children", "Nobody's Children"],
    ["Noonward Abbey", "Noonward Abbey"],
    ["", ""],
  ])("%s → %s", (heldBy, expected) => {
    expect(holderName(heldBy)).toBe(expected);
  });
});

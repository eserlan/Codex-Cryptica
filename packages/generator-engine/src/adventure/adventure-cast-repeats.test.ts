import { describe, expect, it } from "vitest";
import {
  castRepeatProblems,
  withoutCopiedDilemmas,
} from "./adventure-cast-repeats";

// From "The Case No One Would Take" (#6242).
const CUSTODY =
  "Give Vika temporary custody of the case in exchange for her route to the controls, risking its diversion, or refuse and keep it with Nemi, forcing the party to find another way through the contested machinery.";
const ACCEPT =
  "Accept the case and activate it faithfully, risking an immediate loss of lower-stack air if the system rejects the key, or refuse it and preserve the current supply briefly at the cost of letting the purge sever the stacks.";
const CREW =
  "The lower-stack mutual-aid crews want the case delivered intact and Nemi kept alive, even if their own people must spend scarce strength helping.";
const CREW_REWORDED =
  "The mutual-aid crews want the case delivered intact and Nemi kept alive, even if their people must spend scarce strength to help.";
const SYNDICATE =
  "The syndicate wants the case for itself, believing its stored memories can be sold as identity templates.";

const cast = (
  npcs: Record<string, unknown>[],
  keyLocations: Record<string, unknown>[] = [],
) => ({ npcs, keyLocations });
const sameDilemma = (a: string, b: string) =>
  `"${a}" has the same dilemma as "${b}"; keep it on one of them and set the other's "dilemma" to ""`;
const sameAgenda = (a: string, b: string) =>
  `"${a}" has the same agenda as "${b}"; give each their own stake, even in one faction`;

describe("castRepeatProblems", () => {
  it("names a place that copies a person's dilemma", () => {
    expect(
      castRepeatProblems(
        cast(
          [
            { name: "Vika Sorn", dilemma: CUSTODY },
            { name: "Pavo Chen", dilemma: ACCEPT },
          ],
          [{ name: "Morrow Arcade", dilemma: CUSTODY }],
        ),
      ),
    ).toEqual([sameDilemma("Morrow Arcade", "Vika Sorn")]);
  });

  it("names people whose agendas are the same or reworded", () => {
    expect(
      castRepeatProblems(
        cast([
          { name: "Ilye Senn", agenda: CREW },
          { name: "Vika Sorn", agenda: SYNDICATE },
          { name: "Omi Dey", agenda: SYNDICATE },
          { name: "Pavo Chen", agenda: CREW_REWORDED },
        ]),
      ),
    ).toEqual([
      sameAgenda("Omi Dey", "Vika Sorn"),
      sameAgenda("Pavo Chen", "Ilye Senn"),
    ]);
  });

  it("matches short text only when it is the same", () => {
    const agendas = (a: string, b: string) =>
      castRepeatProblems(
        cast([
          { name: "A", agenda: a },
          { name: "B", agenda: b },
        ]),
      );
    expect(agendas("Keep the toll.", "keep the toll")).toEqual([
      sameAgenda("B", "A"),
    ]);
    expect(agendas("Keep the toll.", "Keep the ford.")).toEqual([]);
  });

  it("reads the goal when there is no agenda, and labels a nameless card", () => {
    expect(
      castRepeatProblems(cast([{ goal: SYNDICATE }, { agenda: SYNDICATE }])),
    ).toEqual([sameAgenda("npcs[1]", "npcs[0]")]);
  });

  it.each([
    [
      "different aims about the same thing",
      "Stop the grid taking residents’ loyalties, even if its shutdown gives corporations a chance to reclaim the district.",
      "Stop the grid before residents forget whom they can trust, even if shutdown exposes the district to eviction patrols.",
    ],
    ["empty text", "", ""],
    ["punctuation only", "—", "..."],
  ])("passes %s", (_label, a, b) => {
    expect(
      castRepeatProblems(
        cast([
          { name: "A", agenda: a, dilemma: a },
          { name: "B", agenda: b, dilemma: b },
        ]),
      ),
    ).toEqual([]);
  });

  it.each([{}, { npcs: null, keyLocations: "x" }, { npcs: [null, 7, []] }])(
    "survives a malformed cast: %j",
    (bad) => {
      expect(castRepeatProblems(bad)).toEqual([]);
      expect(withoutCopiedDilemmas(bad)).toBe(bad);
    },
  );
});

describe("withoutCopiedDilemmas", () => {
  it("keeps a copied dilemma on the person and leaves other cards alone", () => {
    const fixed = withoutCopiedDilemmas(
      cast(
        [
          { name: "Vika Sorn", dilemma: CUSTODY },
          { name: "Pavo Chen", dilemma: ACCEPT },
        ],
        [
          { name: "Ninth Span", dilemma: "" },
          { name: "Morrow Arcade", dilemma: CUSTODY, hazard: "A display" },
        ],
      ),
    );
    expect(fixed).toEqual(
      cast(
        [
          { name: "Vika Sorn", dilemma: CUSTODY },
          { name: "Pavo Chen", dilemma: ACCEPT },
        ],
        [
          { name: "Ninth Span", dilemma: "" },
          { name: "Morrow Arcade", dilemma: "", hazard: "A display" },
        ],
      ),
    );
  });

  it("changes nothing when every dilemma is different", () => {
    const fine = cast([
      { name: "A", dilemma: CUSTODY },
      { name: "B", dilemma: ACCEPT },
    ]);
    expect(withoutCopiedDilemmas(fine)).toBe(fine);
  });
});

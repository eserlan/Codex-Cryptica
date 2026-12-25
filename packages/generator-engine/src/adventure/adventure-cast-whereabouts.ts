/** People shown at a place other than the one they are based at (#6329). */

import { sameName, trimmedText as text } from "../adventure-name";
import { asArray, asRecord } from "../llm-response-utils";

const TITLE =
  /^(?:Brother|Captain|Commander|Doctor|Elder|Father|Guard|Keeper|King|Lady|Lord|Magistrate|Marshal|Master|Mistress|Mother|Old|Prince|Princess|Queen|Saint|Sergeant|Sheriff|Sister|Warden|Young)$/;

/**
 * What a description may call this person: the full name, and each word of it
 * that is theirs alone. Titles, words the cast also uses in lower case, and a
 * family name two people share don't say who is meant.
 */
function formsOf(name: string, everyone: string[], prose: string): string[] {
  const words = name
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 4 &&
        /^\p{Lu}/u.test(w) &&
        !TITLE.test(w) &&
        !finds(prose, w.toLowerCase()) &&
        everyone.filter((n) => n.split(/\s+/).includes(w)).length === 1,
    );
  return [name, ...words];
}

/** Whether the text has this word or name, but not as a possessive ("Rellan's banners"). */
function finds(prose: string, form: string): boolean {
  const escaped = form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}]|['’]s?(?!\\p{L}))`,
    "u",
  ).test(prose);
}

/**
 * Soft problems: a place's description shows a person whose "operatesAt" is
 * another place, so the GM reads them in two places at once. Only the
 * description counts: leverage may well mention someone who is elsewhere. The
 * entry may show whoever the cold open does, since the two have to match.
 */
export function misplacedPeopleProblems(
  cast: Record<string, unknown>,
  coldOpen = "",
): string[] {
  const places = asArray(cast.keyLocations).map(asRecord);
  const placeNames = places.map((p) => text(p.name)).filter(Boolean);
  const people = asArray(cast.npcs)
    .map(asRecord)
    .map((n) => ({ name: text(n.name), home: text(n.operatesAt) }))
    .filter(({ name, home }) => name && home);
  const everyone = asArray(cast.npcs).map((n) => text(asRecord(n).name));
  const prose = JSON.stringify(cast);
  const shows = (where: string, name: string) =>
    formsOf(name, everyone, prose).some((form) => finds(where, form));
  return places.flatMap((place, i): string[] => {
    // "Reyes Station" names a place, not the person called Reyes.
    const description = placeNames.reduce(
      (all, name) => all.replaceAll(name, ""),
      text(place.description),
    );
    return people
      .filter(
        ({ name, home }) =>
          !sameName(home, text(place.name)) &&
          shows(description, name) &&
          !(place.isEntry === true && shows(coldOpen, name)),
      )
      .map(
        ({ name, home }) =>
          `keyLocations[${i}] shows "${name}", who is based at "${home}"; leave them out of its "description"`,
      );
  });
}

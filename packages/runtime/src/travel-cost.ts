/** One of a plural unit: "watches" is a "watch", "pulses" a "pulse", "days" a "day". */
export function singularUnit(unit: string): string {
  return unit.replace(/(?<=(?:ch|sh|x|ss))es$|(?<!s)s$/, "");
}

/** "1 day", "1 watch", "3 hours", "a quarter of a bell": travel cost wording. */
export function travelCostLabel(cost: number, unit: string): string {
  const singular = singularUnit(unit);
  const article = /^(?:[aeiou]|hour)/i.test(singular) ? "an" : "a";
  if (cost === 0.25) return `a quarter of ${article} ${singular}`;
  if (cost === 0.5) return `half ${article} ${singular}`;
  if (cost === 0.75) return `three quarters of ${article} ${singular}`;
  return `${cost} ${cost === 1 ? singular : unit}`;
}

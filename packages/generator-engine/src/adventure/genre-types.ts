/**
 * Shape of one genre's adventure content.
 *
 * Every genre offered by the theme selector needs one of these. Grouping by
 * genre (rather than by table) means adding a theme is a single new file, and
 * makes it obvious at a glance when a genre is missing content.
 */
export interface AdventureGenreTables {
  /**
   * What the genre feels like, for the AI prompt. It goes into every prompt, so
   * it names no plot, person or object: those repeat in every adventure (#6227).
   */
  hint: string;
  /**
   * Story angles, one drawn per adventure (#6227). Each is a situation that any
   * archetype can use, and no two share a cause or a kind of opponent. Slots
   * like `{a troll|a ghost}` swap who and what, never the conflict that makes
   * the idea good; any mix must read well.
   */
  angles: string[];
  /** Adventure archetypes / types offered for this genre. */
  archetypes: string[];
  /** Tones offered for this genre. */
  tones: string[];
  sampleTitles: string[];
  /** Who or what triggers the initial situation. */
  incitingActors: string[];
  /** What the primary pressure / objective is about. */
  objectiveTypes: string[];
  /** Key locations central to adventures of this genre. */
  locationTypes: string[];
  /** NPC / faction roles that typically appear. */
  npcRoles: string[];
  /** Types of threats / antagonists. */
  threatTypes: string[];
  /** Clues, secrets, or discoveries to uncover. */
  discoveryTypes: string[];
  /** Complication or escalating pressure types. */
  complicationTypes: string[];
  /** What players can gain — rewards and stakes. */
  rewardTypes: string[];
  /** Possible resolution / outcome types. */
  outcomeTypes: string[];
  /** Hooks — why players engage. */
  hooks: string[];
}

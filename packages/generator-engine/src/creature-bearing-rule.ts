import {
  CREATURE_POSE_WORDS,
  CREATURE_TEMPERAMENT_CUES,
} from "@codex/adventure-artwork-engine/cues";
import { type Rng, pickRandomItems } from "./random-utils";

/**
 * How the creature carries itself. The studio draws the named temperament and
 * pose. Each creature is generated on its own, so the model cannot tell that it
 * gave the last one the same pose; the poses to choose from are drawn here.
 */
export function creatureBearingRule(random: Rng): string {
  return `The last two cues are always how it comes across to someone who meets it. First exactly one temperament that fits its public behaviour (a calm or courteous creature does not look savage), from this list: ${CREATURE_TEMPERAMENT_CUES.join(", ")}. Then one pose a still picture can show, two to five words, starting with whichever of these suits it best: ${pickRandomItems(CREATURE_POSE_WORDS, 3, random).join(", ")}; or, only if it is what the creature is known for, singing, howling, feeding, swimming, climbing or standing. Always say where, or with what, and fit its body and habitat (e.g. stalking-through-deep-snow). Never hint at secret 'lore' with either`;
}

import type { FeatureEntry } from "../schema";

export const diceRoller: FeatureEntry = {
  id: "dice-roller",
  title: "Dice Roller",
  summary:
    "Quick roll d4 to d100 on Play, or choose More dice there for the floating roller and formulas such as 2d20kh1 + 5. Phones and guests also have a header dice button. Rolls stay in Session History with a reroll button, and are shared with a VTT session's chat.",
  channel: "production",
  routes: ["/(app)/dice"],
  areas: ["other"],
  kinds: "any",
  tabs: [],
  workflows: [
    {
      id: "roll-a-formula",
      title: "Roll dice",
      steps: [
        "Open Play and choose More dice. On a phone you can also use the dice button in the header, which Guided mode hides.",
        "Click dice to build a formula, or type one such as 2d20kh1 + 5.",
        "Press ROLL. Use Reroll this formula in Session History to roll it again.",
      ],
      actionIds: ["dice-roller.open-help"],
    },
    {
      id: "roll-with-advantage",
      title: "Roll with advantage or disadvantage",
      steps: [
        "Type 2d20kh1 to keep the highest of two d20s, or 2d20kl1 to keep the lowest.",
        "Press ROLL.",
      ],
      actionIds: ["dice-roller.open-help"],
    },
  ],
  helpIds: ["dice-roller"],
  related: ["tables"],
  actions: [
    {
      id: "dice-roller.open-help",
      action: {
        type: "openHelp",
        helpId: "dice-roller",
        label: "Read: Dice Roller",
      },
    },
  ],
};

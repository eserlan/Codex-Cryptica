import type { GeneratorOutput } from "#lib/services/seo/generator-engine.js";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import { oneShotDraftScenes } from "./generator-page-drafts-one-shot-scenes";

export const oneShotDrafts: Record<
  "one-shot-adventure-generator",
  GeneratorOutput & { oneShot: OneShotAdventure }
> = {
  "one-shot-adventure-generator": {
    type: "note",
    kind: "one-shot",
    title: "Original Will: A Modern Conspiracy One-Shot",
    summary:
      "Thorrin needs the original will recovered before Daxthas can use it, and the trail runs through a small-town diner after hours.",
    content:
      "# Original Will: A Modern Conspiracy One-Shot\n\n_Modern Conspiracy · System-neutral · 3 hours · 4 players · Action_\n\n## GM Briefing\n**Premise:** Thorrin needs the original will recovered before Daxthas can use it, and the trail runs through a small-town diner after hours.\n**Hook:** Thorrin recognises the party from the news and begs them to look at a case the police closed.\n**Player objective:** Recover the original will and stop Daxthas.\n**Central truth:** Daxthas has been paying Thorrin to look away for years.\n**Why now:** the original will was moved from its usual keeping for the first time in years, and Daxthas was waiting.\n**Stakes:** Daxthas wins the election and the town's records go with them\n**Prep needed:** Read the briefing and cheat sheet (about 15 minutes) and open the NPC list.\n\n## Scenes\n_The opening is part of scene 1 and counted in its time._\n\n### 1. Act I: a small-town diner after hours (30 min, essential)\n\n_a small-town diner after hours · Thorrin, Thoron_\n\nThorrin recognises the party from the news and begs them to look at a case the police closed.\n\n> The diner's neon sign hums, half the letters dead, and the coffee has been sitting there since closing.\n\n**First decision:** Accept Thorrin's offer as it stands, or ask for more before taking the job?\n\n**Ways in:** Hired directly by Thorrin. Personally connected to the missing item or the person who lost it. Witnessed the first sign of trouble and cannot leave it alone.\n\n**Approaches:** Create a distraction and hit from another side; Use the terrain to even the odds; Strike where the enemy is stretched thin.\n\n**Clues**\n- **Who is behind it:** Evidence that Daxthas is behind it. _(Charge in and take control)_\n- **What really happened:** The truth: Daxthas has been paying Thorrin to look away for years. _(Strike where the enemy is stretched thin)_\n- **How to stop Daxthas:** A way to stop Daxthas: Daxthas's alibi depends on a witness who has started to doubt it. _(Strike where the enemy is stretched thin)_\n\n**Challenge (combat):** A tough fight against Daxthas's people. Victory should cost something other than hit points.\n\n**Ways onward**\n- **Act II: the county records office:** risks The direct way keeps to the main paths, where Daxthas's watchers are most likely to see the party; finds Reaches the county records office with the trail still warm.\n- **Act II: the harbour warehouse:** risks The detour takes the party off the trail while Daxthas's plan keeps moving; finds Something useful at the harbour warehouse: a shortcut, an ally or a clue the main road lacks.\n\n### 2. Act II: the county records office (30 min, optional)\n\n_the county records office · Thoron, Daxthas_\n\nDaxthas sends a lawyer, a donation and a polite warning, in that order.\n\n**Approaches:** Pick off the leaders and let the rest break; Use the terrain to even the odds; Strike where the enemy is stretched thin.\n\n**Clues**\n- **Who is behind it:** Evidence that Daxthas is behind it. _(Use the terrain to even the odds)_\n- **How to stop Daxthas:** A way to stop Daxthas: Daxthas's alibi depends on a witness who has started to doubt it. _(Create a distraction and hit from another side)_\n\n**Challenge (hazard):** A chase or collapsing set piece where each choice has a price.\n\n**Leads to:** Act II: the harbour warehouse\n\n### 3. Act II: the harbour warehouse (35 min, essential)\n\n_the harbour warehouse · Thoron, Daxthas_\n\nA well-meaning local calls the authorities, and time just got shorter.\n\n**Approaches:** Strike where the enemy is stretched thin; Create a distraction and hit from another side; Pick off the leaders and let the rest break.\n\n**Clues**\n- **What really happened:** The truth: Daxthas has been paying Thorrin to look away for years. _(Use the terrain to even the odds)_\n\n**Challenge (combat):** An ambush at the harbour warehouse. The party must protect someone or something while they fight.\n\n**The turn:** The party holds off the ambush and looks at what it was guarding, or asks Thoron who else knew about the warehouse. Thorrin did. The papers kept with the original will show every payment, so whatever ruins Daxthas ruins Thorrin too.\n\n**After the turn:** The party must decide whether it still works for Thorrin. At the country club, Daxthas offers to burn those papers if the party walks away.\n\n**Leads to:** Act III: the country club\n\n### 4. Act III: the country club (65 min, essential)\n\n_the country club · Daxthas, Thorrin_\n\nThe party reaches the country club, where Daxthas is at the benefit dinner, with the original will and a good excuse.\n\n**Approaches:** Use the terrain to even the odds; Charge in and take control; Pick off the leaders and let the rest break.\n\n**Challenge (hazard):** Stop Daxthas in a running fight across a place that is coming apart, with the original will at stake.\n\n## The Finale\nDaxthas is stopped at the country club by putting the three vital clues to use.\n\n**It turns on:** Who is behind it (Act I: a small-town diner after hours; Act II: the county records office); What really happened (Act II: the harbour warehouse; Act I: a small-town diner after hours); How to stop Daxthas (Act I: a small-town diner after hours; Act II: the county records office).\n_The full procedure is in the GM cheat sheet._\n\n## NPCs\n### Daxthas — respected local benefactor (antagonist)\n- **Why:** Was cast out by the very people the original will protects, and has been planning this since.\n- **Goal:** Sees the original will as the price of keeping their people safe, whatever it costs others.\n- **Knows:** Knows the party's patron is lying to them, and will say so at the worst moment.\n- **Reacts:** Tests the party with a small cruelty to see what they will put up with.\n- **When opposed:** Never fights alone. Sends others first, watches how the party fights, then strikes at whoever seems to lead them. Withdraws rather than dies.\n- **Would stop if:** Offered a public apology and a place among those who cast them out.\n- **Roleplay:** Fidgets with something small and loses their train of thought when pressed.\n\n### Thorrin — retired detective\n- **Goal:** Needs the original will back before anyone learns it was ever lost.\n- **Knows:** Knows Daxthas by another name, from years ago.\n- **Reacts:** Grateful and generous, until the party starts asking about the past.\n- **Roleplay:** Keeps checking the door, the window or the time.\n\n### Thoron — neighbour who keeps notes\n- **Goal:** Wants the party to protect someone they love.\n- **Knows:** Knows a way into the place that nobody else remembers.\n- **Reacts:** Lies to protect themselves, then tells the truth if the party catches the lie gently.\n- **Roleplay:** Uses the party's names a little too often.\n\n## Endings\n- **The Truth Out** — The party gathers the vital clues and defeats or exposes the antagonist. The original will is recovered, and the papers show what both Daxthas and Thorrin did. _(Does the party stop Daxthas before the clock runs out? Yes · Does the party refuse Daxthas's offer and let the papers name Thorrin too? Yes)_\n- **A Costly Bargain** — The party accepts Daxthas's offer, or lets the papers burn. Daxthas walks away, Thorrin's part stays hidden, and either can use it against the party later. _(Does the party stop Daxthas before the clock runs out? Yes · Does the party refuse Daxthas's offer and let the papers name Thorrin too? No)_\n- **Too Late** — Time runs out before the party reaches the climax. Daxthas finishes the plan, and the next adventure begins with the fallout. _(Does the party stop Daxthas before the clock runs out? No)_\n\n**Epilogue hook:** Someone else has been asking about the original will.\n\n## Time Budget\n- Act I: a small-town diner after hours: 30 min (essential)\n- Act II: the county records office: 30 min (optional)\n- Act II: the harbour warehouse: 35 min (essential)\n- Act III: the country club: 65 min (essential)\n- Buffer: 20 min\n- **Total: 180 min**\n- Essential scenes alone: 130 min plus buffer\n\n_Times are planning guidance, not a promise about how your table will pace._\n",
    lore: "# Original Will: A Modern Conspiracy One-Shot — GM Cheat Sheet\n\n**Truth:** Daxthas has been paying Thorrin to look away for years.\n**Why now:** the original will was moved from its usual keeping for the first time in years, and Daxthas was waiting.\n**Stakes:** Daxthas wins the election and the town's records go with them\n**Session:** 3 hours, 20 min buffer; essential scenes alone run 130 min\n\n## Timeline\n1. Act I: a small-town diner after hours — 30 min → Act II: the county records office; Act II: the harbour warehouse\n2. Act II: the county records office — 30 min (optional) → Act II: the harbour warehouse\n3. Act II: the harbour warehouse — 35 min → Act III: the country club\n4. Act III: the country club — 65 min → The end\n\n\n## Where Everyone Is\n1. **Act I: a small-town diner after hours:** Thorrin (free, a small-town diner after hours); Thoron (free, a small-town diner after hours); the original will (here, a small-town diner after hours)\n2. **Act II: the county records office:** Daxthas (hiding, the county records office); Thoron (free, the county records office); the original will (here, a small-town diner after hours)\n3. **Act II: the harbour warehouse:** Daxthas (hiding, the harbour warehouse); Thoron (free, the harbour warehouse); the original will (here, a small-town diner after hours)\n4. **Act III: the country club:** Thorrin (free, the country club); Daxthas (hostile, the country club); the original will (here, the country club; Daxthas's people carry it there)\n\n## Running Each Scene\n**1. Act I: a small-town diner after hours** (30 min, essential)\n- Success: The party wins when the opposition breaks, flees or is pinned down. Most foes give up when half of them are down or their leader falls.\n- Opposition: Daxthas's people: one per player plus a leader. They fight in pairs, fall back to cover when hurt, and the leader runs at half strength. Halfway through, conditions change: reinforcements arrive, a fire spreads or the floor gives way.\n- Other approaches: Talking: an offer of safe passage ends the fight if the party has already shown it can win. Stealth or tricks: getting past without a fight counts as success, but leaves the enemy behind them.\n- If they fail: The party still gets the lead, but it costs them: time, a favour, or Daxthas learns they are coming.\n- Short on time: Run it as one decisive beat in about 15 minutes: one question, one choice, then move on.\n\n**2. Act II: the county records office** (30 min, optional)\n- Success: The party succeeds when everyone is through or out of danger; a good plan means only one person has to risk it.\n- Opposition: The place itself. It gets worse every round the party lingers, and halfway through the safe route closes, forcing a riskier one. Daxthas's people take any chance to make it worse.\n- Other approaches: Waiting it out: the hazard passes, but the clock advances. Magic or gear: protects one person fully, or everyone partly.\n- If they fail: The party still gets the lead, but it costs them: time, a favour, or Daxthas learns they are coming.\n- Short on time: Run it as one decisive beat in about 15 minutes: one question, one choice, then move on.\n- Skip: Skip it entirely. Anything the party would have learned here is also found in Act I: a small-town diner after hours.\n\n**3. Act II: the harbour warehouse** (35 min, essential)\n- Success: The party wins when the opposition breaks, flees or is pinned down. Most foes give up when half of them are down or their leader falls.\n- Opposition: Daxthas's people: one per player plus a leader. They fight in pairs, fall back to cover when hurt, and the leader runs at half strength. Halfway through, conditions change: reinforcements arrive, a fire spreads or the floor gives way.\n- Other approaches: Talking: an offer of safe passage ends the fight if the party has already shown it can win. Stealth or tricks: getting past without a fight counts as success, but leaves the enemy behind them.\n- If they fail: The party still gets the lead, but it costs them: time, a favour, or Daxthas learns they are coming.\n- Short on time: Run it as one decisive beat in about 20 minutes: one question, one choice, then move on.\n\n**4. Act III: the country club** (65 min, essential)\n- Success: The party wins by doing the steps in How the Finale Works, or by any other way through listed there.\n- Opposition: Daxthas and their closest guards. Daxthas fights from behind others and uses the place against the party; when cornered, they offer a deal. Midway through, the original will or the place itself becomes unstable and someone has to deal with it.\n- Other approaches: Waiting it out: the hazard passes, but the clock advances. Magic or gear: protects one person fully, or everyone partly.\n- If they fail: The party does not lose; Daxthas gets part of what they want, and the party chooses which loss to accept before the ending.\n- Short on time: Run it as one decisive beat in about 35 minutes: one question, one choice, then move on.\n\n## The Turn\n- Set off by: The party holds off the ambush and looks at what it was guarding, or asks Thoron who else knew about the warehouse. _(Act II: the harbour warehouse)_\n- What changes: Thorrin did. The papers kept with the original will show every payment, so whatever ruins Daxthas ruins Thorrin too.\n- Afterwards: The party must decide whether it still works for Thorrin. At the country club, Daxthas offers to burn those papers if the party walks away.\n- The finale asks: Does the party refuse Daxthas's offer and let the papers name Thorrin too?\n\n## Daxthas\n- Goal: Sees the original will as the price of keeping their people safe, whatever it costs others.\n- When opposed: Never fights alone. Sends others first, watches how the party fights, then strikes at whoever seems to lead them. Withdraws rather than dies.\n- Would stop if: Offered a public apology and a place among those who cast them out.\n\n## Vital Clues\n- Who is behind it — Act I: a small-town diner after hours / Act II: the county records office\n- What really happened — Act II: the harbour warehouse / Act I: a small-town diner after hours\n- How to stop Daxthas — Act I: a small-town diner after hours / Act II: the county records office\n\n## How the Finale Works\n**Needs**\n- **Who is behind it:** Evidence that Daxthas is behind it. _(found in Act I: a small-town diner after hours; Act II: the county records office)_\n- **What really happened:** The truth: Daxthas has been paying Thorrin to look away for years. _(found in Act II: the harbour warehouse; Act I: a small-town diner after hours)_\n- **How to stop Daxthas:** A way to stop Daxthas: Daxthas's alibi depends on a witness who has started to doubt it. _(found in Act I: a small-town diner after hours; Act II: the county records office)_\n\n**Steps**\n1. Reach the country club before the clock runs out.\n2. Show Daxthas the evidence, or show it to whoever they need on their side.\n3. Use the weakness: Daxthas's alibi depends on a witness who has started to doubt it.\n4. Decide what happens to the original will.\n\n**Other ways through**\n- Bargain: Daxthas stands down if they get part of what they want. This leads to A Costly Bargain.\n- Expose them: bringing Thorrin or the witness to testify works without the weakness, but takes longer.\n\n**If they get it wrong**\n- Wrong accusation: Daxthas gets a free move and the clock advances one step.\n- Using the weakness without the evidence: it works, but the party is blamed for what happened.\n_Players succeed by showing the right intent; they never have to recite exact words._\n\n## Daxthas's Plan\n**Advances when:** It advances at the end of each essential scene after the opening, and when the party reaches the finale, whatever the party does. Failing a challenge or resting also advances it; forcing a risky shortcut adds a complication instead.\n1. _First step:_ Daxthas learns the party is involved and sends a warning.\n2. _Step 2:_ Daxthas moves the original will; the next scene starts with the trail colder.\n3. _One step left:_ The plan is nearly done; Daxthas is ready for the finale.\n4. _Last step:_ The plan completes. Go to the Too Late ending, or run the finale as a last stand.\n**Point of no return:** Daxthas's plan completes. Until this step, everything can still be undone.\n**Slowing it:** Turning Daxthas's allies, or getting ahead of them in a scene, takes one step back.\n\n## Threads to Pay Off\n- Thorrin recognises the party from the news and begs them to look at a case the police closed. → the original will is recovered, bargained away or lost in the finale, and Thorrin reacts to which. _(Act III: the country club)_\n- Thoron saw something that points toward Daxthas. → Thoron can testify at the finale, which opens the \"expose them\" way through. _(Act II: the county records office; Act II: the harbour warehouse)_\n\n## Questions Players Will Ask\n- **Why now?** the original will was moved from its usual keeping for the first time in years, and Daxthas was waiting.\n- **Why us?** Thorrin can't be seen acting openly, and the party has no ties to Daxthas.\n- **Why doesn't Thorrin deal with it?** Thorrin has something to hide about the original will and would rather strangers did the digging.\n\n## Endings\n- **The Truth Out:** The party gathers the vital clues and defeats or exposes the antagonist. _(Does the party stop Daxthas before the clock runs out? Yes · Does the party refuse Daxthas's offer and let the papers name Thorrin too? Yes)_\n- **A Costly Bargain:** The party accepts Daxthas's offer, or lets the papers burn. _(Does the party stop Daxthas before the clock runs out? Yes · Does the party refuse Daxthas's offer and let the papers name Thorrin too? No)_\n- **Too Late:** Time runs out before the party reaches the climax. _(Does the party stop Daxthas before the clock runs out? No)_\n\n## Running Late\n- Skip Act II: the county records office (saves 30 minutes).\n- Cut every remaining middle scene to one beat and head for the finale.\n- Hand the party the clue they are missing, then go straight to the climax.\n- Resolve the climax with one decisive choice and narrate the ending in five minutes.\n\n**Safe to cut:** Act II: the county records office (30 min)\n",
    labels: ["one-shot", "adventure", "one-shot-generator", "imported-draft"],
    status: "active",
    oneShot: {
      version: 1,
      title: "Original Will: A Modern Conspiracy One-Shot",
      genre: "Modern Conspiracy",
      system: "System-neutral",
      emphasis: "Action",
      structure: "Three-act",
      durationMinutes: 180,
      partySize: 4,
      briefing: {
        premise:
          "Thorrin needs the original will recovered before Daxthas can use it, and the trail runs through a small-town diner after hours.",
        hook: "Thorrin recognises the party from the news and begs them to look at a case the police closed.",
        objective: "Recover the original will and stop Daxthas.",
        secret: "Daxthas has been paying Thorrin to look away for years.",
        trigger:
          "the original will was moved from its usual keeping for the first time in years, and Daxthas was waiting.",
        stakes: "Daxthas wins the election and the town's records go with them",
        prep: "Read the briefing and cheat sheet (about 15 minutes) and open the NPC list.",
        questions: [
          {
            question: "Why now?",
            answer:
              "the original will was moved from its usual keeping for the first time in years, and Daxthas was waiting.",
          },
          {
            question: "Why us?",
            answer:
              "Thorrin can't be seen acting openly, and the party has no ties to Daxthas.",
          },
          {
            question: "Why doesn't Thorrin deal with it?",
            answer:
              "Thorrin has something to hide about the original will and would rather strangers did the digging.",
          },
        ],
      },
      opening: {
        situation:
          "Thorrin recognises the party from the news and begs them to look at a case the police closed.",
        readAloud:
          "The diner's neon sign hums, half the letters dead, and the coffee has been sitting there since closing.",
        firstDecision:
          "Accept Thorrin's offer as it stands, or ask for more before taking the job?",
        involvement: [
          "Hired directly by Thorrin.",
          "Personally connected to the missing item or the person who lost it.",
          "Witnessed the first sign of trouble and cannot leave it alone.",
        ],
      },
      scenes: oneShotDraftScenes,
      npcs: [
        {
          id: "npc-1",
          name: "Thorrin",
          role: "retired detective",
          motivation:
            "Needs the original will back before anyone learns it was ever lost.",
          knows: "Knows Daxthas by another name, from years ago.",
          reaction:
            "Grateful and generous, until the party starts asking about the past.",
          cues: "Keeps checking the door, the window or the time.",
        },
        {
          id: "npc-2",
          name: "Daxthas",
          role: "respected local benefactor",
          motivation:
            "Sees the original will as the price of keeping their people safe, whatever it costs others.",
          knows:
            "Knows the party's patron is lying to them, and will say so at the worst moment.",
          reaction:
            "Tests the party with a small cruelty to see what they will put up with.",
          backstory:
            "Was cast out by the very people the original will protects, and has been planning this since.",
          tactics:
            "Never fights alone. Sends others first, watches how the party fights, then strikes at whoever seems to lead them. Withdraws rather than dies.",
          stopIf:
            "Offered a public apology and a place among those who cast them out.",
          cues: "Fidgets with something small and loses their train of thought when pressed.",
        },
        {
          id: "npc-3",
          name: "Thoron",
          role: "neighbour who keeps notes",
          motivation: "Wants the party to protect someone they love.",
          knows: "Knows a way into the place that nobody else remembers.",
          reaction:
            "Lies to protect themselves, then tells the truth if the party catches the lie gently.",
          cues: "Uses the party's names a little too often.",
        },
      ],
      clues: [
        {
          id: "clue-1",
          label: "Who is behind it",
          text: "Evidence that Daxthas is behind it.",
          essential: true,
          routes: [
            {
              sceneId: "scene-1",
              method: "Charge in and take control",
            },
            {
              sceneId: "scene-2",
              method: "Use the terrain to even the odds",
            },
          ],
        },
        {
          id: "clue-2",
          label: "What really happened",
          text: "The truth: Daxthas has been paying Thorrin to look away for years.",
          essential: true,
          routes: [
            {
              sceneId: "scene-3",
              method: "Use the terrain to even the odds",
            },
            {
              sceneId: "scene-1",
              method: "Strike where the enemy is stretched thin",
            },
          ],
        },
        {
          id: "clue-3",
          label: "How to stop Daxthas",
          text: "A way to stop Daxthas: Daxthas's alibi depends on a witness who has started to doubt it.",
          essential: true,
          routes: [
            {
              sceneId: "scene-1",
              method: "Strike where the enemy is stretched thin",
            },
            {
              sceneId: "scene-2",
              method: "Create a distraction and hit from another side",
            },
          ],
        },
      ],
      antagonistId: "npc-2",
      turn: {
        sceneId: "scene-3",
        trigger:
          "The party holds off the ambush and looks at what it was guarding, or asks Thoron who else knew about the warehouse.",
        change:
          "Thorrin did. The papers kept with the original will show every payment, so whatever ruins Daxthas ruins Thorrin too.",
        after:
          "The party must decide whether it still works for Thorrin. At the country club, Daxthas offers to burn those papers if the party walks away.",
      },
      threads: [
        {
          kind: "history",
          setup:
            "Thorrin recognises the party from the news and begs them to look at a case the police closed.",
          payoff:
            "the original will is recovered, bargained away or lost in the finale, and Thorrin reacts to which.",
          sceneIds: ["scene-4"],
        },
        {
          about: "npc-3",
          kind: "promise",
          setup: "Thoron saw something that points toward Daxthas.",
          payoff:
            'Thoron can testify at the finale, which opens the "expose them" way through.',
          sceneIds: ["scene-2", "scene-3"],
        },
      ],
      decisions: [
        {
          id: "stopped",
          question: "Does the party stop Daxthas before the clock runs out?",
          introducedIn: "scene-1",
        },
        {
          id: "clean",
          question:
            "Does the party refuse Daxthas's offer and let the papers name Thorrin too?",
          introducedIn: "scene-3",
          fromTurn: true,
        },
      ],
      endings: [
        {
          id: "end-1",
          title: "The Truth Out",
          requires: {
            stopped: true,
            clean: true,
          },
          condition:
            "The party gathers the vital clues and defeats or exposes the antagonist.",
          consequence:
            "The original will is recovered, and the papers show what both Daxthas and Thorrin did.",
        },
        {
          id: "end-2",
          title: "A Costly Bargain",
          requires: {
            stopped: true,
            clean: false,
          },
          condition:
            "The party accepts Daxthas's offer, or lets the papers burn.",
          consequence:
            "Daxthas walks away, Thorrin's part stays hidden, and either can use it against the party later.",
        },
        {
          id: "end-3",
          title: "Too Late",
          requires: {
            stopped: false,
          },
          condition: "Time runs out before the party reaches the climax.",
          consequence:
            "Daxthas finishes the plan, and the next adventure begins with the fallout.",
        },
      ],
      solution: {
        summary:
          "Daxthas is stopped at the country club by putting the three vital clues to use.",
        requirements: [
          {
            kind: "clue",
            what: "Who is behind it",
            detail: "Evidence that Daxthas is behind it.",
            sceneIds: ["scene-1", "scene-2"],
          },
          {
            kind: "clue",
            what: "What really happened",
            detail:
              "The truth: Daxthas has been paying Thorrin to look away for years.",
            sceneIds: ["scene-3", "scene-1"],
          },
          {
            kind: "clue",
            what: "How to stop Daxthas",
            detail:
              "A way to stop Daxthas: Daxthas's alibi depends on a witness who has started to doubt it.",
            sceneIds: ["scene-1", "scene-2"],
          },
        ],
        steps: [
          "Reach the country club before the clock runs out.",
          "Show Daxthas the evidence, or show it to whoever they need on their side.",
          "Use the weakness: Daxthas's alibi depends on a witness who has started to doubt it.",
          "Decide what happens to the original will.",
        ],
        alternatives: [
          "Bargain: Daxthas stands down if they get part of what they want. This leads to A Costly Bargain.",
          "Expose them: bringing Thorrin or the witness to testify works without the weakness, but takes longer.",
        ],
        mistakes: [
          "Wrong accusation: Daxthas gets a free move and the clock advances one step.",
          "Using the weakness without the evidence: it works, but the party is blamed for what happened.",
        ],
      },
      clock: {
        name: "Daxthas's Plan",
        advances:
          "It advances at the end of each essential scene after the opening, and when the party reaches the finale, whatever the party does. Failing a challenge or resting also advances it; forcing a risky shortcut adds a complication instead.",
        schedule: ["scene-end-after-opening", "finale-start"],
        pushes:
          "Failing a challenge or resting also advances it; forcing a risky shortcut adds a complication instead.",
        ticks: [
          {
            trigger: "First step",
            effect: "Daxthas learns the party is involved and sends a warning.",
          },
          {
            trigger: "Step 2",
            effect:
              "Daxthas moves the original will; the next scene starts with the trail colder.",
          },
          {
            trigger: "One step left",
            effect: "The plan is nearly done; Daxthas is ready for the finale.",
          },
          {
            trigger: "Last step",
            effect:
              "The plan completes. Go to the Too Late ending, or run the finale as a last stand.",
          },
        ],
        slow: "Turning Daxthas's allies, or getting ahead of them in a scene, takes one step back.",
        deadline:
          "Daxthas's plan completes. Until this step, everything can still be undone.",
      },
      epilogueHook: "Someone else has been asking about the original will.",
      timeBudget: {
        bufferMinutes: 20,
        runningLate: [
          "Skip Act II: the county records office (saves 30 minutes).",
          "Cut every remaining middle scene to one beat and head for the finale.",
          "Hand the party the clue they are missing, then go straight to the climax.",
          "Resolve the climax with one decisive choice and narrate the ending in five minutes.",
        ],
      },
    },
  },
};

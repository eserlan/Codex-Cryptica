import { describe, expect, it } from "vitest";
import {
  getGeneratorDocumentLayout,
  routeTableCardSecretHandoff,
} from "./generator-document-layout";

describe("getGeneratorDocumentLayout", () => {
  it("routes indented Table Card secret bullets out of content", () => {
    const secret = "The captain sank the relief ship.";
    const routed = routeTableCardSecretHandoff(
      `### Observance\n  - **Knowledge & Secrets**: ${secret}`,
      "### GM Reference",
      true,
    );

    expect(routed.content).not.toContain(secret);
    expect(routed.lore).toContain(secret);
  });

  it("keeps peer public bullets outside a Table Card secret block", () => {
    const secret = "The hidden history.";
    const publicDetail = "Traditions: ring the bells";
    const routed = routeTableCardSecretHandoff(
      `### Observance\n- **Knowledge & Secrets**: ${secret}\n  - **Evidence**: a sealed ledger\n- ${publicDetail}`,
      "",
      true,
    );

    expect(routed.content).toContain(publicDetail);
    expect(routed.content).not.toContain(secret);
    expect(routed.lore).toContain(secret);
    expect(routed.lore).toContain("**Evidence**: a sealed ledger");
  });

  it.each([
    ["```text", "~~~", "```"],
    ["~~~md", "```", "~~~~"],
    ["````md", "```", "````"],
  ])(
    "preserves an entire fenced secret (%s)",
    (openFence, innerFence, closeFence) => {
      const secret = [
        "- **Knowledge & Secrets**: The hidden history.",
        openFence,
        "- Witness: the prince is alive.",
        "### Concealed evidence",
        innerFence,
        "- Ledger: the heir is missing.",
        closeFence,
        "The watch is compromised.",
      ].join("\n");
      const routed = routeTableCardSecretHandoff(
        `### Observance\n${secret}\n- Public tradition: Bells.\n\n### Next observance\nPublic feast.`,
        "",
        true,
      );
      expect(routed.content).toBe(
        "### Observance\n- Public tradition: Bells.\n\n### Next observance\nPublic feast.",
      );
      expect(routed.lore).toContain(secret);
    },
  );

  it("fails closed for an unterminated fence in a labelled secret", () => {
    const secret =
      "- **Knowledge & Secrets**: Hidden history.\n```text\n- The secret continues.\n### Not a public section\nStill secret.";
    const routed = routeTableCardSecretHandoff(
      `### Observance\n${secret}`,
      "",
      true,
    );
    expect(routed.content).toBe("### Observance");
    expect(routed.lore).toContain(secret);
  });

  it("preserves public fenced examples without interpreting literal secret markers", () => {
    const publicExample =
      "### Public example\n```md\n- **Knowledge & Secrets**: Example label.\n### Sample heading\n```\n- Public tradition: Bells.";
    const routed = routeTableCardSecretHandoff(publicExample, "", true);
    expect(routed.content).toBe(publicExample);
    expect(routed.lore).toBe("");
  });

  it("routes headingless secret content without dropping public details", () => {
    const routed = routeTableCardSecretHandoff(
      "- **Knowledge & Secrets**: Hidden history.\n- Public tradition: Bells.",
      "",
      true,
    );
    expect(routed.content).toBe("- Public tradition: Bells.");
    expect(routed.lore).toContain("Hidden history.");
  });

  it("appends a moved secret when lore only mentions its label inline", () => {
    const secret = "The inscription names the missing heir.";
    const routed = routeTableCardSecretHandoff(
      `### Observance\n- **Knowledge & Secrets**: ${secret}`,
      "### GM Reference\nThe inscription uses - **Knowledge & Secrets** as a label.",
      true,
    );

    expect(routed.content).not.toContain(secret);
    expect(routed.lore).toContain(secret);
  });

  it("keeps Table Card knowledge and secrets out of player-visible content", () => {
    const secret = "The ledger is a forgery; she conceals the stolen signet.";
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Elowen Ashford",
      content: `### The Six Elements\n- **Immediate Want**: Retrieve a sealed ledger.\n- **Knowledge & Secrets**: ${secret}\n\n### Table Delivery\nIntroduce her through her mannerism.`,
      lore: `### At a Glance\n- **Role**: Rogue\n- **Knowledge & Secrets**: ${secret}`,
      labels: ["table-card", "npc-generator", "rpg-character"],
      status: "active",
    });

    expect(layout.content).not.toContain(secret);
    expect(layout.content).not.toContain("Knowledge & Secrets");
    expect(layout.lore).toContain(secret);
  });

  it("retains Table Card secrets in lore when they are absent from the source lore", () => {
    const secret = "The ledger is a forgery; she conceals the stolen signet.";
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Elowen Ashford",
      content: `### The Six Elements\n- **Knowledge & Secrets**: ${secret}`,
      lore: "### At a Glance\n- **Role**: Rogue",
      labels: ["table-card", "npc-generator", "rpg-character"],
      status: "active",
    });

    expect(layout.content).not.toContain(secret);
    expect(layout.lore).toContain("### GM-Only Secrets");
    expect(layout.lore).toContain(secret);
  });

  it("moves continued Table Card secrets without consuming the next public cue or section", () => {
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Guard",
      labels: ["table-card"],
      content:
        "### The Six Elements\n- **Knowledge & Secrets**: A witness lied.\n  They have a second ledger.\n  - **Proof**: a seal.\n- **Sensory Tag**: Wet wool.\n\n### Table Delivery\nTalk at the gate.",
      lore: "### At a Glance\n- **Role**: Guard",
      status: "active",
    });
    expect(layout.content).toContain("Wet wool");
    expect(layout.content).toContain("Talk at the gate");
    for (const secret of ["A witness lied", "second ledger", "a seal"]) {
      expect(layout.content).not.toContain(secret);
      expect(layout.lore).toContain(secret);
    }
  });

  it("keeps Table Card secrets private when lore uses an unexpected heading", () => {
    const secret = "The ledger is a forgery; she conceals the stolen signet.";
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Elowen Ashford",
      content: "### The Six Elements\n- **Immediate Want**: Retrieve a ledger.",
      lore: `### Unexpected AI Heading\n- **Knowledge & Secrets**: ${secret}`,
      labels: ["table-card", "npc-generator", "rpg-character"],
      status: "active",
    });

    expect(layout.content).not.toContain(secret);
    expect(layout.lore).toContain(secret);
    expect(layout.lore).toContain("### GM-Only Secrets");
  });

  it("splits world narrative from GM reference without duplicating either column", () => {
    const layout = getGeneratorDocumentLayout({
      type: "location",
      title: "Meridian",
      content: "",
      lore: `## World Profile
Meridian is a storm-wrapped colony world.

## Environment
The habitable belt shifts with the season.

## History
A failed weather engine still controls the storms.

## Current Conflicts
A mining guild is hiding who reactivated it.

## Mysteries
The weather engine may be receiving off-world commands.

## Adventure Hooks
- Find the lost weather-engine controls.`,
      labels: ["world", "hard-sci-fi"],
      status: "active",
    });

    expect(layout.content).toContain("## World Profile");
    expect(layout.content).toContain("## Environment");
    expect(layout.content).not.toContain("## History");
    expect(layout.lore).toContain("## History");
    expect(layout.lore).toContain("## Current Conflicts");
    expect(layout.lore).toContain("## Mysteries");
    expect(layout.lore).toContain("## Adventure Hooks");
    expect(layout.lore).not.toContain("## World Profile");
  });

  it("moves vampire clan prose sections into the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "House Vey",
      content: "### Overview\nThe clan rules from the shadows.",
      lore: `### GM Reference Information
- **Faction Type**: Vampire Clan

### Dark Agenda
Turn the bishop into a thrall.

### Internal Conflict
The younger brood want open war.

### Notable NPCs
- **Sire Morcant**: Old monster with brittle patience.

### Rival Faction
The Black Thurible hunts them.

### Adventure Hook
The clan needs a relic recovered before dawn.`,
      labels: ["rpg-faction", "vampire-clan", "imported-draft"],
      status: "active",
    });

    // All prose sections move into the main document
    expect(layout.content).toContain("### Overview");
    expect(layout.content).toContain("### Dark Agenda");
    expect(layout.content).toContain("### Internal Conflict");
    expect(layout.content).toContain("### Notable NPCs");
    expect(layout.content).toContain("### Rival Faction");
    expect(layout.content).toContain("### Adventure Hook");
    // Rail contains only the compact stat block
    expect(layout.lore).toContain("### GM Reference Information");
    expect(layout.lore).not.toContain("### Dark Agenda");
    expect(layout.lore).not.toContain("### Internal Conflict");
    expect(layout.lore).not.toContain("### Notable NPCs");
    expect(layout.lore).not.toContain("### Rival Faction");
    expect(layout.lore).not.toContain("### Adventure Hook");
  });

  it("moves faction narrative prose into the main document, keeps compact bullets in the rail", () => {
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "The Argent Loom",
      content: "### What they control\nThe canal gates.",
      lore: `### At a Glance
- **Base**: The old mint
- **Resource**: Canal tolls
- **Secret**: The founding charter is forged.
- **Immediate Hook**: A loom has started weaving on its own.

### Notable NPCs
- **Guildmistress Hale**: Counts every favour twice.

### Internal Conflict
The dockside cells want to stop paying tribute to the founding families, and the founders know it.

### Rival Faction
- **The Black Ledger**: Undercuts their toll contracts.`,
      labels: ["rpg-faction", "faction-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("### What they control");
    expect(layout.content).toContain("### Internal Conflict");
    expect(layout.content).toContain("### Secrets & Hooks");
    expect(layout.content).toContain("**Secret**: The founding charter");
    expect(layout.content).toContain("**Immediate Hook**: A loom has started");
    expect(layout.lore).toContain("### At a Glance");
    expect(layout.lore).toContain("**Base**");
    expect(layout.lore).toContain("### Notable NPCs");
    expect(layout.lore).toContain("### Rival Faction");
    expect(layout.lore).not.toContain("### Internal Conflict");
    expect(layout.lore).not.toContain("**Secret**");
    expect(layout.lore).not.toContain("**Immediate Hook**");
  });

  it("keeps unrecognised puzzle lore headings private as well as the standard solution and hints", () => {
    const data = {
      type: "note",
      title: "The gate",
      content: "## Player-Facing Setup\nA closed door.",
      lore: "### GM-Only Solution\nThe key is in the basin.\n\n### Additional answer\nThe basin moves.\n\n### Escalating Hints\nListen for the drain.",
      labels: ["puzzle-generator"],
      status: "draft",
    } as const;
    const layout = getGeneratorDocumentLayout({
      ...data,
      labels: [...data.labels],
    });
    expect(layout.content).toBe(data.content);
    expect(layout.lore).toContain("The basin moves.");
    expect(layout.lore).toContain("The key is in the basin.");
  });

  it("moves quest twist, reward, and complication into the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "event",
      title: "The Bell Below",
      content: "### The Hook\nA drowned bell rings at low tide.",
      lore: `### Core Fields
- **Setting**: The flooded chapel of Saint Aldric
- **Threat**: The tide cult

### Complication
The bell only rings when someone in the party is lying.

### Key NPC
- **Verger Ottoline**: Knows which lie started it.

### The Twist
The bell is a binding, and the party's patron forged it.

### Reward
The chapel reliquary, and leverage over the patron.`,
      labels: ["rpg-quest", "quest-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("### Complication");
    expect(layout.content).toContain("### The Twist");
    expect(layout.content).toContain("### Reward");
    expect(layout.lore).toContain("### Core Fields");
    expect(layout.lore).toContain("### Key NPC");
    expect(layout.lore).not.toContain("### The Twist");
    expect(layout.lore).not.toContain("### Reward");
  });

  it("keeps only compact puzzle reference in the rail", () => {
    const layout = getGeneratorDocumentLayout({
      type: "note",
      title: "The Ember Choir",
      content:
        "## Player-Facing Setup\nThree braziers block the vault.\n\n## Clues\n- The frescoes show the colours in order.",
      lore: "### At a Glance\n- **Complexity:** Moderate\n\n### GM-Only Solution\nThe sequence opens the vault.\n\n### Character Spotlight Opportunities\nObservation and force both help.\n\n### Alternate Solutions\nBreak a brazier at a cost.\n\n### Failure & Escalation\nThe guardian wakes.\n\n### Escalating Hints\n1. Follow the mural.\n\n### Running the Puzzle\nDescribe every brazier freely.\n\n### Scaling\nUse two braziers for a simpler version.",
      labels: ["puzzle-generator"],
      status: "active",
    });

    expect(layout.content).toContain("## Player-Facing Setup");
    expect(layout.content).toContain("## Clues");
    expect(layout.content).toContain("### Character Spotlight Opportunities");
    expect(layout.content).toContain("### Alternate Solutions");
    expect(layout.content).toContain("### Failure & Escalation");
    expect(layout.content).toContain("### Running the Puzzle");
    expect(layout.content).toContain("### Scaling");
    expect(layout.lore).toContain("### GM-Only Solution");
    expect(layout.lore).toContain("### Escalating Hints");
    expect(layout.lore).not.toContain("### Alternate Solutions");
    expect(layout.lore).not.toContain("### Scaling");
    expect(layout.lore).not.toContain("## Player-Facing Setup");
  });

  it("moves magic item lore & history into the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "item",
      title: "The Hollow Crown",
      content: "### Description\nA circlet of cold iron.",
      lore: `### GM Reference Information
- **Type**: Wondrous item
- **Rarity**: Rare

### Magical Properties
- **Passive Effect**: The wearer hears nearby whispers.

### Lore & History
Forged for a king who trusted no counsel, it outlived four dynasties.`,
      labels: ["rpg-item", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("### Lore & History");
    expect(layout.lore).toContain("### GM Reference Information");
    expect(layout.lore).toContain("### Magical Properties");
    expect(layout.lore).not.toContain("### Lore & History");
  });

  it("moves unrecognised AI-invented lore sections into the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "The Argent Loom",
      content: "### What they control\nThe canal gates.",
      lore: `### At a Glance
- **Base**: The old mint

### Whispered Origins
They say the first loom was strung with hair from a drowned saint.`,
      labels: ["rpg-faction", "faction-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("### Whispered Origins");
    expect(layout.lore).toContain("### At a Glance");
    expect(layout.lore).not.toContain("### Whispered Origins");
  });

  it("keeps lore preamble before the first heading, routed to the document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "The Argent Loom",
      content: "### What they control\nThe canal gates.",
      lore: `A guild older than the city charter.

### At a Glance
- **Base**: The old mint`,
      labels: ["rpg-faction", "faction-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("A guild older than the city charter.");
    expect(layout.lore).toContain("### At a Glance");
    expect(layout.lore).not.toContain("A guild older than the city charter.");
  });

  it("moves NPC personality, faction connection, secret, and hook into the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Brother Calix",
      content: "### Who they are\nA lapsed monk turned locksmith.",
      lore: `### At a Glance
- **Ancestry**: Human, hill country
- **Role**: Locksmith
- **Moral Stance**: Lawful to a fault
- **Secret**: He never actually left the order.
- **Immediate Hook**: He needs a lock opened that he made himself.

### Personality
- Counts his steps out loud when nervous.
- Refuses to lie inside a church.

### Faction Connection
Owes the thieves' guild a debt.`,
      labels: ["rpg-character", "npc-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("### Who they are");
    expect(layout.content).toContain("### Faction Connection");
    expect(layout.content).toContain("### Secrets & Hooks");
    expect(layout.content).toContain("**Secret**: He never actually left");
    expect(layout.content).toContain("**Immediate Hook**: He needs a lock");
    expect(layout.content).not.toContain("### Personality");
    // Rail keeps compact at-a-glance facts and personality
    expect(layout.lore).toContain("### At a Glance");
    expect(layout.lore).toContain("**Ancestry**");
    expect(layout.lore).toContain("**Role**");
    expect(layout.lore).toContain("**Moral Stance**");
    expect(layout.lore).not.toContain("**Secret**");
    expect(layout.lore).not.toContain("**Immediate Hook**");
    expect(layout.lore).toContain("### Personality");
    expect(layout.lore).not.toContain("### Faction Connection");
  });

  it("lifts hidden problem and hook bullets for kingdom and tavern generators", () => {
    const kingdom = getGeneratorDocumentLayout({
      type: "location",
      title: "The Sundered March",
      content: "### The Realm\nA border kingdom held together by toll roads.",
      lore: `### At a Glance
- **Polity Type**: Feudal kingdom
- **Ruler**: Queen Maren II
- **Hidden Problem**: The toll lords fund both sides of the border war.
- **Immediate Hook**: A toll castle has stopped answering ravens.

### Major Factions
- **The Toll Lords**: Control every crossing.

### Entity Seeds
- **Location**: The silent toll castle`,
      labels: ["rpg-kingdom", "kingdom-generator", "imported-draft"],
      status: "active",
    });

    expect(kingdom.content).toContain("### Secrets & Hooks");
    expect(kingdom.content).toContain("**Hidden Problem**: The toll lords");
    expect(kingdom.content).toContain("**Immediate Hook**: A toll castle");
    expect(kingdom.lore).toContain("**Polity Type**");
    expect(kingdom.lore).toContain("### Major Factions");
    expect(kingdom.lore).toContain("### Entity Seeds");
    expect(kingdom.lore).not.toContain("**Hidden Problem**");
    expect(kingdom.lore).not.toContain("**Immediate Hook**");

    const tavern = getGeneratorDocumentLayout({
      type: "location",
      title: "The Crooked Flagon",
      content: "### The Place\nA dockside tavern that never fully closes.",
      lore: `### At a Glance
- **Type**: Dockside tavern
- **Owner**: Wide Marta
- **Hidden Problem**: The cellar floods with the tide, and something swims in.
- **Immediate Hook**: Marta is paying for silence about last night.

### Notable Patrons
- **One-Ear Fenn**: Hears everything anyway.

### Rumours
- The harbourmaster drinks here for free.`,
      labels: ["rpg-location", "tavern-generator", "imported-draft"],
      status: "active",
    });

    expect(tavern.content).toContain("### Secrets & Hooks");
    expect(tavern.content).toContain("**Hidden Problem**: The cellar floods");
    expect(tavern.content).toContain("**Immediate Hook**: Marta is paying");
    expect(tavern.lore).toContain("**Owner**");
    expect(tavern.lore).toContain("### Notable Patrons");
    expect(tavern.lore).toContain("### Rumours");
    expect(tavern.lore).not.toContain("**Hidden Problem**");
    expect(tavern.lore).not.toContain("**Immediate Hook**");
  });

  it("moves Current Tension and Adventure Hooks to center for rpg-location", () => {
    const layout = getGeneratorDocumentLayout({
      type: "location",
      title: "Ashveil Crossing",
      content:
        "## Core Concept\nA river town built on stilts.\n\n## First Impression\nMud and the smell of fish.",
      lore: `### GM Reference Information
- **Scale**: Town (500–5,000 inhabitants)
- **Genre / Setting**: Fantasy

### Points of Interest
- **📍 The Rusty Anchor**: Heart of local gossip.

### Controlling Factions
- **👥 The Iron Shield Guard**: Enforces order.

### Current Tension
The mayor is skimming grain taxes and the harvest is already short.

### Adventure Hooks
- A merchant's cart was robbed on the south road.
- The guard captain wants help covering up a death.`,
      labels: ["rpg-location", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toContain("## Core Concept");
    expect(layout.content).toContain("### Current Tension");
    expect(layout.content).toContain("### Adventure Hooks");
    expect(layout.lore).toContain("### GM Reference Information");
    expect(layout.lore).toContain("### Points of Interest");
    expect(layout.lore).toContain("### Controlling Factions");
    expect(layout.lore).not.toContain("### Current Tension");
    expect(layout.lore).not.toContain("### Adventure Hooks");
  });

  it("leaves generators without a layout rule unchanged", () => {
    const layout = getGeneratorDocumentLayout({
      type: "location",
      title: "Bellfork",
      content: "### Description\nA river town built on stilts.",
      lore: "### Some Unknown Section\n- **Size**: Town\n\n### Another Unknown\n- **The Drowned Bell**: A flooded chapel.",
      labels: ["some-unknown-label", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toBe(
      "### Description\nA river town built on stilts.",
    );
    expect(layout.lore).toBe(
      "### Some Unknown Section\n- **Size**: Town\n\n### Another Unknown\n- **The Drowned Bell**: A flooded chapel.",
    );
  });

  it("leaves lore unchanged when a ruled generator has no markdown sections", () => {
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "The Argent Loom",
      content: "Plain prose without headings.",
      lore: "Plain lore without headings.",
      labels: ["rpg-faction", "faction-generator", "imported-draft"],
      status: "active",
    });

    expect(layout.content).toBe("Plain prose without headings.");
    expect(layout.lore).toBe("Plain lore without headings.");
  });

  it("leaves lore in the 3rd column rail for adventure generator UI card", () => {
    const layout = getGeneratorDocumentLayout({
      type: "event",
      kind: "adventure",
      title: "Blood on the Siding",
      content:
        "## Initial Situation\nThe locomotive limped into town.\n\n## Primary Objective & Pressure\nRecover the silver.",
      lore: "### Complications & Escalating Pressures\n- A flash flood washes out the bridge.\n\n### Possible Outcomes\n- Marshal Galt is stripped of his badge.",
      labels: ["adventure", "event", "western"],
      status: "active",
    });

    expect(layout.content).toContain("## Initial Situation");
    expect(layout.lore).toContain("### Complications & Escalating Pressures");
    expect(layout.lore).toContain("### Possible Outcomes");
  });

  it("promotes Escalation & Act Beats and Climax Crucible into layout.content while keeping GM sections in layout.lore", () => {
    const layout = getGeneratorDocumentLayout({
      type: "note",
      kind: "adventure",
      title: "The Shattered Causeway",
      content:
        "## Initial Situation\n**Cold Open:** Alarm bells sound across the bridge.\n\n## Primary Objective & Pressure\nHold the span until dawn.",
      lore: [
        "### Hidden Truth & Midpoint Turn",
        "The bridge warden sold the keystone.",
        "### Escalation & Act Beats",
        "- **Act I**: Scouts cut the anchor ropes.",
        "### Climax Crucible",
        "- **Span Collapse (Keystone Arch)**: Both forces meet on the cracking arch.",
        "### Complications & Escalating Pressures",
        "- Rising floodwaters.",
        "### Rewards & Stakes",
        "- Charter of the river road.",
        "### Possible Outcomes",
        "- The span holds.",
        "### Adventure Hooks",
        "- A courier begs for escort.",
        "### Unrecognized GM Note",
        "- Keep this private in the rail.",
      ].join("\n\n"),
      labels: ["adventure", "event", "fantasy"],
      status: "active",
    });

    expect(layout.content).toContain("### Escalation & Act Beats");
    expect(layout.content).toContain("### Climax Crucible");
    expect(layout.content).not.toContain("### Hidden Truth & Midpoint Turn");
    expect(layout.content).not.toContain("### Possible Outcomes");

    expect(layout.lore).toContain("### Hidden Truth & Midpoint Turn");
    expect(layout.lore).toContain("### Complications & Escalating Pressures");
    expect(layout.lore).toContain("### Rewards & Stakes");
    expect(layout.lore).toContain("### Possible Outcomes");
    expect(layout.lore).toContain("### Adventure Hooks");
    expect(layout.lore).toContain("### Unrecognized GM Note");
    expect(layout.lore).not.toContain("### Escalation & Act Beats");
    expect(layout.lore).not.toContain("### Climax Crucible");
  });

  it("keeps top-loaded Adventure Hooks & GM Briefing in content and defensively routes ### GM Briefing in lore to the rail", () => {
    const topLoaded = getGeneratorDocumentLayout({
      type: "note",
      kind: "adventure",
      title: "The Shattered Causeway",
      content: [
        "## Initial Situation",
        "**Cold Open:** Alarm bells sound across the bridge.",
        "",
        "## Primary Objective & Pressure",
        "Hold the span until dawn.",
        "",
        "| Clock | Value |",
        "|---|---|",
        "| Mode | Time |",
        "",
        "## Adventure Hooks",
        "- **Urgent Dispatch**: A courier begs for escort.",
        "",
        "## GM Briefing",
        "**GM Note:** The warden bribed the scouts.",
        "",
        "**Hidden Truth:** The bridge warden sold the keystone.",
        "",
        "**Villain Motive:** Wants to clear his guild debts.",
        "",
        "**Midpoint Turn:** The floodwall breaks.",
      ].join("\n"),
      lore: [
        "### Escalation & Act Beats",
        "- **Act I**: Scouts cut the anchor ropes.",
        "### Climax Crucible",
        "- **Span Collapse (Keystone Arch)**: Both forces meet on the cracking arch.",
        "### Complications & Escalating Pressures",
        "- Rising floodwaters.",
        "### Rewards & Stakes",
        "- Charter of the river road.",
        "### Possible Outcomes",
        "- The span holds.",
      ].join("\n\n"),
      labels: ["adventure", "event", "fantasy"],
      status: "active",
    });

    expect(topLoaded.content).toContain("## Adventure Hooks");
    expect(topLoaded.content).toContain("## GM Briefing");
    expect(topLoaded.content).toContain("### Escalation & Act Beats");
    expect(topLoaded.content).toContain("### Climax Crucible");
    expect(topLoaded.lore).not.toContain("## GM Briefing");
    expect(topLoaded.lore).toContain(
      "### Complications & Escalating Pressures",
    );
    expect(topLoaded.lore).toContain("### Possible Outcomes");

    const defensiveLore = getGeneratorDocumentLayout({
      type: "note",
      kind: "adventure",
      title: "Legacy Draft",
      content: "## Initial Situation\nCold open.",
      lore: "### GM Briefing\n**Hidden Truth:** Secret.\n\n### Possible Outcomes\n- End.",
      labels: ["adventure", "event", "fantasy"],
      status: "active",
    });
    expect(defensiveLore.content).not.toContain("GM Briefing");
    expect(defensiveLore.lore).toContain("### GM Briefing");
  });

  it("keeps council-vote's quick-reference sections in the rail and moves the narrative payoff to the main document", () => {
    const layout = getGeneratorDocumentLayout({
      type: "event",
      title: "The Vote for the Salt Road Levy",
      content: "### The Proposal\nApprove the harbour levy.",
      lore: `### Voting Procedure
Simple majority, 5 seats.

### Current Vote Estimate
Two in favour, one opposed, two undecided.

### Council Members
- **Ossian Thale** (Traditionalist) — wants an audit first.

### Antagonist Influence
Entrenched — a rival power has bought one seat outright.

### Investigation Leads
The harbourmaster's manifest shows unusual payments.

### Possible Paths
Win Ossian and Brant for a clean majority, or expose Devrin instead.

### Follow-Up Hooks
Yeva will remember who paid better.`,
      labels: ["council-vote", "political-intrigue"],
      status: "active",
    });

    expect(layout.lore).toContain("### Voting Procedure");
    expect(layout.lore).toContain("### Current Vote Estimate");
    expect(layout.lore).toContain("### Council Members");
    expect(layout.lore).toContain("### Antagonist Influence");
    expect(layout.lore).not.toContain("### Investigation Leads");
    expect(layout.lore).not.toContain("### Possible Paths");
    expect(layout.lore).not.toContain("### Follow-Up Hooks");

    expect(layout.content).not.toContain("### Council Members");
    expect(layout.content).toContain("### Investigation Leads");
    expect(layout.content).toContain("### Possible Paths");
    expect(layout.content).toContain("### Follow-Up Hooks");
  });
});

describe("section uniqueness invariant (#2768)", () => {
  const heist = (content: string, lore: string) =>
    ({
      type: "event",
      title: "T",
      summary: "",
      status: "active",
      labels: ["heist", "heist-generator"],
      content,
      lore,
    }) as unknown as Parameters<typeof getGeneratorDocumentLayout>[0];

  it("renders a heading once when lore restates one the content already used", () => {
    const layout = getGeneratorDocumentLayout(
      heist(
        "### The Score\nSteal it.\n\n### The Prize\nA diadem.",
        "### The Prize\n\n### The Hidden Factor\nPellanor is asleep downstairs.",
      ),
    );
    expect(layout.content.match(/### The Prize/g)).toHaveLength(1);
    // The real one survives; the empty restatement does not.
    expect(layout.content).toContain("A diadem.");
    expect(layout.content).toContain("Pellanor is asleep downstairs.");
  });

  it("drops a repeated section even when both copies have a body", () => {
    const layout = getGeneratorDocumentLayout(
      heist(
        "### The Score\nSteal it.",
        "### Security Rings\n- **Perimeter**: first\n\n### Security Rings\n- **Perimeter**: second",
      ),
    );
    expect(layout.content.match(/### Security Rings/g)).toHaveLength(1);
    expect(layout.content).toContain("first");
    expect(layout.content).not.toContain("second");
  });

  it("deduplicates rail sections too", () => {
    const layout = getGeneratorDocumentLayout(
      heist(
        "### The Score\nSteal it.",
        "### Alarm Track\n- **0 — Quiet**: calm\n\n### Alarm Track\n- **0 — Quiet**: calm again",
      ),
    );
    expect(layout.lore.match(/### Alarm Track/g)).toHaveLength(1);
    expect(layout.lore).not.toContain("calm again");
  });

  it("drops heading-only sections rather than rendering an empty one", () => {
    const layout = getGeneratorDocumentLayout(
      heist("### The Score\nSteal it.\n\n### The Prize\n", "### The Getaway\n"),
    );
    expect(layout.content).not.toContain("### The Prize");
    expect(layout.content).not.toContain("### The Getaway");
    expect(layout.content).toContain("### The Score");
  });

  it("applies the invariant to generators with no layout rule", () => {
    const layout = getGeneratorDocumentLayout({
      type: "note",
      title: "T",
      summary: "",
      status: "active",
      labels: ["no-rule-for-this"],
      content: "### A\none\n\n### A\ntwo",
      lore: "### B\nthree\n\n### B\nfour",
    } as unknown as Parameters<typeof getGeneratorDocumentLayout>[0]);
    expect(layout.content.match(/### A/g)).toHaveLength(1);
    expect(layout.content).not.toContain("two");
    expect(layout.lore.match(/### B/g)).toHaveLength(1);
    expect(layout.lore).not.toContain("four");
  });

  it("leaves untitled preamble text alone", () => {
    const layout = getGeneratorDocumentLayout(
      heist("A line before any heading.\n\n### The Score\nSteal it.", ""),
    );
    expect(layout.content).toContain("A line before any heading.");
    expect(layout.content).toContain("### The Score");
  });

  it("moves table-card Knowledge & Secrets to GM Reference once and notes the sixth element", () => {
    const secret =
      "- **Knowledge & Secrets**: Knows the harbour cipher; conceals a stolen signet.";
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Vaelgar",
      summary: "A true neutral elf mage.",
      status: "active",
      labels: ["table-card", "mage", "rpg-character"],
      content: [
        "### The Six Elements",
        "- **Immediate Want**: Needs moonstone dust.",
        "- **Physical Mannerism**: Taps his staff twice.",
        "- **Sharp Contradiction**: Cultivates fragile orchids despite a ruthless reputation.",
        "- **Relationship Hook**: Owes the harbourmaster a favour.",
        "- **Sensory Tag**: Smells of ozone and rain.",
        secret,
        "",
        "### Table Delivery",
        "Introduce him through his staff tap.",
      ].join("\n"),
      lore: [
        "### At a Glance",
        "- **Class / Archetype**: Wizard / Level 5",
        "- **Table Rating**: CR 3",
        secret,
      ].join("\n"),
    });

    expect(layout.content).not.toContain("Knowledge & Secrets");
    expect(layout.content).toContain(
      "the sixth element (secrets) is in GM Reference for spoiler protection",
    );
    expect(layout.lore.match(/\*\*Knowledge & Secrets\*\*:/g)).toHaveLength(1);
    expect(layout.lore).toContain("### GM-Only Secrets");
  });

  it("omits the five-cue count when a malformed Table Card has fewer than five public cues", () => {
    const secret = "- **Knowledge & Secrets**: Conceals a forged seal.";
    const layout = getGeneratorDocumentLayout({
      type: "character",
      title: "Sparse NPC",
      summary: "An incomplete AI draft.",
      status: "active",
      labels: ["table-card", "rpg-character"],
      content: [
        "### The Six Elements",
        "- **Immediate Want**: Needs a horse.",
        "- **Physical Mannerism**: Taps his boots.",
        secret,
      ].join("\n"),
      lore: `### At a Glance\n${secret}`,
    });

    expect(layout.content).not.toContain("Knowledge & Secrets");
    expect(layout.content).not.toContain("Five public cues below");
    expect(layout.content).toContain(
      "The sixth element (secrets) is in GM Reference for spoiler protection",
    );
    expect(layout.lore.match(/\*\*Knowledge & Secrets\*\*:/g)).toHaveLength(1);
  });

  it("keeps pantheon Hidden Problem and Rumours & Legends in layout.lore so guest exports omit them", () => {
    const hiddenProblem =
      "A sealed relic from the founding pact has cracked, weakening every oath.";
    const rumour =
      "High priests of rival deities are meeting in secret to avert a schism.";
    const layout = getGeneratorDocumentLayout({
      type: "faction",
      title: "The Silent Maw",
      summary: "A pantheon bound by cosmic balance.",
      status: "active",
      labels: ["rpg-pantheon", "pantheon-generator", "imported-draft"],
      content: [
        "### Origin & Dogma",
        "The pantheon formed after the first break.",
      ].join("\n"),
      lore: [
        "### At a Glance",
        "- **Pantheon Name**: The Silent Maw",
        `- **Hidden Problem**: ${hiddenProblem}`,
        "- **Immediate Hook**: Rival temples declared the same holy day.",
        "",
        "### Deities of the Pantheon",
        "#### Vaelor — First Arbiter",
        "- **Portfolio**: Shadow and oaths",
        "",
        "### Clergy & Temples",
        "- **Clergy Roles**: Rotating stewards.",
        "",
        "### Rumours & Legends",
        `- ${rumour}`,
      ].join("\n"),
    });

    expect(layout.content).toContain("### Deities of the Pantheon");
    expect(layout.content).toContain("#### Vaelor — First Arbiter");
    expect(layout.content).toContain("### Clergy & Temples");
    expect(layout.content).toContain("**Immediate Hook**: Rival temples");
    expect(layout.content).not.toContain("Hidden Problem");
    expect(layout.content).not.toContain(hiddenProblem);
    expect(layout.content).not.toContain("Rumours & Legends");
    expect(layout.content).not.toContain(rumour);

    expect(layout.lore).toContain(`**Hidden Problem**: ${hiddenProblem}`);
    expect(layout.lore).toContain("### Rumours & Legends");
    expect(layout.lore).toContain(rumour);
    expect(layout.lore).not.toContain("### Deities of the Pantheon");
    expect(layout.lore).not.toContain("**Immediate Hook**");
  });

  it("keeps ship profile, complication, secret and hooks in layout.lore while lifting crew and zones into layout.content", () => {
    const layout = getGeneratorDocumentLayout({
      type: "location",
      title: "CSV Meridian",
      summary: "A worn freighter.",
      status: "active",
      labels: ["rpg-ship", "rpg-location", "imported-draft"],
      content: "## Core Concept\nA worn freighter.",
      lore: [
        "### Ship Profile",
        "- **Class**: Freighter / Frigate",
        "",
        "### Captain, Officers & Crew",
        "- **Captain**: Captain Ren Calder",
        "",
        "### Key Zones",
        "- **🚀 Cargo Hold**: Contested cargo.",
        "",
        "### Complication",
        "The manifest does not match the hold.",
        "",
        "### Secret",
        "The vessel was declared lost ten years ago.",
        "",
        "### Adventure Hooks",
        "- A broker on the docks wants a buyer.",
      ].join("\n"),
    });

    expect(layout.content).toContain("## Core Concept");
    expect(layout.content).toContain("### Captain, Officers & Crew");
    expect(layout.content).toContain("### Key Zones");
    expect(layout.content).not.toContain("### Complication");
    expect(layout.content).not.toContain("### Secret");
    expect(layout.content).not.toContain("### Adventure Hooks");

    expect(layout.lore).toContain("### Ship Profile");
    expect(layout.lore).toContain("### Complication");
    expect(layout.lore).toContain("### Secret");
    expect(layout.lore).toContain("### Adventure Hooks");
    expect(layout.lore).not.toContain("### Captain, Officers & Crew");
    expect(layout.lore).not.toContain("### Key Zones");
  });
});

describe("document assembly whitespace compatibility", () => {
  const data = {
    type: "note" as const,
    title: "Test",
    status: "active" as const,
    content: "  Plain text  ",
    labels: ["npc-generator"],
  };

  it("trims headingless content when structured lore is routed", () => {
    expect(
      getGeneratorDocumentLayout({
        ...data,
        lore: "### At a Glance\nReference",
      }).content,
    ).toBe("Plain text");
  });

  it("preserves content whitespace when lore has no sections or no rule", () => {
    expect(
      getGeneratorDocumentLayout({ ...data, lore: "  Plain notes  " }),
    ).toEqual({ content: "  Plain text  ", lore: "  Plain notes  " });
    expect(
      getGeneratorDocumentLayout({
        ...data,
        labels: [],
        lore: "### History\nPast",
      }).content,
    ).toBe("  Plain text  ");
  });
});

import { describe, it, expect } from "vitest";
import {
  resolveConversationFocus,
  resolveFocusQuery,
  resolveReplyPrimaryEntityId,
} from "./conversation-focus";

const elara = {
  id: "elara",
  title: "Elara Voss",
  categoryId: "character",
  aliases: ["Grand Archmage"],
};
const elira = { id: "elira", title: "Elira Zöldmező", categoryId: "character" };
const ashford = { id: "ashford", title: "Ashford", categoryId: "location" };
const wardens = { id: "wardens", title: "Iron Wardens", categoryId: "faction" };
const blade = { id: "blade", title: "Sunblade", categoryId: "item" };
const all = [elara, elira, ashford, wardens, blade];

describe("resolveFocusQuery", () => {
  it("ties a pronoun follow-up to the focus record", () => {
    expect(
      resolveFocusQuery("Give me a four facts about her", elara, all),
    ).toBe("Give me a four facts about her (about Elara Voss)");
    expect(resolveFocusQuery("Who are her allies?", elara, all)).toBe(
      "Who are her allies? (about Elara Voss)",
    );
  });

  it("handles places, factions and items", () => {
    expect(resolveFocusQuery("Who rules that city?", ashford, all)).toContain(
      "(about Ashford)",
    );
    expect(resolveFocusQuery("Where is it?", blade, all)).toContain(
      "(about Sunblade)",
    );
    expect(resolveFocusQuery("Who are their enemies?", wardens, all)).toContain(
      "(about Iron Wardens)",
    );
  });

  it("returns null when the query has no anaphora", () => {
    expect(resolveFocusQuery("List the factions", elara, all)).toBeNull();
  });

  it("returns null when the user names a different record", () => {
    expect(
      resolveFocusQuery(
        "Where was Elira Zöldmező born? Is she old?",
        elara,
        all,
      ),
    ).toBeNull();
  });

  it("matches other records by whole word only", () => {
    const war = { id: "war", title: "War", categoryId: "event" };
    expect(
      resolveFocusQuery("Did she win an award?", elara, [...all, war]),
    ).toContain("(about Elara Voss)");
    expect(
      resolveFocusQuery("Did she fight in the war?", elara, [...all, war]),
    ).toBeNull();
  });

  it("keeps the query as-is when it already names the focus", () => {
    expect(
      resolveFocusQuery("Who trained her, the Grand Archmage?", elara, all),
    ).toBe("Who trained her, the Grand Archmage?");
  });

  it("does not tie a pronoun to a record of the wrong kind", () => {
    expect(resolveFocusQuery("Where was she born?", ashford, all)).toBeNull();
    expect(resolveFocusQuery("Who rules that city?", elara, all)).toBeNull();
    expect(resolveFocusQuery("What is it made of?", elara, all)).toBeNull();
  });

  it("accepts any pronoun when the focus category is unknown", () => {
    const custom = { id: "x", title: "The Veil", categoryId: "mystery" };
    expect(resolveFocusQuery("What is it?", custom, [custom])).toContain(
      "(about The Veil)",
    );
  });

  it("matches creature NPCs with personal pronouns and places with 'there'", () => {
    const baaargh = {
      id: "baaargh",
      title: "Baaargh",
      categoryId: "creature",
    };
    expect(
      resolveFocusQuery(
        "Tell me as much as you can about him, be elaborate, invent if you need",
        baaargh,
        [...all, baaargh],
      ),
    ).toBe(
      "Tell me as much as you can about him, be elaborate, invent if you need (about Baaargh)",
    );
    expect(resolveFocusQuery("Who lives there?", ashford, all)).toBe(
      "Who lives there? (about Ashford)",
    );
  });
});

describe("resolveConversationFocus (#5546)", () => {
  const baaargh = {
    id: "baaargh",
    title: "Baaargh",
    categoryId: "creature",
  };
  const pagen = {
    id: "pagen",
    title: "Pagen",
    categoryId: "location",
  };
  const kingKasen = {
    id: "king-kasen",
    title: "King Kasen",
    categoryId: "character",
  };
  const rosintas = {
    id: "rosintas",
    title: "Rosintas",
    categoryId: "location",
  };
  const entities = [...all, baaargh, pagen, kingKasen, rosintas];

  it("carries a creature NPC forward on a verbose pronoun follow-up", () => {
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Who's baaaarg",
        entityId: "baaargh",
      },
      {
        id: "2",
        role: "assistant" as const,
        content: "Baaargh is a troll.",
        entityId: "baaargh",
      },
      {
        id: "3",
        role: "user" as const,
        content:
          "Tell me as much as you can about him, be elaborate, invent if you need",
      },
      { id: "4", role: "assistant" as const, content: "" },
    ];

    const resolved = resolveConversationFocus(
      "Tell me as much as you can about him, be elaborate, invent if you need",
      messages,
      entities,
      "baaargh",
    );

    expect(resolved).not.toBeNull();
    expect(resolved?.focusTitle).toBe("Baaargh");
    expect(resolved?.focusEntityIds).toEqual(["baaargh"]);
    expect(resolved?.searchQuery).toContain("(about Baaargh)");
  });

  it("carries polity anchor forward across subject-omitting multi-turn follow-ups", () => {
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Who is the king of Pagen?",
        entityId: "king-kasen",
      },
      {
        id: "2",
        role: "assistant" as const,
        content: "King Kasen ruled Pagen.",
        entityId: "king-kasen",
        sources: ["king-kasen", "pagen"],
      },
      {
        id: "3",
        role: "user" as const,
        content: "Really? In the year 640?",
      },
      {
        id: "4",
        role: "assistant" as const,
        content: "Let me check.",
      },
      {
        id: "5",
        role: "user" as const,
        content: "Who would be the king in year 640?",
      },
      { id: "6", role: "assistant" as const, content: "" },
    ];

    const turn2 = resolveConversationFocus(
      "Really? In the year 640?",
      messages.slice(0, 4),
      entities,
      "king-kasen",
    );
    expect(turn2).not.toBeNull();
    expect(turn2?.focusEntityIds).toContain("pagen");

    const turn3 = resolveConversationFocus(
      "Who would be the king in year 640?",
      messages,
      entities,
      "king-kasen",
    );
    expect(turn3).not.toBeNull();
    expect(turn3?.focusTitle).toBe("Pagen");
    expect(turn3?.focusEntityIds[0]).toBe("pagen");
    expect(turn3?.searchQuery).toContain("(about Pagen)");
  });

  it("suppresses carryover on explicit topic switch", () => {
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Who is the king of Pagen?",
        entityId: "pagen",
      },
      {
        id: "2",
        role: "assistant" as const,
        content: "King Kasen.",
        entityId: "pagen",
      },
      { id: "3", role: "user" as const, content: "What about Rosintas?" },
      { id: "4", role: "assistant" as const, content: "" },
    ];

    expect(
      resolveConversationFocus(
        "What about Rosintas?",
        messages,
        entities,
        "pagen",
      ),
    ).toBeNull();
  });

  it("does not fabricate an anchor for standalone general questions or empty history", () => {
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Who is the king of Pagen?",
        entityId: "pagen",
      },
      {
        id: "2",
        role: "assistant" as const,
        content: "King Kasen.",
        entityId: "pagen",
      },
    ];

    expect(
      resolveConversationFocus(
        "List all factions",
        messages,
        entities,
        "pagen",
      ),
    ).toBeNull();
    expect(
      resolveConversationFocus("Really? In the year 640?", [], entities),
    ).toBeNull();
  });

  it("does not append stale focusTitle on explicit topic queries with year phrases (#5556)", () => {
    const solstice = {
      id: "summer-solstice-year-640",
      title: "Summer Solstice - year 640",
      categoryId: "event",
    };
    const kingdomOfPagen = {
      id: "kingdom-of-pagen",
      title: "Kingdom of Pagen",
      categoryId: "location",
    };
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Tell me about Summer Solstice - year 640",
        entityId: "summer-solstice-year-640",
      },
      {
        id: "2",
        role: "assistant" as const,
        content: "The Summer Solstice of year 640 was celebrated.",
        entityId: "summer-solstice-year-640",
        sources: ["summer-solstice-year-640"],
      },
    ];

    // Explicit capitalized polity name not matching an exact standalone title
    expect(
      resolveConversationFocus(
        "Who is the current king of Pagen in year 640",
        messages,
        [solstice, kingdomOfPagen],
        "summer-solstice-year-640",
      ),
    ).toBeNull();

    // Even when Pagen is lowercase, "Kingdom of Pagen" stripped core name matches
    expect(
      resolveConversationFocus(
        "who is the current king of pagen in year 640",
        messages,
        [solstice, kingdomOfPagen],
        "summer-solstice-year-640",
      ),
    ).toBeNull();

    // Even when no entity in the vault matches the capitalized proper noun
    expect(
      resolveConversationFocus(
        "Who is the current king of Valoria in year 640",
        messages,
        [solstice],
        "summer-solstice-year-640",
      ),
    ).toBeNull();
  });
});

describe("resolveReplyPrimaryEntityId (#5646)", () => {
  const andras = {
    id: "kiraly-andras",
    title: "Király András the Wise",
    categoryId: "character",
  };
  const kiralyTitle = {
    id: "kiraly-title",
    title: "Király",
    categoryId: "note",
  };
  const tamas = {
    id: "kiraly-tamas-vii",
    title: "Király Tamas VII",
    categoryId: "character",
    aliases: ["Tamas the Seventh"],
  };
  const entities = {
    [andras.id]: andras,
    [kiralyTitle.id]: kiralyTitle,
    [tamas.id]: tamas,
  };

  it("anchors on the specific candidate named in the reply instead of candidates[0] or a shorter prefix title", () => {
    const candidateIds = [andras.id, kiralyTitle.id, tamas.id];
    const reply =
      "The current king of Pagen is Király Tamas VII, who rules from the citadel.";

    const resolvedId = resolveReplyPrimaryEntityId(
      reply,
      candidateIds,
      entities,
      andras.id,
    );
    expect(resolvedId).toBe(tamas.id);

    // Follow-up pronoun turn uses the reply-anchored entity id
    const messages = [
      {
        id: "1",
        role: "user" as const,
        content: "Who is the current king of Pagen?",
        entityId: resolvedId,
      },
      {
        id: "2",
        role: "assistant" as const,
        content: reply,
        entityId: resolvedId,
        sources: candidateIds,
      },
    ];
    const followUp = resolveConversationFocus(
      "Tell me of him",
      messages,
      Object.values(entities),
      resolvedId,
    );
    expect(followUp?.focusTitle).toBe("Király Tamas VII");
    expect(followUp?.searchQuery).toBe(
      "Tell me of him (about Király Tamas VII)",
    );
  });

  it("matches diacritic-insensitive names and aliases in the reply", () => {
    const candidateIds = [andras.id, kiralyTitle.id, tamas.id];
    expect(
      resolveReplyPrimaryEntityId(
        "The ruler is Kiraly Tamas VII.",
        candidateIds,
        entities,
        andras.id,
      ),
    ).toBe(tamas.id);

    expect(
      resolveReplyPrimaryEntityId(
        "Many call him Tamas the Seventh.",
        candidateIds,
        entities,
        andras.id,
      ),
    ).toBe(tamas.id);
  });

  it("falls back to primaryEntityId when no retrieved candidate is mentioned in the reply", () => {
    const candidateIds = [andras.id, kiralyTitle.id, tamas.id];
    expect(
      resolveReplyPrimaryEntityId(
        "The vault does not record who currently sits on the throne.",
        candidateIds,
        entities,
        andras.id,
      ),
    ).toBe(andras.id);

    expect(
      resolveReplyPrimaryEntityId("", candidateIds, entities, andras.id),
    ).toBe(andras.id);
  });

  it("keeps higher-ranked Kingdom of Rosintas over longer unrelated The Emberleaf Circle (#5648)", () => {
    const rosintas = {
      id: "kingdom-of-rosintas",
      title: "Kingdom of Rosintas",
      categoryId: "location",
    };
    const emberleaf = {
      id: "emberleaf-circle",
      title: "The Emberleaf Circle",
      categoryId: "faction",
    };
    const world = {
      [rosintas.id]: rosintas,
      [emberleaf.id]: emberleaf,
    };
    const reply =
      "Kingdom of Rosintas is a coastal realm with ties to The Emberleaf Circle.";

    expect(
      resolveReplyPrimaryEntityId(
        reply,
        [rosintas.id, emberleaf.id],
        world,
        rosintas.id,
      ),
    ).toBe(rosintas.id);

    // Even when the longer unrelated entity is mentioned earlier in the reply,
    // higher retrieval rank (candidateIndex) wins.
    const reversedReply =
      "The Emberleaf Circle maintains embassies in the Kingdom of Rosintas.";
    expect(
      resolveReplyPrimaryEntityId(
        reversedReply,
        [rosintas.id, emberleaf.id],
        world,
        rosintas.id,
      ),
    ).toBe(rosintas.id);
  });

  it("does not treat non-boundary substrings like Art vs Martial Arts as collisions", () => {
    const art = { id: "art", title: "Art", categoryId: "concept" };
    const martialArts = {
      id: "martial-arts",
      title: "Martial Arts",
      categoryId: "concept",
    };
    const world = { [art.id]: art, [martialArts.id]: martialArts };
    const reply =
      "Art flourishes across the capital, alongside schools of Martial Arts.";

    expect(
      resolveReplyPrimaryEntityId(
        reply,
        [art.id, martialArts.id],
        world,
        art.id,
      ),
    ).toBe(art.id);

    // Supplementary-plane letter before "sun" must not trigger a word-boundary collision
    const sun = { id: "sun", title: "Sun", categoryId: "concept" };
    const deseretSun = {
      id: "deseret-sun",
      title: "𐐨sun",
      categoryId: "concept",
    };
    const unicodeWorld = { [sun.id]: sun, [deseretSun.id]: deseretSun };
    expect(
      resolveReplyPrimaryEntityId(
        "The Sun shines over 𐐨sun.",
        [sun.id, deseretSun.id],
        unicodeWorld,
        sun.id,
      ),
    ).toBe(sun.id);
  });
});

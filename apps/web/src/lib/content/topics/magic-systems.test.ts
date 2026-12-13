import { describe, expect, it } from "vitest";
import { matchGenerator_slug } from "../../../params";
import { getAllAnswerSlugs, getAnswer } from "../answers/registry";
import { getAllExampleSlugs } from "../examples/registry";
import { getAllLandingPageSlugs } from "../for/registry";
import { topicEntries } from "../discovery/entries/topics";
import { PUBLIC_LABELS } from "../labels";
import { MAGIC_SYSTEMS_TOPIC_CONFIG as CONFIG } from "./magic-systems";
import {
  buildPathwayHubBreadcrumbJsonLd,
  buildPathwayHubJsonLd,
} from "./pathway-hub-json-ld";

const TOOL_PAGES = new Set([
  "cyberpunk-nomad-clan-generator",
  "dnd-npc-generator",
  "faction-generator",
  "fantasy-name-generator",
  "idea-developer",
  "quest-hook-generator",
  "rpg-npc-generator",
  "session-prep-builder",
  "vampire-clan-generator",
]);

const TOPIC_PATHS = new Set([
  "/topics/heists",
  "/topics/puzzles",
  "/topics/pirates",
  "/topics/solo-rpg",
  "/topics/dnd",
  "/topics/new-gm",
  "/topics/dnd-beginners",
  "/topics/star-systems",
  "/topics/magic-systems",
]);

type MagicHubLinkDeps = {
  answers: Set<string>;
  examples: Set<string>;
  forPages: Set<string>;
  isGenerator: (slug: string) => boolean;
};

const SECTION_VALIDATORS: Record<
  string,
  (slug: string, deps: MagicHubLinkDeps) => boolean
> = {
  answers: (slug, deps) => deps.answers.has(slug),
  examples: (slug, deps) => deps.examples.has(slug),
  for: (slug, deps) => deps.forPages.has(slug),
  generators: (slug, deps) => deps.isGenerator(slug),
  tools: (slug) => TOOL_PAGES.has(slug),
  topics: (slug) => TOPIC_PATHS.has(`/topics/${slug}`),
};

function isLiveMagicHubLink(rawHref: string, deps: MagicHubLinkDeps): boolean {
  const [path] = rawHref.split("?");
  if (path === "/explore") return true;
  const parts = path.split("/");
  if (parts.length !== 3 || !parts[1] || !parts[2]) return false;
  const validator = SECTION_VALIDATORS[parts[1]];
  return validator ? validator(parts[2], deps) : false;
}

/** Returns hrefs that do not resolve to a live public route on the site. */
function findBrokenMagicHubLinks(
  hrefs: string[],
  deps: MagicHubLinkDeps,
): string[] {
  return hrefs.filter((rawHref) => !isLiveMagicHubLink(rawHref, deps));
}

describe("magic systems topic hub config (#5680)", () => {
  it("owns /topics/magic-systems with a governed label and verified R2 image", () => {
    expect(CONFIG.canonicalPath).toBe("/topics/magic-systems");
    expect(CONFIG.slug).toBe("magic-systems");
    expect(PUBLIC_LABELS).toContain(CONFIG.label);
    expect(CONFIG.metaTitle.endsWith("| Codex Cryptica")).toBe(true);
    expect(CONFIG.leadParagraph.length).toBeGreaterThan(100);
    expect(CONFIG.ogImage).toMatch(
      /^https:\/\/assets\.codexcryptica\.com\/.+\.jpg$/,
    );
    expect(CONFIG.heroImage?.src).toBe(CONFIG.ogImage);
    expect(CONFIG.heroImage?.width).toBe(1376);
    expect(CONFIG.heroImage?.height).toBe(768);
  });

  it("curates the three required pathways and includes all six existing magic answers", () => {
    expect(CONFIG.pathways.map((p) => p.id)).toEqual([
      "creation",
      "evaluation-mechanics",
      "world-consequences",
    ]);

    const pathwayHrefs = new Set(
      CONFIG.pathways.flatMap((pathway) =>
        pathway.links.map((link) => link.href),
      ),
    );

    for (const slug of [
      "how-do-you-create-a-magic-system",
      "how-common-should-magic-be-in-a-fantasy-world",
      "how-does-magic-affect-politics-and-government",
      "how-does-magic-change-society-in-a-fantasy-world",
      "how-does-magic-create-social-classes-and-inequality",
      "how-should-magic-have-been-discovered-in-my-world",
      "how-do-i-handle-divination-magic-without-letting-one-character-solve-every-mystery",
      "how-much-loot-and-how-many-magic-items-should-i-give-my-players",
      "how-do-fantasy-cities-defend-against-flying-creatures-and-teleportation",
      "how-to-keep-character-death-meaningful-with-resurrection",
      "how-do-you-balance-a-magic-system",
    ]) {
      expect(pathwayHrefs).toContain(`/answers/${slug}`);
    }
  });

  it("distinguishes hard, soft and hybrid systems by author intent rather than mandatory cost", () => {
    expect(CONFIG.intentSpectrum.kinds.map((k) => k.id)).toEqual([
      "hard",
      "soft",
      "hybrid",
    ]);
    expect(CONFIG.intentSpectrum.intro.toLowerCase()).toContain(
      "author intent",
    );
    expect(CONFIG.intentSpectrum.note.toLowerCase()).toContain("not ranks");
  });

  it("provides an original worked example covering creation, intents, evaluation and society", () => {
    const example = CONFIG.inlineExample;
    expect(example).toBeDefined();
    expect(example!.title).toContain("Kiln-Glass Sigils");
    const terms = example!.parts.map((part) => part.term.toLowerCase());
    expect(terms.some((t) => t.includes("creation"))).toBe(true);
    expect(terms.some((t) => t.includes("hard"))).toBe(true);
    expect(terms.some((t) => t.includes("soft"))).toBe(true);
    expect(terms.some((t) => t.includes("hybrid"))).toBe(true);
    expect(terms.some((t) => t.includes("evaluation"))).toBe(true);
    expect(terms.some((t) => t.includes("societal"))).toBe(true);
    // Original example must not copy existing answers' worked examples.
    expect(JSON.stringify(example)).not.toMatch(
      /Ash-Weaving|Saltspire|Karst Hold/,
    );
  });

  it("only links to live, shipped Codex Cryptica routes", () => {
    const deps = {
      answers: new Set(getAllAnswerSlugs()),
      examples: new Set(getAllExampleSlugs()),
      forPages: new Set(getAllLandingPageSlugs()),
      isGenerator: matchGenerator_slug,
    };
    const allHrefs = [
      ...(CONFIG.primaryAction
        ? [
            CONFIG.primaryAction.href,
            ...(CONFIG.primaryAction.secondary
              ? [CONFIG.primaryAction.secondary.href]
              : []),
          ]
        : []),
      ...CONFIG.pathways.flatMap((pathway) =>
        pathway.links.map((link) => link.href),
      ),
      ...CONFIG.generators.map((tool) => tool.href),
      ...CONFIG.workflow.map((step) => step.recommendedResource.href),
      ...CONFIG.relatedTopics.map((topic) => topic.href),
    ];

    expect(findBrokenMagicHubLinks(allHrefs, deps)).toEqual([]);
  });

  it("rejects unshipped or dead magic links in link validation", () => {
    const deps = {
      answers: new Set(getAllAnswerSlugs()),
      examples: new Set(getAllExampleSlugs()),
      forPages: new Set(getAllLandingPageSlugs()),
      isGenerator: matchGenerator_slug,
    };
    expect(
      findBrokenMagicHubLinks(
        [
          "/answers/how-to-evaluate-a-magic-system",
          "/tools/magic-system-evaluator",
          "/generators/no-such-magic-generator",
          "/generators/magic-system",
        ],
        deps,
      ),
    ).toEqual([
      "/answers/how-to-evaluate-a-magic-system",
      "/tools/magic-system-evaluator",
      "/generators/no-such-magic-generator",
    ]);
  });

  it("keeps links root-relative, unique across pathways and tools, and workflow targets within the hub", () => {
    const pathwayAndToolHrefs = [
      ...CONFIG.pathways.flatMap((pathway) =>
        pathway.links.map((link) => link.href),
      ),
      ...CONFIG.generators.map((tool) => tool.href),
    ];

    for (const href of [
      ...pathwayAndToolHrefs,
      ...CONFIG.relatedTopics.map((topic) => topic.href),
    ]) {
      expect(href.startsWith("/")).toBe(true);
      expect(href.endsWith("/")).toBe(false);
    }

    expect(new Set(pathwayAndToolHrefs).size).toBe(pathwayAndToolHrefs.length);
    const allowed = new Set(pathwayAndToolHrefs);
    expect(CONFIG.workflow.map((step) => step.step)).toEqual([1, 2, 3, 4, 5]);
    for (const step of CONFIG.workflow) {
      expect(allowed.has(step.recommendedResource.href)).toBe(true);
    }
  });

  it("uses British English spelling throughout reader-facing copy", () => {
    const americanisms =
      /\b(?:organiz|recogniz|realiz|specializ|characteriz|apologiz|analyz|color|honor|behavior|rumor|favorite|neighbor|center|theater|catalog(?!ue)|gray|traveled|traveling|canceled|defense|offense|armor)\w*\b/i;
    const match = JSON.stringify(CONFIG).match(americanisms);
    expect(match?.[0] ?? null).toBeNull();
  });

  it("links the original magic system answer and the hub in both directions", () => {
    const originalHref = "/answers/how-do-you-create-an-original-magic-system";
    const creation = CONFIG.pathways.find((p) => p.id === "creation");
    expect(creation?.links.map((link) => link.href)).toContain(originalHref);

    const answer = getAnswer("how-do-you-create-an-original-magic-system");
    expect(answer?.relatedTopics.map((topic) => topic.href)).toContain(
      CONFIG.canonicalPath,
    );
    expect(answer?.discovery?.clusters).toContain("magic-systems");
    expect(
      topicEntries.find((entry) => entry.id === "topic-magic-systems")
        ?.relatedIntents,
    ).toContain("answer-create-original-magic-system");
  });

  it("offers the hard and soft choice before the creation guide", () => {
    const creation = CONFIG.pathways.find(
      (pathway) => pathway.id === "creation",
    );
    const answerHref = "/answers/hard-vs-soft-magic-systems";
    const answer = getAnswer("hard-vs-soft-magic-systems");

    expect(creation?.links[0]).toMatchObject({
      href: answerHref,
      badge: "Choose an Approach",
    });
    expect(answer?.relatedTopics.map((topic) => topic.href)).toContain(
      CONFIG.canonicalPath,
    );
    expect(answer?.discovery?.clusters).toContain("magic-systems");
    expect(answer?.discovery?.relatedIntents).toContain("topic-magic-systems");
    expect(
      topicEntries.find((entry) => entry.id === "topic-magic-systems")
        ?.relatedIntents,
    ).toContain("answer-hard-vs-soft-magic-systems");
  });

  it("registers topic-magic-systems as a live indexable hub in discovery entries", () => {
    const entry = topicEntries.find(
      (candidate) => candidate.id === "topic-magic-systems",
    );
    expect(entry).toMatchObject({
      canonicalPath: "/topics/magic-systems",
      pageKind: "hub",
      userJob: "navigate",
      indexable: true,
      status: "live",
    });
  });

  it("connects the balance answer to the evaluation pathway and its magic siblings (#5758)", () => {
    const evaluation = CONFIG.pathways.find(
      (pathway) => pathway.id === "evaluation-mechanics",
    );
    expect(evaluation?.links.map((link) => link.href)).toContain(
      "/answers/how-do-you-balance-a-magic-system",
    );
    expect(
      topicEntries.find((entry) => entry.id === "topic-magic-systems")
        ?.relatedIntents,
    ).toContain("answer-balance-magic-system");

    const balance = getAnswer("how-do-you-balance-a-magic-system");
    expect(balance?.relatedTopics.map((topic) => topic.href)).toContain(
      CONFIG.canonicalPath,
    );
    expect(balance?.discovery?.relatedIntents).toContain("topic-magic-systems");

    const siblings = {
      "how-do-you-find-loopholes-in-a-magic-system":
        "answer-find-loopholes-in-a-magic-system",
      "how-do-you-design-limitations-for-a-magic-system":
        "answer-magic-system-limitations",
      "what-are-interesting-costs-of-using-magic":
        "answer-interesting-costs-of-using-magic",
    };
    const overlapReasons = new Set<string>();
    for (const [slug, id] of Object.entries(siblings)) {
      expect(balance?.relatedAnswers).toContain(slug);
      expect(getAnswer(slug)?.relatedAnswers).toContain(
        "how-do-you-balance-a-magic-system",
      );
      const overlap = balance?.discovery?.acknowledgedOverlap?.find(
        (entry) => entry.with === id,
      );
      expect(overlap?.reason).toBeTruthy();
      overlapReasons.add(overlap!.reason);
    }
    expect(overlapReasons.size).toBe(3);
  });

  it("leaves the balance intent to the balance answer, not the loopholes answer", () => {
    const loopholes = getAnswer("how-do-you-find-loopholes-in-a-magic-system");
    const intents = [
      loopholes?.discovery?.primaryIntent ?? "",
      ...(loopholes?.discovery?.intentAliases ?? []),
    ];
    expect(intents.some((intent) => /\bbalance\b/.test(intent))).toBe(false);
  });
});

describe("magic systems topic hub JSON-LD", () => {
  it("emits CollectionPage + ItemList and BreadcrumbList without closing script tags", () => {
    const collection = JSON.parse(buildPathwayHubJsonLd(CONFIG));
    expect(collection["@type"]).toBe("CollectionPage");
    expect(collection.url).toBe(
      "https://codexcryptica.com/topics/magic-systems",
    );
    expect(collection.mainEntity["@type"]).toBe("ItemList");
    const expectedItemCount = new Set([
      ...CONFIG.pathways.flatMap((pathway) =>
        pathway.links.map((link) => link.href),
      ),
      ...CONFIG.generators.map((tool) => tool.href),
    ]).size;
    expect(collection.mainEntity.itemListElement).toHaveLength(
      expectedItemCount,
    );

    const crumbs = JSON.parse(buildPathwayHubBreadcrumbJsonLd(CONFIG));
    expect(crumbs["@type"]).toBe("BreadcrumbList");
    expect(crumbs.itemListElement).toHaveLength(4);
    expect(crumbs.itemListElement[2].item).toBe(
      "https://codexcryptica.com/topics",
    );
    expect(crumbs.itemListElement[3].item).toBe(
      "https://codexcryptica.com/topics/magic-systems",
    );

    for (const snippet of [
      buildPathwayHubJsonLd(CONFIG),
      buildPathwayHubBreadcrumbJsonLd(CONFIG),
    ]) {
      expect(snippet).not.toContain("</script>");
    }
  });

  it("deduplicates overlapping pathway and tool links in CollectionPage ItemList", () => {
    const duplicateHref = CONFIG.pathways[0].links[0].href;
    const dupConfig = {
      ...CONFIG,
      generators: [
        ...CONFIG.generators,
        {
          title: "Duplicate Entry",
          href: duplicateHref,
          description: "Repeated entry should appear only once in ItemList.",
        },
      ],
    };

    const collection = JSON.parse(buildPathwayHubJsonLd(dupConfig));
    const urls = collection.mainEntity.itemListElement.map(
      (entry: { item: { url: string } }) => entry.item.url,
    );
    expect(new Set(urls).size).toBe(urls.length);
  });
});

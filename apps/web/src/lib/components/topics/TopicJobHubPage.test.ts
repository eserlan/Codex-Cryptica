import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));
vi.mock("$app/environment", () => ({ browser: false }));

import TopicJobHubPage from "./TopicJobHubPage.svelte";
import { DND_TOPIC_CONFIG } from "#lib/content/topics/dnd.js";
import { CRIME_CAMPAIGNS_TOPIC_CONFIG } from "#lib/content/topics/crime-campaigns.js";

const image = {
  src: "https://assets.codexcryptica.com/topics/example.jpg",
  alt: "An example illustration",
  width: 1600,
  height: 900,
};

describe("TopicJobHubPage", () => {
  it("leads with the primary call to action, then the DM jobs", () => {
    render(TopicJobHubPage, { props: { config: DND_TOPIC_CONFIG } });

    const cta = screen.getByTestId("topic-primary-cta");
    expect(cta.querySelector("a")?.getAttribute("href")).toBe(
      "/tools/session-prep-builder",
    );
    for (const job of DND_TOPIC_CONFIG.jobs) {
      expect(
        screen.getByRole("heading", { level: 2, name: job.heading }),
      ).toBeTruthy();
    }
  });

  it("renders no section for a job with no links", () => {
    const config = {
      ...DND_TOPIC_CONFIG,
      jobs: DND_TOPIC_CONFIG.jobs.slice(0, 1),
    };
    render(TopicJobHubPage, { props: { config } });
    expect(screen.queryByRole("heading", { name: "Run the table" })).toBeNull();
  });

  it("uses the wide canvas and grids job links in compact columns", () => {
    const { container } = render(TopicJobHubPage, {
      props: { config: DND_TOPIC_CONFIG },
    });

    const article = container.querySelector("article") as HTMLElement;
    expect(article.className).toContain("max-w-7xl");
    expect(article.className).not.toContain("max-w-2xl");

    const job = DND_TOPIC_CONFIG.jobs[0];
    const list = document
      .getElementById(`${DND_TOPIC_CONFIG.slug}-${job.id}`)
      ?.querySelector("ul") as HTMLElement;
    expect(list.className).toContain("md:grid-cols-2");
    expect(list.className).toContain("xl:grid-cols-3");
    expect(list.querySelectorAll("li")).toHaveLength(job.links.length);
  });

  it("keeps the job navigation anchors pointing at their sections", () => {
    render(TopicJobHubPage, { props: { config: DND_TOPIC_CONFIG } });

    const nav = screen.getByRole("navigation", { name: "DM jobs" });
    for (const job of DND_TOPIC_CONFIG.jobs) {
      const anchor = nav.querySelector(
        `a[href="#${DND_TOPIC_CONFIG.slug}-${job.id}"]`,
      );
      expect(anchor).toBeTruthy();
      expect(
        document.getElementById(`${DND_TOPIC_CONFIG.slug}-${job.id}`),
      ).toBeTruthy();
    }
  });

  it("renders the hero image when the config sets one", () => {
    const { container } = render(TopicJobHubPage, {
      props: { config: { ...DND_TOPIC_CONFIG, heroImage: image } },
    });

    const hero = container.querySelector("header img");
    expect(hero?.getAttribute("src")).toBe(image.src);
    expect(hero?.getAttribute("alt")).toBe(image.alt);
    expect(hero?.getAttribute("width")).toBe("1600");
  });

  it("renders no hero image when the config has none", () => {
    const { container } = render(TopicJobHubPage, {
      props: { config: { ...DND_TOPIC_CONFIG, heroImage: undefined } },
    });
    expect(container.querySelector("header img")).toBeNull();
  });

  it("renders the worked-example figure when the funnel has an image", () => {
    render(TopicJobHubPage, {
      props: {
        config: {
          ...DND_TOPIC_CONFIG,
          funnel: { ...DND_TOPIC_CONFIG.funnel, image },
        },
      },
    });

    const figure = screen.getByTestId("topic-funnel-image");
    expect(figure.tagName).toBe("FIGURE");
    const img = figure.querySelector("img");
    expect(img?.getAttribute("src")).toBe(image.src);
    expect(img?.getAttribute("alt")).toBe(image.alt);
    expect(img?.getAttribute("loading")).toBe("lazy");
  });

  it("renders no worked-example figure when the funnel has no image", () => {
    render(TopicJobHubPage, {
      props: {
        config: {
          ...DND_TOPIC_CONFIG,
          funnel: { ...DND_TOPIC_CONFIG.funnel, image: undefined },
        },
      },
    });
    expect(screen.queryByTestId("topic-funnel-image")).toBeNull();
  });

  it("shows both crime campaign illustrations", () => {
    const { container } = render(TopicJobHubPage, {
      props: { config: CRIME_CAMPAIGNS_TOPIC_CONFIG },
    });

    expect(container.querySelector("header img")?.getAttribute("src")).toBe(
      CRIME_CAMPAIGNS_TOPIC_CONFIG.heroImage.src,
    );
    expect(
      screen
        .getByTestId("topic-funnel-image")
        .querySelector("img")
        ?.getAttribute("src"),
    ).toBe(CRIME_CAMPAIGNS_TOPIC_CONFIG.funnel.image.src);
  });
});

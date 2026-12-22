import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import { setupVaultPage } from "./test-helpers";

const ORACLE_PROXY =
  /^https?:\/\/(?:localhost:8787|oracle-proxy\.espen-erlandsen\.workers\.dev)(?:\/|$)/;
const CANARY_GM_SECRET = "CANARY_GM_SECRET_BLACK_SPIRE_991";
const PUBLISHED_SECRET = "Tobiah wants the mill to fail";
const VIEWPORTS = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "phone-390", width: 390, height: 844 },
] as const;

interface MockState {
  failNextStatus: number;
  turnCalls: number;
  soloTurnCalls: number;
  oocCalls: number;
  lastTurnPrompt: string;
}

function emptyPatch() {
  return {
    visiblePatch: {
      objectives: { add: [], update: [], removeIds: [] },
      activeCharacters: { add: [], update: [], removeIds: [] },
      knownFacts: { add: [], update: [], removeIds: [] },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: { add: [], update: [], removeIds: [] },
      gmThreads: { add: [], update: [], removeIds: [] },
    },
    revealSecretIds: [],
    provisionalFacts: [],
    sourceRecordIds: [],
    revealScenarioIds: [],
    elaborateScenarios: [],
  };
}

function extractPromptText(postData: Record<string, unknown> | null): string {
  if (!postData) return "";
  return JSON.stringify(postData);
}

function unescapePromptJson(promptText: string): string {
  return promptText.replace(/\\+"/g, '"');
}

function extractOpenThreadId(promptText: string): string | null {
  const unescaped = unescapePromptJson(promptText);
  const marker = '"GM-ONLY open emergent thread targets":[';
  const idx = unescaped.indexOf(marker);
  if (idx === -1) return null;
  const slice = unescaped.slice(idx + marker.length, idx + marker.length + 600);
  const match = slice.match(/"id"\s*:\s*"([^"]+)"/);
  return match?.[1] ?? null;
}

function matchesCurrentAction(promptText: string, needle: string): boolean {
  const unescaped = unescapePromptJson(promptText);
  const matches = [...unescaped.matchAll(/"playerAction"\s*:\s*"([^"]*)"/g)];
  const last = matches.at(-1)?.[1] ?? "";
  return last.includes(needle);
}

function buildOocPayload() {
  return {
    answer:
      "Ferryman Orin handed you the brass ferry token to cross to the harbor bell.",
    classification: "established",
    decisions: [],
  };
}

function buildConsequentialTurn() {
  const base = emptyPatch();
  return {
    ...base,
    kind: "complete",
    narration:
      "Ferryman Orin presses a brass ferry token into your palm and nods toward the harbor bell shrouded in mist.",
    visiblePatch: {
      location: { text: "Saltquay Ferry Landing", source: "provisional" },
      situation: {
        text: "Fog presses against the breakwater while the harbor bell hangs silent.",
        source: "provisional",
      },
      objectives: {
        add: [{ text: "Restore the harbor bell", source: "provisional" }],
        update: [],
        removeIds: [],
      },
      activeCharacters: {
        add: [
          {
            text: "Ferryman Orin watches the tide from the weathered pier.",
            source: "provisional",
          },
        ],
        update: [],
        removeIds: [],
      },
      knownFacts: {
        add: [
          {
            text: "The brass ferry token is held by you.",
            source: "provisional",
          },
          {
            text: "The harbor bell rope was cut during the midnight squall.",
            source: "provisional",
          },
        ],
        update: [],
        removeIds: [],
      },
      relationships: { add: [], update: [], removeIds: [] },
    },
    hiddenPatch: {
      secrets: {
        add: [
          {
            text: `Hidden ledger note: ${CANARY_GM_SECRET}`,
            status: "hidden",
          },
        ],
        update: [],
        removeIds: [],
      },
      gmThreads: {
        add: [
          {
            text: `Secret conspiracy: ${CANARY_GM_SECRET}`,
            status: "hidden",
          },
        ],
        update: [],
        removeIds: [],
      },
    },
    provisionalFacts: [
      {
        kind: "person",
        name: "Ferryman Orin",
        summary: "Keeps the lantern ferry across Saltquay channel.",
        visibility: "player-visible",
      },
      {
        kind: "clue",
        name: "Cut harbor bell rope",
        summary:
          "Frayed cleanly beneath the timber housing to silence the warning.",
        visibility: "player-visible",
      },
      {
        kind: "item",
        name: "brass ferry token",
        summary: "The brass ferry token is held by you.",
        visibility: "player-visible",
      },
      {
        kind: "clue",
        name: "Harbor master cipher",
        summary: CANARY_GM_SECRET,
        visibility: "gm-only",
      },
    ],
    causalCommitments: [
      {
        kind: "action",
        commitmentClass: "supporting-explanation",
        subject: "harbor bell sabotage",
        summary: "Someone cut the bell rope before the midnight tide.",
      },
    ],
    timeAdvance: {
      minutes: 15,
      cause: "Talking with Ferryman Orin at Saltquay landing.",
      developments: [],
    },
    suggestedActions: [
      "Ring the harbor bell",
      "Question Ferryman Orin about the rope",
      "Check the mooring chains",
    ],
  };
}

function buildCompletionTurn(threadId: string | null) {
  const base = emptyPatch();
  return {
    ...base,
    kind: "complete",
    narration:
      "You haul the spare line and ring the harbor bell. Its brass toll cuts cleanly through the fog.",
    visiblePatch: {
      ...base.visiblePatch,
      knownFacts: {
        add: [
          {
            text: "The harbor bell rings clear across Saltquay channel.",
            source: "provisional",
          },
        ],
        update: [],
        removeIds: [],
      },
    },
    ...(threadId
      ? {
          threadOutcomes: [
            {
              threadId,
              goal: "Restore the harbor bell",
              result: "achieved",
              reason: "You rang the harbor bell and cleared the harbor fog.",
              unresolvedConsequences: ["Find who cut the bell rope"],
            },
          ],
        }
      : {}),
    suggestedActions: [
      "Search the bell tower loft",
      "Report back to Ferryman Orin",
      "Follow the skiff tracks south",
    ],
  };
}

function buildFullGmTurn() {
  const base = emptyPatch();
  return {
    ...base,
    kind: "complete",
    narration:
      "Inside the rain-slick mill gate, you find a ledger page naming Clerk Aldric beside the sluice repairs.",
    visiblePatch: {
      ...base.visiblePatch,
      knownFacts: {
        add: [
          {
            text: "The mill gate ledger names Clerk Aldric beside the sluice repairs.",
            source: "provisional",
          },
        ],
        update: [],
        removeIds: [],
      },
    },
    suggestedActions: [
      "Question Clerk Aldric",
      "Inspect the sluice wheel",
      "Return to the ferry landing",
    ],
  };
}

function buildOpeningTurn() {
  const base = emptyPatch();
  return {
    ...base,
    kind: "complete",
    narration:
      "Cold rain sweeps across Saltquay landing. A lone lantern sways above the moored ferry.",
    visiblePatch: {
      ...base.visiblePatch,
      location: { text: "Saltquay Ferry Landing", source: "provisional" },
      situation: {
        text: "A damp evening settles over the harbor pier.",
        source: "provisional",
      },
    },
    suggestedActions: [
      "Talk to Ferryman Orin about the harbor bell",
      "Inspect the lantern post",
      "Watch the moored skiff",
    ],
  };
}

function chooseResponsePayload(promptText: string, state: MockState): string {
  const unescaped = unescapePromptJson(promptText);
  if (unescaped.includes('Return compact JSON only: {"answer"')) {
    state.oocCalls += 1;
    return JSON.stringify(buildOocPayload());
  }
  state.turnCalls += 1;
  if (promptText.includes("Act as the adventure GM")) {
    state.soloTurnCalls += 1;
  }
  state.lastTurnPrompt = promptText;
  if (matchesCurrentAction(promptText, "Ring the harbor bell")) {
    return JSON.stringify(buildCompletionTurn(extractOpenThreadId(promptText)));
  }
  if (matchesCurrentAction(promptText, "Inspect the mill gate")) {
    return JSON.stringify(buildFullGmTurn());
  }
  if (matchesCurrentAction(promptText, "Talk to Ferryman Orin")) {
    return JSON.stringify(buildConsequentialTurn());
  }
  return JSON.stringify(buildOpeningTurn());
}

async function fulfillAiRoute(route: Route, state: MockState): Promise<void> {
  if (state.failNextStatus > 0) {
    const status = state.failNextStatus;
    state.failNextStatus = 0;
    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({
        error: { message: "Temporary provider failure" },
      }),
    });
    return;
  }
  let postData: Record<string, unknown> | null;
  try {
    postData = route.request().postDataJSON() as Record<string, unknown>;
  } catch {
    postData = null;
  }
  const text = chooseResponsePayload(extractPromptText(postData), state);
  const id = `int-${state.turnCalls}-${state.oocCalls}`;

  if (postData?.stream === true) {
    const sse =
      `data: ${JSON.stringify({ type: "started" })}\n\n` +
      `data: ${JSON.stringify({ type: "complete", id, text })}\n\n`;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream; charset=utf-8",
      body: sse,
    });
    return;
  }
  if (postData && "input" in postData) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ id, text }),
    });
    return;
  }
  const url = route.request().url();
  if (url.includes("alt=sse")) {
    const sse = `data: ${JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    })}\n\n`;
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream; charset=utf-8",
      body: sse,
    });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      content: text,
      modelKey: "mock-solo",
      candidates: [{ content: { parts: [{ text }] } }],
    }),
  });
}

async function installSoloAiMock(page: Page): Promise<MockState> {
  const state: MockState = {
    failNextStatus: 0,
    turnCalls: 0,
    soloTurnCalls: 0,
    oocCalls: 0,
    lastTurnPrompt: "",
  };
  await page.addInitScript(() => {
    (
      window as unknown as { __SHARED_GEMINI_KEY__?: string }
    ).__SHARED_GEMINI_KEY__ = "mock-api-key";
  });
  await page.route(ORACLE_PROXY, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/session") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          token: "e2e-solo-token",
          expiresAt: Date.now() + 3600_000,
        }),
      });
      return;
    }
    await fulfillAiRoute(route, state);
  });
  await page.route("**/v1beta/**", async (route) => {
    const url = route.request().url().toLowerCase();
    if (!url.includes("generatecontent") && !url.includes("interactions")) {
      await route.continue();
      return;
    }
    await fulfillAiRoute(route, state);
  });
  return state;
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function assertNoCanary(target: Locator, secret: string): Promise<void> {
  await expect(target).not.toContainText(secret);
}

async function submitSoloAction(page: Page, actionText: string): Promise<void> {
  await page.getByTestId("solo-composer-input").fill(actionText);
  await page.getByTestId("solo-composer-submit").click();
}

async function selectSoloMode(
  page: Page,
  mode: "play" | "ooc",
  phone: boolean,
): Promise<void> {
  if (phone) {
    await page.getByTestId("adventure-mobile-mode-trigger").click();
    await page.getByTestId(`adventure-mobile-mode-${mode}`).click();
    return;
  }
  await page.getByTestId(`solo-mode-${mode}`).click();
}

async function startNewSoloAdventure(
  page: Page,
  title: string,
  character: string,
  premise: string,
): Promise<void> {
  await page.getByTestId("solo-action-start-new").click();
  await page.getByTestId("solo-start-character-name").fill(character);
  await page.getByTestId("solo-start-premise").fill(premise);
  const options = page.getByTestId("solo-start-options");
  if ((await options.getAttribute("open")) === null) {
    await options.locator("summary").click();
  }
  await page.getByTestId("solo-start-title").fill(title);
  await page.getByTestId("solo-start-ai-disclosure-checkbox").check();
  await page.getByTestId("solo-start-submit").click();
  await expect(page.getByTestId("solo-session-view")).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId("solo-turn-count")).toContainText("1 turn", {
    timeout: 20_000,
  });
}

test.describe("Solo Adventure Journey (#6113)", () => {
  test.beforeEach(async () => {
    test.setTimeout(90_000);
  });

  for (const viewport of VIEWPORTS) {
    test(`fresh device start, turn, Ask GM, journal, reload, and completion at ${viewport.name}`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      await installSoloAiMock(page);

      await page.goto("/play/solo");
      await expect(page.getByTestId("solo-adventure-layout")).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId("graph-canvas")).toHaveCount(0);
      await assertNoHorizontalOverflow(page);

      await startNewSoloAdventure(
        page,
        "Bell of Saltquay",
        "Kestrel",
        "Investigate why the Saltquay harbor bell fell silent.",
      );
      await assertNoHorizontalOverflow(page);

      const sessionView = page.getByTestId("solo-session-view");
      await submitSoloAction(
        page,
        "Talk to Ferryman Orin about the harbor bell",
      );
      await expect(page.getByTestId("solo-turn-count")).toContainText(
        "2 turns",
        {
          timeout: 20_000,
        },
      );
      await expect(sessionView).toContainText("brass ferry token");
      await assertNoCanary(sessionView, CANARY_GM_SECRET);

      const elapsedBeforeOoc = (
        await page.getByTestId("solo-elapsed-time").textContent()
      )?.trim();
      await selectSoloMode(page, "ooc", viewport.name.startsWith("phone-"));
      await submitSoloAction(page, "What did Ferryman Orin hand me?");
      await expect(page.getByTestId("solo-ooc-exchange")).toBeVisible({
        timeout: 20_000,
      });
      await expect(page.getByTestId("solo-ooc-exchange")).toContainText(
        "brass ferry token",
      );
      await expect(page.getByTestId("solo-turn-count")).toContainText(
        "2 turns",
      );
      if (elapsedBeforeOoc) {
        await expect(page.getByTestId("solo-elapsed-time")).toContainText(
          elapsedBeforeOoc,
        );
      }
      await assertNoCanary(sessionView, CANARY_GM_SECRET);

      await page.getByTestId("solo-journal-trigger").click();
      const dialog = page.getByTestId("solo-journal-dialog");
      await expect(dialog).toBeVisible();
      await assertNoCanary(dialog, CANARY_GM_SECRET);
      await expect(dialog.locator("a")).toHaveCount(0);

      const orinToggle = dialog.getByRole("button", { name: /Ferryman Orin/i });
      await expect(orinToggle).toBeVisible();
      await orinToggle.click();
      await expect(dialog).toContainText("lantern ferry");

      await page.getByTestId("solo-journal-tab-character").click();
      await expect(page.getByTestId("solo-character-inventory")).toContainText(
        "brass ferry token",
      );
      await assertNoCanary(dialog, CANARY_GM_SECRET);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      await page.reload();
      await expect(page.getByTestId("solo-action-continue")).toBeVisible({
        timeout: 20_000,
      });
      await page.getByTestId("solo-action-continue").click();
      await expect(page.getByTestId("solo-turn-count")).toContainText(
        "2 turns",
        {
          timeout: 20_000,
        },
      );
      await expect(sessionView).toContainText("Ferryman Orin");
      await assertNoCanary(sessionView, CANARY_GM_SECRET);

      await selectSoloMode(page, "play", viewport.name.startsWith("phone-"));
      await submitSoloAction(page, "Ring the harbor bell");
      const completionPanel = page.getByTestId("solo-completion-panel");
      await expect(completionPanel).toBeVisible({ timeout: 20_000 });
      await assertNoCanary(completionPanel, CANARY_GM_SECRET);
      await expect(page.getByTestId("solo-turn-count")).toContainText(
        "3 turns",
      );

      const continuationButton = completionPanel
        .locator('[data-testid^="solo-completion-launch-"]')
        .first();
      if ((await continuationButton.count()) > 0) {
        await continuationButton.click();
      } else {
        await page.getByTestId("solo-completion-continue").click();
      }
      await expect(completionPanel).toHaveCount(0, { timeout: 20_000 });
      await expect(page.getByTestId("solo-turn-count")).toContainText(
        "3 turns",
      );
      await assertNoCanary(sessionView, CANARY_GM_SECRET);
    });
  }

  test("published package launch and round-trip switch to full AI GM", async ({
    page,
  }) => {
    await installSoloAiMock(page);
    await page.goto("/play/solo");
    await page.getByTestId("solo-action-choose-adventure").click();
    await expect(page.getByTestId("solo-catalog-packages")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-catalog-premises")).toBeVisible();
    await expect(
      page.getByTestId("solo-package-card-the-last-grind"),
    ).toContainText("Playable package");
    await expect(page.getByTestId("solo-adventure-catalog")).not.toContainText(
      PUBLISHED_SECRET,
    );

    await page.getByTestId("solo-catalog-ai-disclosure-checkbox").check();
    await page.getByTestId("solo-catalog-play-the-last-grind").click();
    await expect(page.getByTestId("solo-session-view")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-turn-count")).toContainText("1 turn", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-session-view")).not.toContainText(
      PUBLISHED_SECRET,
    );

    const draft = "Hold the lantern steady";
    await page.getByTestId("solo-composer-input").fill(draft);
    await page.getByTestId("solo-secondary-menu-trigger").click();
    await page.getByTestId("solo-menu-open-full-gm").click();
    await expect(page.getByTestId("solo-full-gm-confirm-dialog")).toBeVisible();
    await page.getByTestId("solo-full-gm-stay").click();
    await expect(page.getByTestId("solo-composer-input")).toHaveValue(draft);

    await page.getByTestId("solo-secondary-menu-trigger").click();
    await page.getByTestId("solo-menu-open-full-gm").click();
    await page.getByTestId("solo-full-gm-confirm").click();

    await page.waitForURL(/\/adventure\?.*from=solo/, { timeout: 20_000 });
    const fullGmUrl = new URL(page.url());
    const vaultId = fullGmUrl.searchParams.get("vault");
    const sessionId = fullGmUrl.searchParams.get("session");
    expect(vaultId).toBeTruthy();
    expect(sessionId).toBeTruthy();

    await expect(page.getByTestId("adventure-play-surface")).toBeVisible({
      timeout: 20_000,
    });
    await page
      .locator(
        "textarea#adventure-composer-input, [data-testid='adventure-action-dock'] textarea",
      )
      .first()
      .fill("Inspect the mill gate");
    await page.getByTestId("adventure-submit-button").click();
    await expect(page.getByTestId("adventure-play-surface")).toContainText(
      "Clerk Aldric",
      { timeout: 20_000 },
    );

    await page.getByTestId("adventure-return-to-solo").click();
    await page.waitForURL(/\/play\/solo/, { timeout: 20_000 });
    await expect(page.getByTestId("solo-turn-count")).toContainText("2 turns", {
      timeout: 20_000,
    });

    await page.reload();
    await expect(page.getByTestId("solo-session-view")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-turn-count")).toContainText("2 turns", {
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-session-view")).toContainText(
      "Clerk Aldric",
    );
    await expect(page.getByTestId("solo-session-view")).not.toContainText(
      PUBLISHED_SECRET,
    );
    const soloUrl = new URL(page.url());
    expect(soloUrl.searchParams.get("session")).toBe(sessionId);
  });

  test("public generator handoff uses clean pending URL and resumes without duplicate generation", async ({
    page,
  }) => {
    const aiState = await installSoloAiMock(page);
    await page.goto("/generators/adventure-generator");
    const generateBtn = page
      .getByRole("button", { name: /^Generate\b/i })
      .first();
    await expect(generateBtn).toBeVisible({ timeout: 20_000 });
    await generateBtn.click();

    const playSoloBtn = page.getByTestId("play-adventure-solo");
    await expect(playSoloBtn).toBeVisible({ timeout: 20_000 });
    await playSoloBtn.click();

    await page.waitForURL(/\/play\/solo\?launch=pending$/, { timeout: 20_000 });
    const handoffUrl = new URL(page.url());
    expect([...handoffUrl.searchParams.keys()]).toEqual(["launch"]);

    await expect(page.getByTestId("solo-consent-launch-card")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByTestId("solo-catalog-ai-disclosure-checkbox").check();
    await page.getByTestId("solo-consent-continue").click();

    await expect(page.getByTestId("solo-session-view")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-turn-count")).toContainText("1 turn", {
      timeout: 20_000,
    });
    const callsAfterLaunch = aiState.soloTurnCalls;
    expect(callsAfterLaunch).toBe(1);
    await page.waitForURL(/\/play\/solo\?vault=.*&session=/, {
      timeout: 10_000,
    });

    await page.reload();
    await expect(page.getByTestId("solo-session-view")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-turn-count")).toContainText("1 turn", {
      timeout: 20_000,
    });
    expect(aiState.soloTurnCalls).toBe(callsAfterLaunch);
  });

  test("classic vault isolation, retry recovery, storage rejection, and classic route compatibility", async ({
    page,
  }) => {
    const aiState = await installSoloAiMock(page);
    await setupVaultPage(page);

    await page.goto("/play/solo");
    await startNewSoloAdventure(
      page,
      "Jetty Crossing",
      "Rowan",
      "Reach the beacon tower beyond the jetty.",
    );

    aiState.failNextStatus = 500;
    const retryDraft = "Climb the stone jetty";
    await submitSoloAction(page, retryDraft);
    await expect(page.getByTestId("solo-adventure-recovery")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-composer-input")).toHaveValue(
      retryDraft,
    );

    const callsBeforeRetry = aiState.turnCalls;
    await page.getByTestId("solo-recovery-retry").click();
    await expect(page.getByTestId("solo-turn-count")).toContainText("2 turns", {
      timeout: 20_000,
    });
    expect(aiState.turnCalls).toBe(callsBeforeRetry + 1);

    await page.evaluate(() => {
      const original = FileSystemFileHandle.prototype.createWritable;
      (
        window as unknown as { __restoreCreateWritable?: () => void }
      ).__restoreCreateWritable = () => {
        FileSystemFileHandle.prototype.createWritable = original;
      };
      FileSystemFileHandle.prototype.createWritable = async function () {
        const err = new Error("Quota exceeded");
        err.name = "QuotaExceededError";
        throw err;
      };
    });
    await submitSoloAction(page, "Inspect the jetty bollards");
    await expect(page.getByTestId("solo-unsaved-indicator")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByTestId("solo-adventure-recovery")).toBeVisible({
      timeout: 20_000,
    });
    await page.evaluate(() => {
      (
        window as unknown as { __restoreCreateWritable?: () => void }
      ).__restoreCreateWritable?.();
    });

    await page.goto("/play");
    await expect(page.getByTestId("play-solo-adventure")).toBeVisible({
      timeout: 15_000,
    });
    await page.goto("/dice");
    await expect(page.locator("main")).toBeVisible({ timeout: 15_000 });
    await page.goto("/adventure");
    await expect(page.locator("main")).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("Solo adventure on a phone", () => {
  test.use({
    viewport: { width: 412, height: 700 },
    hasTouch: true,
    isMobile: true,
  });

  test("a long story scrolls by touch and never pushes the composer away", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await installSoloAiMock(page);
    await page.goto("/play/solo");
    await startNewSoloAdventure(
      page,
      "Long Tide",
      "Mara Vale",
      "The harbor bell stopped ringing before dusk.",
    );
    const turnCount = page.getByTestId("solo-session-status");
    for (let turn = 2; turn <= 6; turn += 1) {
      await submitSoloAction(page, `I look along the pier, stretch ${turn}.`);
      await expect(turnCount).toContainText(`${turn} turns`, {
        timeout: 20_000,
      });
    }

    const story = page.getByTestId("solo-session-transcript");
    const fromEnd = () =>
      story.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    // The page is exactly one screen tall; only the story inside it is longer.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      ),
    ).toBeLessThanOrEqual(1);
    expect(
      await story.evaluate((el) => el.scrollHeight - el.clientHeight),
    ).toBeGreaterThan(200);
    // The newest reply is followed, with the message box still in reach.
    await expect.poll(fromEnd).toBeLessThanOrEqual(64);
    await expect(page.getByTestId("solo-composer-input")).toBeInViewport({
      ratio: 1,
    });
    // A finished turn leaves the suggestions in reach, not a focused field.
    await expect(page.getByTestId("solo-composer-input")).not.toBeFocused();
    await expect(
      page.getByTestId("solo-suggestions-sheet-trigger"),
    ).toBeInViewport({ ratio: 1 });

    const libraryButton = page.getByTestId("solo-exit-to-library");
    await libraryButton.focus();
    for (let tab = 0; tab < 20; tab += 1) {
      if (await story.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press("Tab");
    }
    await expect(story).toBeFocused();
    await expect.poll(fromEnd).toBeLessThanOrEqual(64);
    await page.keyboard.press("PageUp");
    await expect.poll(fromEnd).toBeGreaterThan(150);

    const cdp = await page.context().newCDPSession(page);
    // Real touch events: a synthesized scroll gesture is a no-op in headless.
    const swipe = async (from: number, to: number) => {
      const send = (
        type: "touchStart" | "touchMove" | "touchEnd",
        y?: number,
      ) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: y === undefined ? [] : [{ x: 200, y }],
        });
      await send("touchStart", from);
      for (let step = 1; step <= 10; step += 1) {
        await send("touchMove", from + ((to - from) * step) / 10);
        await page.waitForTimeout(16);
      }
      await send("touchEnd");
    };
    await swipe(250, 520);
    await expect.poll(fromEnd).toBeGreaterThan(150);
    // How far one swipe carries depends on momentum, so swipe until the end.
    await expect(async () => {
      await swipe(520, 150);
      await expect.poll(fromEnd, { timeout: 1_000 }).toBeLessThanOrEqual(64);
    }).toPass({ timeout: 10_000 });
    await expect(page.getByTestId("solo-composer-submit")).toBeInViewport({
      ratio: 1,
    });
  });
});

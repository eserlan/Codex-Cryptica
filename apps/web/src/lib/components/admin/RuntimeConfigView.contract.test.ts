/**
 * Cross-layer contract: the Flags tab drives the real worker admin router
 * through `RuntimeConfigService`, backed by an in-memory KV and R2 bucket.
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import RuntimeConfigView from "./RuntimeConfigView.svelte";
import { RuntimeConfigService } from "#lib/services/admin/runtime-config.js";
import {
  DEFAULT_FEATURE_FLAGS,
  FeatureFlagsStore,
} from "#lib/stores/feature-flags.svelte.js";
import { handleAdminRoutes } from "../../../../../workers/oracle-proxy/src/admin-routes";
import {
  DEFAULT_FEATURE_FLAGS as WORKER_FLAG_DEFAULTS,
  handleFeatureFlagsRequest,
} from "../../../../../workers/oracle-proxy/src/feature-flags";
import type { AdminArtworkEnv } from "../../../../../workers/oracle-proxy/src/admin-artwork-http";
import type { Env } from "../../../../../workers/oracle-proxy/src/env";
import { Bucket } from "../../../../../workers/oracle-proxy/src/__tests__/r2-memory-bucket";

const TOKEN = "admin-secret";

function setup(seed: Record<string, string> = {}) {
  const store = new Map<string, { value: string; metadata: unknown }>(
    Object.entries(seed).map(([k, value]) => [k, { value, metadata: null }]),
  );
  const kv = {
    get: async (key: string) => store.get(key)?.value ?? null,
    getWithMetadata: async (key: string) =>
      store.get(key) ?? { value: null, metadata: null },
    put: vi.fn(
      async (key: string, value: string, options?: { metadata?: unknown }) => {
        store.set(key, { value, metadata: options?.metadata ?? null });
      },
    ),
  };
  const env = {
    BUCKET: new Bucket(),
    CLOUD_BACKUP_ADMIN_TOKEN: TOKEN,
    FEATURE_FLAGS: kv,
  } as unknown as AdminArtworkEnv;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    return (await handleAdminRoutes(
      new Request(url, init),
      env,
      url.pathname,
    ))!;
  }) as typeof fetch;
  const onbusychange = vi.fn();
  render(RuntimeConfigView, {
    props: {
      service: new RuntimeConfigService(fetchImpl, "https://w.test"),
      token: TOKEN,
      onbusychange,
    },
  });
  const stored = (key: string) => JSON.parse(store.get(key)?.value ?? "{}");
  return { env, kv, store, stored, onbusychange };
}

const flag = (env: string) =>
  screen.findByRole("switch", {
    name: `npcAncestryConflicts in ${env}`,
  }) as Promise<HTMLInputElement>;

describe("runtime flags and variables tab", () => {
  it("aborts the initial config request when the view unmounts", async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const view = render(RuntimeConfigView, {
      props: {
        service: new RuntimeConfigService(fetchImpl, "https://w.test"),
        token: TOKEN,
      },
    });

    await waitFor(() => expect(requestSignal).toBeDefined());
    view.unmount();

    expect(requestSignal?.aborted).toBe(true);
  });

  it("turns a flag on in one environment only, then resets it", async () => {
    const { stored, onbusychange } = setup();
    await fireEvent.click(await flag("Production"));
    await screen.findByText(
      "Saved. npcAncestryConflicts is now on in Production.",
    );
    expect((await flag("Production")).checked).toBe(true);
    expect((await flag("Staging")).checked).toBe(false);
    expect(stored("flags:prod")).toEqual({ npcAncestryConflicts: true });
    expect(stored("flags:staging")).toEqual({});
    expect(onbusychange.mock.calls).toEqual([[true], [false]]);

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Reset npcAncestryConflicts in Production to default",
      }),
    );
    await waitFor(async () =>
      expect((await flag("Production")).checked).toBe(false),
    );
    expect(stored("flags:prod")).toEqual({});
  });

  it("saves a number and a choice without losing the earlier one", async () => {
    const { stored } = setup();
    const limit = await screen.findByLabelText(
      "feedbackHourlyLimit in Staging",
    );
    await fireEvent.input(limit, { target: { value: "9" } });
    await fireEvent.submit(limit.closest("form")!);
    await screen.findByText("Saved. feedbackHourlyLimit is now 9 in Staging.");

    await fireEvent.change(
      screen.getByLabelText("artworkImageModel in Staging"),
      { target: { value: "gpt-image-2.6-flare" } },
    );
    await screen.findByText(/artworkImageModel is now gpt-image-2.6-flare/);
    expect(stored("vars:staging")).toEqual({
      feedbackHourlyLimit: 9,
      artworkImageModel: "gpt-image-2.6-flare",
    });
  });

  it("keeps showing the saved value when a save fails", async () => {
    const { kv } = setup();
    kv.put.mockRejectedValue(new Error("KV down"));
    await fireEvent.click(await flag("Production"));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Nothing was changed",
    );
    expect((await flag("Production")).checked).toBe(false);
  });

  it("refuses an out-of-range number and says why", async () => {
    const { kv } = setup();
    const limit = await screen.findByLabelText(
      "feedbackHourlyLimit in Production",
    );
    await fireEvent.input(limit, { target: { value: "500" } });
    await fireEvent.submit(limit.closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "not allowed",
    );
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("asks for a reload after someone else saved, and recovers", async () => {
    const { store } = setup();
    await flag("Production");
    store.set("flags:prod", {
      value: '{"adventureArtwork":false}',
      metadata: { updatedAt: "2999-01-01T00:00:00.000Z" },
    });
    await fireEvent.click(await flag("Production"));
    expect((await screen.findByRole("alert")).textContent).toContain("Reload");
    await fireEvent.click(
      screen.getByRole("button", { name: "Reload settings" }),
    );
    await waitFor(() =>
      expect(
        (
          screen.getByRole("switch", {
            name: "adventureArtwork in Production",
          }) as HTMLInputElement
        ).checked,
      ).toBe(false),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("gives shared flags the same default in the worker and the web app", () => {
    expect(WORKER_FLAG_DEFAULTS).toMatchObject(DEFAULT_FEATURE_FLAGS);
  });

  it("propagates artworkCueInspector from Admin UI through KV and /api/flags to FeatureFlagsStore", async () => {
    const { env, stored } = setup();
    const toggle = (await screen.findByRole("switch", {
      name: "artworkCueInspector in Staging",
    })) as HTMLInputElement;
    expect(toggle.checked).toBe(false);

    await fireEvent.click(toggle);
    await screen.findByText("Saved. artworkCueInspector is now on in Staging.");
    expect(toggle.checked).toBe(true);
    expect(stored("flags:staging")).toEqual({ artworkCueInspector: true });
    expect(stored("flags:prod")).toEqual({});

    const flagsFetch = (async (input: string, init?: RequestInit) =>
      handleFeatureFlagsRequest(
        new Request(input, init),
        env as unknown as Env,
      )) satisfies (input: string, init?: RequestInit) => Promise<Response>;

    const stagingStore = new FeatureFlagsStore({
      fetchFn: flagsFetch,
      storage: null,
      resolveProxyUrl: () => "https://w.test",
      isStaging: () => true,
      isOnline: () => true,
      readBuildEnv: () => undefined,
    });
    const prodStore = new FeatureFlagsStore({
      fetchFn: flagsFetch,
      storage: null,
      resolveProxyUrl: () => "https://w.test",
      isStaging: () => false,
      isOnline: () => true,
      readBuildEnv: () => undefined,
    });

    await expect(stagingStore.refresh()).resolves.toBe(true);
    await expect(prodStore.refresh()).resolves.toBe(true);
    expect(stagingStore.isEnabled("artworkCueInspector")).toBe(true);
    expect(prodStore.isEnabled("artworkCueInspector")).toBe(false);

    await fireEvent.click(
      screen.getByRole("button", {
        name: "Reset artworkCueInspector in Staging to default",
      }),
    );
    await waitFor(async () =>
      expect(
        (
          screen.getByRole("switch", {
            name: "artworkCueInspector in Staging",
          }) as HTMLInputElement
        ).checked,
      ).toBe(false),
    );
    expect(stored("flags:staging")).toEqual({});

    await expect(stagingStore.refresh()).resolves.toBe(true);
    expect(stagingStore.isEnabled("artworkCueInspector")).toBe(false);
  });

  it("adds trimmed names in Staging without affecting Production, removes names, and resets", async () => {
    const { stored } = setup();
    const row = await screen.findByTestId("config-row-extraAvoidedNames");
    const input = within(row).getByLabelText(
      "extraAvoidedNames in Staging",
    ) as HTMLInputElement;
    const addButton = within(row).getByRole("button", {
      name: "Add name to extraAvoidedNames in Staging",
    });

    await fireEvent.input(input, { target: { value: "  Bram  " } });
    await fireEvent.click(addButton);
    await screen.findByText("Saved. extraAvoidedNames is now Bram in Staging.");
    expect(input.value).toBe("");

    await fireEvent.input(input, { target: { value: "Oakhill-West" } });
    await fireEvent.submit(input.closest("form")!);
    await screen.findByText(
      "Saved. extraAvoidedNames is now Bram, Oakhill-West in Staging.",
    );

    await fireEvent.input(input, { target: { value: "D'Arcy" } });
    await fireEvent.click(addButton);
    await screen.findByText(
      "Saved. extraAvoidedNames is now Bram, Oakhill-West, D'Arcy in Staging.",
    );

    expect(stored("vars:staging")).toEqual({
      extraAvoidedNames: ["Bram", "Oakhill-West", "D'Arcy"],
    });
    expect(stored("vars:prod")).toEqual({});

    await fireEvent.click(
      within(row).getByRole("button", {
        name: "Remove Oakhill-West from extraAvoidedNames in Staging",
      }),
    );
    await screen.findByText(
      "Saved. extraAvoidedNames is now Bram, D'Arcy in Staging.",
    );
    expect(stored("vars:staging")).toEqual({
      extraAvoidedNames: ["Bram", "D'Arcy"],
    });

    await fireEvent.click(
      within(row).getByRole("button", {
        name: "Reset extraAvoidedNames in Staging to default",
      }),
    );
    await screen.findByText("Saved. extraAvoidedNames is now none in Staging.");
    expect(stored("vars:staging")).toEqual({});
    expect(
      within(row).queryByRole("button", {
        name: "Reset extraAvoidedNames in Staging to default",
      }),
    ).toBeNull();
  });

  it("removes the last name cleanly without leaving an empty override", async () => {
    const { stored } = setup({
      "vars:staging": JSON.stringify({ extraAvoidedNames: ["Bram"] }),
    });
    const removeButton = await screen.findByRole("button", {
      name: "Remove Bram from extraAvoidedNames in Staging",
    });

    await fireEvent.click(removeButton);
    await screen.findByText("Saved. extraAvoidedNames is now none in Staging.");
    expect(stored("vars:staging")).toEqual({});
    expect(
      screen.queryByRole("button", {
        name: "Reset extraAvoidedNames in Staging to default",
      }),
    ).toBeNull();
  });

  it("refuses blank, invalid, duplicate, and over-limit names before calling KV", async () => {
    const fortyNames = Array.from(
      { length: 40 },
      (_, i) =>
        `Name${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
    );
    const { kv } = setup({
      "vars:staging": JSON.stringify({ extraAvoidedNames: ["Bram"] }),
      "vars:prod": JSON.stringify({ extraAvoidedNames: fortyNames }),
    });

    const stagingInput = (await screen.findByLabelText(
      "extraAvoidedNames in Staging",
    )) as HTMLInputElement;
    const stagingCell = stagingInput.closest(
      '[data-testid="config-env-extraAvoidedNames-staging"]',
    )! as HTMLElement;
    const stagingForm = stagingInput.closest("form")!;

    await fireEvent.input(stagingInput, { target: { value: "   " } });
    await fireEvent.submit(stagingForm);
    expect(
      (await within(stagingCell).findByRole("alert")).textContent,
    ).toContain("blank");

    await fireEvent.input(stagingInput, { target: { value: "Pell1" } });
    await fireEvent.submit(stagingForm);
    expect(
      (await within(stagingCell).findByRole("alert")).textContent,
    ).toContain("ASCII letters");

    await fireEvent.input(stagingInput, { target: { value: "a".repeat(41) } });
    await fireEvent.submit(stagingForm);
    expect(
      (await within(stagingCell).findByRole("alert")).textContent,
    ).toContain("at most 40 characters");

    await fireEvent.input(stagingInput, { target: { value: "bram" } });
    await fireEvent.submit(stagingForm);
    expect(
      (await within(stagingCell).findByRole("alert")).textContent,
    ).toContain("Duplicate name: bram.");

    const prodInput = screen.getByLabelText(
      "extraAvoidedNames in Production",
    ) as HTMLInputElement;
    const prodCell = prodInput.closest(
      '[data-testid="config-env-extraAvoidedNames-prod"]',
    )! as HTMLElement;
    await fireEvent.input(prodInput, { target: { value: "Overflow" } });
    await fireEvent.submit(prodInput.closest("form")!);
    expect((await within(prodCell).findByRole("alert")).textContent).toContain(
      "At most 40 names",
    );

    expect(kv.put).not.toHaveBeenCalled();
  });

  it("displays API save errors and keeps the draft when a nameList save fails", async () => {
    const { kv } = setup();
    kv.put.mockRejectedValueOnce(new Error("KV down"));
    const input = (await screen.findByLabelText(
      "extraAvoidedNames in Staging",
    )) as HTMLInputElement;

    await fireEvent.input(input, { target: { value: "Pell" } });
    await fireEvent.submit(input.closest("form")!);

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Nothing was changed",
    );
    expect(input.value).toBe("Pell");
    expect(
      screen.queryByRole("button", {
        name: "Remove Pell from extraAvoidedNames in Staging",
      }),
    ).toBeNull();
  });

  it("renders Staging and Production labels per setting card without duplicating controls", async () => {
    setup();
    const flagRow = await screen.findByTestId(
      "config-row-npcAncestryConflicts",
    );
    expect(within(flagRow).getByText("Staging")).toBeTruthy();
    expect(within(flagRow).getByText("Production")).toBeTruthy();
    expect(within(flagRow).getAllByRole("switch")).toHaveLength(2);
    expect(within(flagRow).getByText(/^Default:/)).toBeTruthy();

    const nameListRow = screen.getByTestId("config-row-extraAvoidedNames");
    expect(within(nameListRow).getByText("Staging")).toBeTruthy();
    expect(within(nameListRow).getByText("Production")).toBeTruthy();
    expect(within(nameListRow).getAllByRole("textbox")).toHaveLength(2);
  });
});

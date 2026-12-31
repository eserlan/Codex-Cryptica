import { expect, it, vi } from "vitest";
import { storeChange } from "../src/changes";

const send = (name: string, value: object) => {
  const add = vi.fn(async () => "added" as const);
  const open = async () => ({ entries: [], texts: new Map(), changes: [] });
  const answer = storeChange(
    { name, value: JSON.stringify(value) },
    { open, add },
  ).then((stored) => JSON.parse(stored!.text));
  return { add, answer };
};

it("asks for a reload when it cannot store a newer kind of change", async () => {
  const { add, answer } = send("tool_from_the_future", {
    id: "edith",
    requestId: "1",
  });
  expect(await answer).toMatchObject({
    status: "unavailable",
    errorCode: "app_outdated",
    message: expect.stringMatching(/^Nothing was changed\..*reload/),
  });
  expect(add).not.toHaveBeenCalled();
});

it("still blames the request when it knows the change", async () => {
  const { add, answer } = send("create_entity", { requestId: "1" });
  expect(await answer).toEqual({
    status: "invalid",
    message: "Nothing was changed. The request is not valid.",
  });
  expect(add).not.toHaveBeenCalled();
});

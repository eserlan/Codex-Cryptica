import { describe, expect, it } from "vitest";
import { genreForTheme, worldStyleForTheme } from "./world-style";

describe("worldStyleForTheme", () => {
  it("maps a genre theme to its name and description", () => {
    const style = worldStyleForTheme("cyberpunk");
    expect(style?.name).toBe("Neon Night");
    expect(style?.description).toContain("Cyberpunk");
  });

  it("ignores light and dark variant suffixes", () => {
    expect(worldStyleForTheme("horror_dark")).toEqual(
      worldStyleForTheme("horror"),
    );
  });

  it.each([undefined, null, "", "workspace", "workspace_light", "nope"])(
    "returns no style for %s",
    (id) => {
      expect(worldStyleForTheme(id)).toBeUndefined();
    },
  );

  it("does not resolve inherited object keys", () => {
    expect(worldStyleForTheme("constructor")).toBeUndefined();
    expect(worldStyleForTheme("__proto__")).toBeUndefined();
  });
});

describe("genreForTheme", () => {
  it("resolves a genre label under every appearance suffix", () => {
    for (const id of ["starwars", "starwars_dark", "fallout_light", "horror"]) {
      expect(genreForTheme(id)).toBeTruthy();
    }
    expect(genreForTheme("cyberpunk_dark")).toBe("Cyberpunk / Corporate");
  });

  it("keeps semantic genre labels separate from theme display names", () => {
    expect(genreForTheme("fantasy")).toBe("Classic Fantasy");
    expect(genreForTheme("starwars")).toBe("Sci-Fi / Space Opera");
    expect(genreForTheme("horror")).toBe("Gothic Horror");
    expect(genreForTheme("vampire")).toBe("Vampire / Urban Noir");
    expect(genreForTheme("vampire_light")).toBe("Vampire / Urban Noir");
  });

  it.each([undefined, null, "", "workspace", "nope", "constructor"])(
    "returns no genre for %s",
    (id) => {
      expect(genreForTheme(id)).toBeUndefined();
    },
  );
});

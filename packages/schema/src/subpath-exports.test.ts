import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SCHEMA_PKG_DIR = path.resolve(import.meta.dir, "..");
const SCHEMA_PKG_JSON = JSON.parse(
  readFileSync(path.join(SCHEMA_PKG_DIR, "package.json"), "utf8"),
) as {
  main?: string;
  types?: string;
  exports?: Record<string, string>;
};

describe("schema subpath exports (#6503 slice 2)", () => {
  it("declares valid exports mapping to existing files on disk", () => {
    expect(SCHEMA_PKG_JSON.exports).toEqual({
      ".": "./src/index.ts",
      "./theme": "./src/theme.ts",
      "./theme-templates": "./src/theme-templates.ts",
      "./jargon": "./src/jargon.ts",
      "./src/chat-bridge-creation": "./src/chat-bridge-creation.ts",
      "./src/chat-bridge-grants": "./src/chat-bridge-grants.ts",
      "./chat-bridge-grants": "./src/chat-bridge-grants.ts",
      "./src/chat-bridge-scope": "./src/chat-bridge-scope.ts",
      "./chat-bridge-scope": "./src/chat-bridge-scope.ts",
      "./src/chat-bridge-vaults": "./src/chat-bridge-vaults.ts",
      "./chat-bridge-vaults": "./src/chat-bridge-vaults.ts",
      "./src/chat-bridge-images": "./src/chat-bridge-images.ts",
      "./chat-bridge-images": "./src/chat-bridge-images.ts",
      "./src/chat-bridge-maps": "./src/chat-bridge-maps.ts",
      "./src/chat-bridge-outbound-images":
        "./src/chat-bridge-outbound-images.ts",
      "./chat-bridge-outbound-images": "./src/chat-bridge-outbound-images.ts",
      "./src/labels": "./src/labels.ts",
      "./src/aliases": "./src/aliases.ts",
      "./src/sanitize-id": "./src/sanitize-id.ts",
    });
    expect(SCHEMA_PKG_JSON.exports?.["."]).toBe(SCHEMA_PKG_JSON.main);

    for (const [subpath, target] of Object.entries(
      SCHEMA_PKG_JSON.exports ?? {},
    )) {
      const resolved = path.resolve(SCHEMA_PKG_DIR, target);
      expect(existsSync(resolved), `${subpath} -> ${target} must exist`).toBe(
        true,
      );
      expect(statSync(resolved).isFile()).toBe(true);
    }
  });

  it("resolves root and targeted subpaths cleanly", async () => {
    const rootMod = await import("schema");
    const themeMod = await import("schema/theme");
    const templatesMod = await import("schema/theme-templates");
    const jargonMod = await import("schema/jargon");
    const bridgeMod = await import("schema/src/chat-bridge-creation");
    const bridgeGrantsSrcMod = await import("schema/src/chat-bridge-grants");
    const bridgeGrantsMod = await import("schema/chat-bridge-grants");
    const bridgeScopeSrcMod = await import("schema/src/chat-bridge-scope");
    const bridgeScopeMod = await import("schema/chat-bridge-scope");
    const bridgeVaultsSrcMod = await import("schema/src/chat-bridge-vaults");
    const bridgeVaultsMod = await import("schema/chat-bridge-vaults");
    const bridgeImagesSrcMod = await import("schema/src/chat-bridge-images");
    const bridgeImagesMod = await import("schema/chat-bridge-images");
    const bridgeOutboundSrcMod =
      await import("schema/src/chat-bridge-outbound-images");
    const bridgeOutboundMod =
      await import("schema/chat-bridge-outbound-images");
    const labelsMod = await import("schema/src/labels");
    const aliasesMod = await import("schema/src/aliases");
    const sanitizeIdMod = await import("schema/src/sanitize-id");

    expect(themeMod.DEFAULT_JARGON.entity).toBe("Note");
    expect(themeMod.ThemeTokensSchema).toBeDefined();
    expect(themeMod.StylingTemplateSchema).toBeDefined();
    expect(templatesMod.THEMES.workspace.id).toBe("workspace");
    expect(templatesMod.DEFAULT_THEME.id).toBe("workspace");
    expect(rootMod.DEFAULT_THEME.id).toBe(templatesMod.DEFAULT_THEME.id);
    expect(jargonMod).toBeDefined();
    expect(typeof bridgeMod.parseCreation).toBe("function");
    expect(Array.isArray(bridgeMod.creationTools)).toBe(true);
    expect(bridgeGrantsMod.VAULT_GRANT_SCOPES).toEqual(["read", "read_write"]);
    expect(bridgeGrantsMod.parseGrantRegistryState).toBe(
      bridgeGrantsSrcMod.parseGrantRegistryState,
    );
    expect(typeof bridgeScopeMod.encodeScopedCursor).toBe("function");
    expect(typeof bridgeScopeMod.decodeScopedCursor).toBe("function");
    expect(bridgeScopeMod.encodeScopedCursor).toBe(
      bridgeScopeSrcMod.encodeScopedCursor,
    );
    expect(typeof bridgeVaultsMod.parseSwitchVaultArgs).toBe("function");
    expect(bridgeVaultsMod.parseSwitchVaultArgs).toBe(
      bridgeVaultsSrcMod.parseSwitchVaultArgs,
    );
    expect(bridgeVaultsMod.GET_VAULT_CONTEXT_TOOL_NAME).toBe(
      "get_vault_context",
    );
    expect(bridgeVaultsMod.getVaultContextTool).toBe(
      bridgeVaultsSrcMod.getVaultContextTool,
    );
    expect(typeof bridgeVaultsMod.parseGetVaultContextArgs).toBe("function");
    expect(bridgeVaultsMod.parseGetVaultContextArgs).toBe(
      bridgeVaultsSrcMod.parseGetVaultContextArgs,
    );
    expect(Array.isArray(bridgeVaultsMod.vaultContextTools)).toBe(true);
    expect(typeof bridgeImagesSrcMod.parseImageTransferCommand).toBe(
      "function",
    );
    expect(bridgeImagesMod.parseImageTransferCommand).toBe(
      bridgeImagesSrcMod.parseImageTransferCommand,
    );
    expect(Array.isArray(bridgeImagesSrcMod.imageTransferTools)).toBe(true);
    expect(typeof bridgeOutboundSrcMod.parseExportEntityImage).toBe("function");
    expect(bridgeOutboundMod.parseExportEntityImage).toBe(
      bridgeOutboundSrcMod.parseExportEntityImage,
    );
    expect(Array.isArray(bridgeOutboundSrcMod.outboundImageReadTools)).toBe(
      true,
    );
    expect(typeof labelsMod.normalizeEntityLabel).toBe("function");
    expect(typeof labelsMod.normalizeEntityLabels).toBe("function");
    expect(labelsMod.MAX_ENTITY_LABEL_CHARS).toBe(64);
    expect(typeof aliasesMod.normalizeEntityAlias).toBe("function");
    expect(typeof aliasesMod.normalizeEntityAliasKey).toBe("function");
    expect(typeof aliasesMod.normalizeEntityAliases).toBe("function");
    expect(aliasesMod.MAX_ENTITY_ALIAS_CHARS).toBe(240);
    expect(typeof sanitizeIdMod.sanitizeId).toBe("function");
    expect(sanitizeIdMod.sanitizeId("Winebridge District")).toBe(
      "winebridge-district",
    );
  });

  it("rejects unexported internal subpaths once exports map is active", async () => {
    for (const sub of [
      "art-direction-catalogue",
      "src/entity",
      "nonexistent-subpath",
    ]) {
      const specifier = `schema/${sub}`;
      await expect(import(specifier)).rejects.toThrow();
    }
  });
});

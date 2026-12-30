import { createHash } from "node:crypto";
import { dirname, posix } from "node:path";
import {
  APP_ONLY_ICON_PLACEHOLDER_MARKER,
  collectMarketingClosureIcons,
  splitIconCss,
} from "./split-icon-css.mjs";

export const VIRTUAL_APP_ICONS_ID = "virtual:codex-app-icons.css";
const RESOLVED_VIRTUAL_APP_ICONS_ID = `\0${VIRTUAL_APP_ICONS_ID}`;

function computeAssetHash(content) {
  return createHash("sha256")
    .update(content, "utf8")
    .digest("base64url")
    .slice(0, 8);
}

function buildHashedAssetFileName(currentFileName, baseName, content) {
  const dir = posix.dirname(currentFileName);
  const file = `${baseName}.${computeAssetHash(content)}.css`;
  return dir && dir !== "." ? posix.join(dir, file) : file;
}

function findCssAsset(bundle, predicate) {
  for (const output of Object.values(bundle)) {
    if (
      output.type === "asset" &&
      output.fileName.endsWith(".css") &&
      predicate(output)
    ) {
      return output;
    }
  }
  return null;
}

function isAppCssAsset(output) {
  return (
    output.names?.includes("app.css") ||
    output.originalFileNames?.includes("src/app.css") ||
    /(?:^|\/)app\.[^/]+\.css$/.test(output.fileName)
  );
}

function isAppIconsPlaceholderAsset(output) {
  const hasMarker =
    typeof output.source === "string" &&
    output.source.includes(APP_ONLY_ICON_PLACEHOLDER_MARKER);
  const matchesName =
    output.originalFileNames?.includes(VIRTUAL_APP_ICONS_ID) ||
    output.names?.includes("codex-app-icons.css") ||
    output.names?.includes("app-icons.css");
  return hasMarker || matchesName;
}

function buildCodeReplacements(replacements) {
  const pairs = [];
  for (const [oldFile, newFile] of replacements) {
    pairs.push([oldFile, newFile]);
    const oldBase = posix.basename(oldFile);
    const newBase = posix.basename(newFile);
    if (oldBase !== newBase) {
      pairs.push([`assets/${oldBase}`, `assets/${newBase}`]);
    }
  }
  return pairs;
}

function rewriteImportedCss(output, replacements) {
  const importedCss = output.viteMetadata?.importedCss;
  if (!importedCss?.size) return;
  for (const [oldFile, newFile] of replacements) {
    if (importedCss.delete(oldFile)) {
      importedCss.add(newFile);
    }
  }
}

function rewriteChunkCode(output, codeReplacements) {
  if (output.type !== "chunk" || typeof output.code !== "string") return;
  for (const [from, to] of codeReplacements) {
    if (output.code.includes(from)) {
      output.code = output.code.replaceAll(from, to);
    }
  }
}

function rewriteOutputReferences(output, replacements, codeReplacements) {
  rewriteImportedCss(output, replacements);
  rewriteChunkCode(output, codeReplacements);
}

function rewriteManifestReferences(bundle, replacements) {
  const manifestAsset = bundle[".vite/manifest.json"];
  if (
    manifestAsset?.type !== "asset" ||
    typeof manifestAsset.source !== "string"
  ) {
    return;
  }
  const manifest = JSON.parse(manifestAsset.source);
  let changed = false;

  for (const item of Object.values(manifest)) {
    if (Array.isArray(item.css)) {
      item.css = item.css.map((file) => {
        const next = replacements.get(file);
        if (!next) return file;
        changed = true;
        return next;
      });
    }
    if (typeof item.file === "string" && replacements.has(item.file)) {
      item.file = replacements.get(item.file);
      changed = true;
    }
  }

  if (changed) {
    manifestAsset.source = JSON.stringify(manifest, null, 2);
  }
}

function replaceBundleAsset(ctx, bundle, oldAsset, newFileName, names, source) {
  delete bundle[oldAsset.fileName];
  if (typeof ctx.emitFile === "function") {
    ctx.emitFile({
      type: "asset",
      fileName: newFileName,
      names,
      originalFileNames: oldAsset.originalFileNames ?? [],
      source,
    });
    return;
  }
  bundle[newFileName] = {
    ...oldAsset,
    fileName: newFileName,
    names,
    source,
  };
}

function isClientBuildContext(ctx, options) {
  const envName = ctx.environment?.name;
  const consumer = ctx.environment?.config?.consumer;
  if (envName && envName !== "client") return false;
  return consumer !== "server" && !options?.ssr;
}

function readAssetText(asset) {
  return typeof asset.source === "string"
    ? asset.source
    : Buffer.from(asset.source).toString("utf8");
}

function emitSplitAssets(ctx, bundle, appDir, getMarketingIcons) {
  const appCssAsset = findCssAsset(bundle, isAppCssAsset);
  if (!appCssAsset) {
    throw new Error(
      "codex-icon-css-split: could not find built app.*.css asset in client bundle",
    );
  }

  const appIconsAsset = findCssAsset(bundle, isAppIconsPlaceholderAsset);
  if (!appIconsAsset) {
    throw new Error(
      `codex-icon-css-split: missing ${VIRTUAL_APP_ICONS_ID} placeholder asset in client bundle; ensure (app)/+layout.svelte and (solo)/+layout.svelte import "${VIRTUAL_APP_ICONS_ID}"`,
    );
  }

  const marketingIcons = getMarketingIcons(appDir ?? dirname(process.cwd()));
  const { sharedCss, appIconsCss, warnings } = splitIconCss({
    css: readAssetText(appCssAsset),
    marketingIcons,
  });

  for (const warning of warnings) {
    if (typeof ctx.warn === "function") ctx.warn(warning);
    else console.warn(`[codex-icon-css-split] ${warning}`);
  }

  const oldAppCssFile = appCssAsset.fileName;
  const newAppCssFile = buildHashedAssetFileName(
    oldAppCssFile,
    "app",
    sharedCss,
  );
  const oldAppIconsFile = appIconsAsset.fileName;
  const newAppIconsFile = buildHashedAssetFileName(
    oldAppIconsFile,
    "app-icons",
    appIconsCss,
  );

  replaceBundleAsset(
    ctx,
    bundle,
    appCssAsset,
    newAppCssFile,
    appCssAsset.names ?? ["app.css"],
    sharedCss,
  );
  replaceBundleAsset(
    ctx,
    bundle,
    appIconsAsset,
    newAppIconsFile,
    ["app-icons.css"],
    appIconsCss,
  );

  const replacements = new Map([
    [oldAppCssFile, newAppCssFile],
    [oldAppIconsFile, newAppIconsFile],
  ]);
  const codeReplacements = buildCodeReplacements(replacements);
  for (const output of Object.values(bundle)) {
    rewriteOutputReferences(output, replacements, codeReplacements);
  }
  rewriteManifestReferences(bundle, replacements);
}

/**
 * Vite plugin that resolves `virtual:codex-app-icons.css` in all modes and,
 * on production client builds, splits app-only `.icon-[...]` CSS rules out of
 * `app.*.css` into `app-icons.<hash>.css`.
 */
export function createIconSplitPlugin({
  appDir,
  enabled = true,
  getMarketingIcons = () => collectMarketingClosureIcons({ appDir }).icons,
} = {}) {
  let isBuild = false;

  return {
    name: "codex-icon-css-split",
    resolveId(id) {
      return id === VIRTUAL_APP_ICONS_ID ? RESOLVED_VIRTUAL_APP_ICONS_ID : null;
    },
    load(id) {
      return id === RESOLVED_VIRTUAL_APP_ICONS_ID
        ? `${APP_ONLY_ICON_PLACEHOLDER_MARKER}\n`
        : null;
    },
    configResolved(config) {
      isBuild = config.command === "build";
      if (!appDir && config.root) {
        appDir = config.root;
      }
    },
    generateBundle: {
      order: "post",
      handler(options, bundle) {
        if (!isBuild || !enabled || !isClientBuildContext(this, options)) {
          return;
        }
        emitSplitAssets(this, bundle, appDir, getMarketingIcons);
      },
    },
  };
}

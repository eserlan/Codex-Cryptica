#!/usr/bin/env bun
// fallow-ignore-file complexity -- scripts/ are fallow entry points, so it cannot attribute coverage; every exported check is covered by check-ui-patterns.test.ts.
/**
 * Local UI checks for the defects PR review keeps finding (see
 * docs/local-pr-checks.md). Only lines changed against the base are reported,
 * so existing code does not block unrelated work.
 *
 *   contrast        text-theme-* (including danger/warning, /NN opacity, and
 *                   hover:/focus:/disabled: states), focus ring/outline
 *                   tokens, and interactive control border-theme-* boundaries
 *                   against their background in every theme template, light
 *                   and dark: 4.5:1 for text, 3:1 for icons, large bold text,
 *                   focus indicators, and control borders.
 *   modal-focus     raw aria-modal="true" / role="dialog" without focusTrap
 *                   or ModalShell.
 *   remote-images   renderMarkdown(...) without `allowImages: false`.
 *   visual-order    a base order-N with a different responsive sm:/md:/lg:
 *                   order, which splits visual order from keyboard order.
 *   timer-cleanup   component timers cleared from teardown cleanup by stored ID.
 *
 * Silence a reviewed line with a `ui-check-ignore: <reason>` comment on the
 * line itself or the line above.
 *
 * Usage: bun scripts/check-ui-patterns.mjs [--base <ref>] [--files a b ...]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

// ---------------------------------------------------------------- colours --

/** Parse #rgb, #rrggbb or rgb()/rgba() into [r, g, b, a]; null otherwise. */
export function parseColour(value) {
  if (typeof value !== "string") return null;
  const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h =
      hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1);
  }
  const rgb = value.match(
    /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i,
  );
  if (rgb)
    return [+rgb[1], +rgb[2], +rgb[3], rgb[4] === undefined ? 1 : +rgb[4]];
  return null;
}

/** Composite a colour with alpha over an opaque one. */
export function over(top, bottom) {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + bottom[i] * (1 - a)).concat(1);
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Theme token behind each semantic text-theme-* / bg-theme-* / border-theme-* name. */
const TOKEN_FOR = {
  text: (t) => t.text,
  muted: (t) => t.mutedOverride ?? t.metaText ?? t.secondary,
  primary: (t) => t.primary,
  secondary: (t) => t.secondary,
  // app.css maps --color-theme-accent to the primary colour (#6061).
  accent: (t) => t.primary,
  "on-primary": (t) => t.onPrimaryOverride ?? t.background,
  bg: (t) => t.background,
  surface: (t) => t.surface,
  danger: (t) => t.dangerOverride ?? "#ef4444",
  warning: (t) => t.warningOverride ?? "#eab308",
  border: (t) => t.border,
  "border-interactive": (t) => t.borderInteractiveOverride ?? t.border,
};

// ---------------------------------------------------------- class parsing --

/** Tag name of the opening HTML element enclosing `index`, if any. */
function enclosingTag(source, index) {
  const before = source.slice(Math.max(0, index - 600), index);
  const open = before.lastIndexOf("<");
  if (open === -1) return null;
  const close = before.lastIndexOf(">");
  if (close > open) return null;
  const match = before.slice(open + 1).match(/^([a-zA-Z][\w:-]*)/);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Class combinations an element can render with. A static class attribute
 * gives one; each quoted branch of an inline {cond ? 'a' : 'b'} adds one on
 * top of the static part. Each class keeps the line it appears on, and the
 * array carries the enclosing HTML tag name as `.tag`.
 */
export function classVariants(source) {
  const variants = [];
  const lineAt = (index) => source.slice(0, index).split("\n").length;
  const tokens = (text, offset) =>
    [...text.matchAll(/[^\s'"{}()?:]+(?::[^\s'"{}()?]+)*/g)].map((m) => ({
      name: m[0],
      line: lineAt(offset + m.index),
    }));
  const pushVariant = (list, tag) => {
    list.tag = tag;
    variants.push(list);
  };

  for (const match of source.matchAll(/class="([^"]*)"/g)) {
    const tag = enclosingTag(source, match.index);
    const body = match[1];
    const start = match.index + 'class="'.length;
    const staticPart = body.replace(/\{[^}]*\}/g, (m) => " ".repeat(m.length));
    const base = tokens(staticPart, start);
    const branches = [...body.matchAll(/'([^']*)'/g)];
    if (branches.length === 0) pushVariant(base, tag);
    for (const branch of branches)
      pushVariant(
        [...base, ...tokens(branch[1], start + branch.index + 1)],
        tag,
      );
  }
  for (const match of source.matchAll(/class=\{([^}]*)\}/g)) {
    const tag = enclosingTag(source, match.index);
    const start = match.index + "class={".length;
    for (const literal of match[1].matchAll(/"([^"]*)"|`([^`]*)`/g)) {
      const text = literal[1] ?? literal[2];
      pushVariant(tokens(text, start + literal.index + 1), tag);
    }
  }
  return variants;
}

const LARGE_TEXT = /^text-(2xl|[3-9]xl)$/;
const FG_CLASS =
  /^text-theme-(text|muted|primary|secondary|accent|on-primary|bg|danger|warning)(?:\/(\d+))?$/;
const BG_CLASS =
  /^bg-theme-(bg|surface|primary|accent|secondary|danger|warning)(?:\/(\d+))?$/;
const HOVER_FG_CLASS =
  /^hover:text-theme-(text|muted|primary|secondary|accent|on-primary|bg|danger|warning)(?:\/(\d+))?$/;
const HOVER_BG_CLASS =
  /^hover:bg-theme-(bg|surface|primary|accent|secondary|danger|warning)(?:\/(\d+))?$/;
const HOVER_OPACITY_CLASS = /^hover:opacity-(\d+)$/;
const DISABLED_FG_CLASS =
  /^disabled:text-theme-(text|muted|primary|secondary|accent|on-primary|bg|danger|warning)(?:\/(\d+))?$/;
const DISABLED_BG_CLASS =
  /^disabled:bg-theme-(bg|surface|primary|accent|secondary|danger|warning)(?:\/(\d+))?$/;
const DISABLED_OPACITY_CLASS = /^disabled:opacity-(\d+)$/;
const FOCUS_INDICATOR_CLASS =
  /^(?:focus-visible|focus):(?:ring|outline)-theme-(text|muted|primary|secondary|accent|on-primary|bg|danger|warning|border|border-interactive)(?:\/(\d+))?$/;
const BORDER_COLOR_CLASS =
  /^border-theme-(text|muted|primary|secondary|accent|on-primary|bg|danger|warning|border|border-interactive)(?:\/(\d+))?$/;
const INTERACTIVE_BORDER_TAGS = new Set([
  "button",
  "input",
  "select",
  "textarea",
]);

/** 3:1 for icons and large bold text, 4.5:1 for everything else. */
function minimumRatio(names) {
  const isIcon = names.some((n) => n.startsWith("icon-["));
  const isLarge =
    names.some((n) => LARGE_TEXT.test(n)) ||
    (names.includes("text-xl") && names.includes("font-bold")) ||
    (names.includes("text-lg") && names.includes("font-bold"));
  return isIcon || isLarge ? 3 : 4.5;
}

/** A theme token with the class's /NN opacity, composited over a ground. */
function shownColour(tokens, [, name, alpha], ground) {
  const colour = parseColour(TOKEN_FOR[name](tokens));
  if (!colour) return null;
  const opacity = (alpha ? +alpha / 100 : 1) * colour[3];
  return over([...colour.slice(0, 3), opacity], ground);
}

/** Lowest ratio of the text over each ground the element can sit on. */
function themeRatio(tokens, fg, bg, extraOpacity = 1) {
  let lowest = Infinity;
  for (const value of [tokens.background, tokens.surface]) {
    const page = parseColour(value);
    const groupBackground = page && (bg ? shownColour(tokens, bg, page) : page);
    const groupText =
      groupBackground && shownColour(tokens, fg, groupBackground);
    if (page && groupBackground && groupText) {
      // `opacity-*` applies to the rendered element as a group: both its fill
      // and its text are composited over the page by the same amount.
      const ground = over([...groupBackground.slice(0, 3), extraOpacity], page);
      const text = over([...groupText.slice(0, 3), extraOpacity], page);
      lowest = Math.min(lowest, contrastRatio(text, ground));
    }
  }
  return lowest;
}

function worstThemeFor(themes, fg, bg, minimum, extraOpacity = 1) {
  let worst = null;
  for (const theme of themes) {
    const ratio = themeRatio(theme.tokens, fg, bg, extraOpacity);
    if (ratio < minimum && (!worst || ratio < worst.ratio))
      worst = { ratio, theme: theme.id };
  }
  return worst;
}

/** Contrast findings for one class combination across all themes. */
export function contrastProblems(variant, themes) {
  const problems = [];
  const names = variant.map((t) => t.name);
  const minimum = minimumRatio(names);
  const fgToken = variant.find((t) => FG_CLASS.test(t.name));
  const bgToken = variant.find((t) => BG_CLASS.test(t.name));
  const fg = fgToken?.name.match(FG_CLASS);
  const bg = bgToken?.name.match(BG_CLASS);

  if (fgToken && fg) {
    const worst = worstThemeFor(themes, fg, bg, minimum);
    if (worst) {
      problems.push({
        rule: "contrast",
        line: fgToken.line,
        lines: bgToken ? [fgToken.line, bgToken.line] : [fgToken.line],
        message: `${fgToken.name}${bgToken ? ` on ${bgToken.name}` : ""} is ${worst.ratio.toFixed(2)}:1 in ${worst.theme} (needs ${minimum}:1). Use a full-strength token (e.g. text-theme-text) or text-theme-on-primary on primary fills.`,
      });
    }
  }

  // Hover state foreground/background contrast
  const hoverFgToken = variant.find((t) => HOVER_FG_CLASS.test(t.name));
  const hoverBgToken = variant.find((t) => HOVER_BG_CLASS.test(t.name));
  const hoverOpacityToken = variant.find((t) =>
    HOVER_OPACITY_CLASS.test(t.name),
  );
  if (hoverFgToken || ((hoverBgToken || hoverOpacityToken) && fg)) {
    const effectiveFg = hoverFgToken
      ? hoverFgToken.name.match(HOVER_FG_CLASS)
      : fg;
    const effectiveBg = hoverBgToken
      ? hoverBgToken.name.match(HOVER_BG_CLASS)
      : bg;
    const hoverOpacity = hoverOpacityToken
      ? +hoverOpacityToken.name.match(HOVER_OPACITY_CLASS)[1] / 100
      : 1;
    const anchor = hoverFgToken ?? hoverBgToken ?? hoverOpacityToken;
    if (effectiveFg && anchor) {
      const worst = worstThemeFor(
        themes,
        effectiveFg,
        effectiveBg,
        minimum,
        hoverOpacity,
      );
      if (worst) {
        const lines = [
          ...new Set(
            [
              hoverFgToken?.line,
              hoverBgToken?.line,
              hoverOpacityToken?.line,
              fgToken?.line,
            ].filter(Boolean),
          ),
        ];
        problems.push({
          rule: "state-contrast",
          line: anchor.line,
          lines,
          message: `${hoverFgToken?.name ?? fgToken?.name}${hoverBgToken ? ` on ${hoverBgToken.name}` : bgToken ? ` on ${bgToken.name}` : ""}${hoverOpacityToken ? ` (${hoverOpacityToken.name})` : ""} is ${worst.ratio.toFixed(2)}:1 on hover in ${worst.theme} (needs ${minimum}:1).`,
        });
      }
    }
  }

  // Disabled state foreground contrast (disabled:text-theme-* or disabled:opacity-NN)
  const disabledFgToken = variant.find((t) => DISABLED_FG_CLASS.test(t.name));
  const disabledBgToken = variant.find((t) => DISABLED_BG_CLASS.test(t.name));
  const disabledOpacityToken = variant.find((t) =>
    DISABLED_OPACITY_CLASS.test(t.name),
  );
  if (disabledFgToken || ((disabledBgToken || disabledOpacityToken) && fg)) {
    const effectiveFg = disabledFgToken
      ? disabledFgToken.name.match(DISABLED_FG_CLASS)
      : fg;
    const effectiveBg = disabledBgToken
      ? disabledBgToken.name.match(DISABLED_BG_CLASS)
      : bg;
    const opacity = disabledOpacityToken
      ? +disabledOpacityToken.name.match(DISABLED_OPACITY_CLASS)[1] / 100
      : 1;
    const anchor = disabledFgToken ?? disabledBgToken ?? disabledOpacityToken;
    if (effectiveFg && anchor) {
      const worst = worstThemeFor(
        themes,
        effectiveFg,
        effectiveBg,
        minimum,
        opacity,
      );
      if (worst) {
        const lines = [
          ...new Set(
            [
              disabledFgToken?.line,
              disabledBgToken?.line,
              disabledOpacityToken?.line,
              fgToken?.line,
            ].filter(Boolean),
          ),
        ];
        problems.push({
          rule: "state-contrast",
          line: anchor.line,
          lines,
          message: `${anchor.name} lowers disabled text contrast to ${worst.ratio.toFixed(2)}:1 in ${worst.theme} (needs ${minimum}:1).`,
        });
      }
    }
  }

  // Focus ring / outline indicator contrast (3:1 non-text UI contrast)
  const focusToken = variant.find((t) => FOCUS_INDICATOR_CLASS.test(t.name));
  if (focusToken) {
    const focusMatch = focusToken.name.match(FOCUS_INDICATOR_CLASS);
    const worst = worstThemeFor(themes, focusMatch, null, 3);
    if (worst) {
      problems.push({
        rule: "state-contrast",
        line: focusToken.line,
        lines: [focusToken.line],
        message: `${focusToken.name} focus indicator is ${worst.ratio.toFixed(2)}:1 in ${worst.theme} (needs 3:1).`,
      });
    }
  }

  // Outlined interactive control boundary contrast (3:1 non-text UI contrast)
  const borderUtilitiesByBreakpoint = new Map();
  for (const name of names) {
    const separator = name.lastIndexOf(":");
    const breakpoint = separator === -1 ? "" : name.slice(0, separator);
    const utility = name.slice(separator + 1);
    if (
      /^(?:border(?:-[xysetrbl])?(?:-[248])?|border-(?:0|none|transparent))$/.test(
        utility,
      )
    ) {
      const utilities = borderUtilitiesByBreakpoint.get(breakpoint) ?? [];
      utilities.push(utility);
      borderUtilitiesByBreakpoint.set(breakpoint, utilities);
    }
  }
  const hasVisibleBorder = [...borderUtilitiesByBreakpoint.values()].some(
    (utilities) =>
      utilities.some((name) =>
        /^(?:border(?:-[xysetrbl])?(?:-[248])?)$/.test(name),
      ) &&
      !utilities.some((name) => /^border-(?:0|none|transparent)$/.test(name)),
  );
  const hasSolidFill =
    bgToken &&
    /^bg-theme-(?:primary|accent|secondary|danger|warning)$/.test(bgToken.name);
  const borderToken = variant.find((t) => BORDER_COLOR_CLASS.test(t.name));
  if (
    variant.tag &&
    INTERACTIVE_BORDER_TAGS.has(variant.tag) &&
    hasVisibleBorder &&
    !hasSolidFill &&
    borderToken
  ) {
    const borderMatch = borderToken.name.match(BORDER_COLOR_CLASS);
    const worst = worstThemeFor(themes, borderMatch, null, 3);
    if (worst) {
      problems.push({
        rule: "border-contrast",
        line: borderToken.line,
        lines: [borderToken.line],
        message: `${borderToken.name} on <${variant.tag}> is ${worst.ratio.toFixed(2)}:1 in ${worst.theme} (needs 3:1 for interactive control boundaries). Use a stronger border token such as border-theme-border-interactive or border-theme-text/60.`,
      });
    }
  }

  return problems;
}

// ------------------------------------------------------ pattern checks ----

/** renderMarkdown calls that leave remote images allowed. */
export function remoteImageProblems(source) {
  const problems = [];
  for (const match of source.matchAll(/\brenderMarkdown\s*\(/g)) {
    const args = callArguments(source, match.index + match[0].length - 1);
    if (hasTopLevelFalseOption(args[1], "allowImages")) continue;
    problems.push({
      rule: "remote-images",
      line: source.slice(0, match.index).split("\n").length,
      message:
        "renderMarkdown without `allowImages: false` lets model or imported Markdown load remote images (tracking, IP leak). Pass `{ allowImages: false }` unless the content is trusted.",
    });
  }
  return problems;
}

/** Calls whose URL argument is resolved against the site root, by argument index. */
const ROOT_PATH_CALLS = [
  [/\b(?:goto|pushState|replaceState|preloadData|preloadCode)\s*\(/g, 0],
  [/\bredirect\s*\(/g, 1],
  [/\bserviceWorker\s*\.\s*register\s*\(/g, 0],
];

/** Root-relative string URLs that skip `resolve()` and break base-path deployments. */
export function basePathProblems(source) {
  const problems = [];
  for (const [pattern, index] of ROOT_PATH_CALLS) {
    for (const match of source.matchAll(pattern)) {
      const url = callArguments(source, match.index + match[0].length - 1)[
        index
      ];
      if (!url || !/^["'`]\/(?!\/)/.test(url)) continue;
      problems.push({
        rule: "base-path",
        line: source.slice(0, match.index).split("\n").length,
        message: `${match[0].replace(/\s*\($/, "")}(${url.split(/[,\n]/)[0]}) hard-codes a root path, which breaks base-path deployments. Build the URL with resolve() from $app/paths.`,
      });
    }
  }
  return problems;
}

/**
 * `resolve("")` with a path appended. Since SvelteKit 3 it ends in "/" (and is
 * relative while prerendering), so `{resolve("")}/x` emits `//x` or `.//x`.
 */
const RESOLVE_CONCAT =
  /(?:\{|\$\{)resolve\(\s*(["'`])\1\s*,?\s*\)\}(?=[/{$])|resolve\(\s*(["'`])\2\s*,?\s*\)\s*\+\s*["'`]\//g;

export function resolveConcatProblems(source) {
  return [...source.matchAll(RESOLVE_CONCAT)].map((match) => ({
    rule: "resolve-concat",
    line: source.slice(0, match.index).split("\n").length,
    message:
      'resolve("") ends in "/" (and is relative during prerendering), so appending a path yields a broken "//path" link. Use basePath() from #lib/utils/base-path.js, or resolve("/path").',
  }));
}

/** Split call arguments while ignoring commas inside nested syntax and comments. */
function callArguments(source, openIndex) {
  const args = [];
  let start = openIndex + 1;
  const stack = [")"];
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === "\n") lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "/" && next === "/") {
      lineComment = true;
      i++;
      continue;
    }
    if (char === "/" && next === "*") {
      blockComment = true;
      i++;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      quote = char;
      continue;
    }
    if (char === "(" || char === "{" || char === "[") {
      stack.push(char === "(" ? ")" : char === "{" ? "}" : "]");
      continue;
    }
    if (char === "," && stack.length === 1) {
      args.push(source.slice(start, i).trim());
      start = i + 1;
      continue;
    }
    if (char === stack.at(-1)) {
      if (stack.length === 1) {
        const last = source.slice(start, i).trim();
        if (last) args.push(last);
        return args;
      }
      stack.pop();
    }
  }
  return args;
}

/** Accept only a direct object-literal property, never a nested or commented one. */
function hasTopLevelFalseOption(argument, property) {
  if (!argument || argument[0] !== "{" || !argument.endsWith("}")) return false;
  const wrapped = `__options(${argument.slice(1, -1)})`;
  const fields = callArguments(wrapped, "__options".length);
  let isFalse = false;
  for (const field of fields) {
    const clean = field.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim();
    const option = clean.match(
      new RegExp(`^(?:\\b${property}\\b|['"]${property}['"])\\s*:\\s*(.*)$`),
    );
    if (clean.startsWith("...") || clean.startsWith("[")) isFalse = false;
    if (option) isFalse = option[1].trim() === "false";
  }
  return isFalse;
}

const SUB_MINIMUM_TEXT_CLASS =
  /^(?:[a-z0-9-]+:)*text-(?:\[(\d*\.?\d+)(px|rem)\]|2xs)$/;

/** Sub-minimum UI font sizes below the 12px readable floor (excluding badge-only text-micro). */
export function smallTextProblems(variants) {
  const problems = [];
  for (const variant of variants) {
    for (const token of variant) {
      const match = SUB_MINIMUM_TEXT_CLASS.exec(token.name);
      const sizePx = match
        ? match[1]
          ? Number(match[1]) * (match[2] === "rem" ? 16 : 1)
          : 0
        : null;
      if (sizePx === null || sizePx >= 12) continue;
      problems.push({
        rule: "min-text-size",
        line: token.line,
        message: `${token.name} is below the 12px minimum readable UI text size. Use text-xs or larger for readable copy.`,
      });
    }
  }
  return problems;
}

/** A base order differing from a responsive one on the same element. */
export function visualOrderProblems(variants) {
  const problems = [];
  for (const variant of variants) {
    const base = variant.find((t) => /^order-\d+$/.test(t.name));
    const responsive = variant.filter((t) =>
      /^(sm|md|lg|xl|2xl):order-\d+$/.test(t.name),
    );
    const mismatches = responsive.filter(
      (token) => base && base.name !== token.name.split(":")[1],
    );
    if (!base || mismatches.length === 0) continue;
    problems.push({
      rule: "visual-order",
      line: base.line,
      message: `${base.name} with ${mismatches.map((token) => token.name).join(", ")} shows elements in a different order from the keyboard and screen-reader order at one breakpoint. Move the element in the DOM instead, or confirm the reordered block has no controls.`,
    });
  }
  return problems;
}

/** Timers in a component without matching teardown cleanup by stored ID. */
export function timerProblems(source, file) {
  if (!file.endsWith(".svelte")) return [];
  return [...source.matchAll(/\bsetTimeout\s*\(/g)]
    .filter((match) => {
      const before = source.slice(Math.max(0, match.index - 120), match.index);
      const assigned = before.match(
        /(?:const|let|var)\s+([\w$]+)\s*=\s*$|([\w$]+)\s*=\s*$/,
      );
      const timerId = assigned?.[1] ?? assigned?.[2];
      if (!timerId) return true;
      // Without a parser, a repeated declaration makes name-based cleanup
      // matching ambiguous: the cleanup may refer to a shadowing binding.
      if (hasAmbiguousTimerBinding(source, timerId)) return true;
      return !hasTimerCleanup(source, timerId);
    })
    .map((match) => ({
      rule: "timer-cleanup",
      line: source.slice(0, match.index).split("\n").length,
      message:
        "setTimeout without teardown cleanup in this component: clear its stored timer ID in an $effect cleanup or onDestroy.",
    }));
}

function hasAmbiguousTimerBinding(source, timerId) {
  const escaped = timerId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const declarations = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\b`, "g");
  if ([...source.matchAll(declarations)].length > 1) return true;
  // A function parameter of the same name also shadows the outer binding.
  const name = new RegExp(`\\b${escaped}\\b`);
  return [
    ...source.matchAll(/\bfunction\s*[\w$]*\s*\(([^()]*)\)/g),
    ...source.matchAll(/\(([^()]*)\)\s*=>/g),
    ...source.matchAll(/([\w$]+)\s*=>/g),
  ].some((match) => name.test(match[1]));
}

function hasTimerCleanup(source, timerId) {
  const escaped = timerId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const clear = `clearTimeout\\s*\\(\\s*${escaped}\\s*\\)`;
  const teardown = [...source.matchAll(/\bonDestroy\s*\(/g)].some((match) =>
    callArguments(source, match.index + match[0].lastIndexOf("(")).some((arg) =>
      new RegExp(clear).test(arg),
    ),
  );
  const effectCleanup = [...source.matchAll(/\$effect\s*\(/g)].some((match) => {
    const effect = callArguments(
      source,
      match.index + match[0].lastIndexOf("("),
    )[0];
    return (
      effect &&
      new RegExp(`return\\s*\\(\\s*\\)\\s*=>[\\s\\S]*?${clear}`).test(effect)
    );
  });
  return teardown || effectCleanup;
}

/** Hand-rolled modal dialogs without focus trap / shared modal shell. */
export function modalFocusProblems(source, file) {
  if (!file.endsWith(".svelte")) return [];
  const problems = [];
  for (const match of source.matchAll(
    /aria-modal\s*=\s*["']true["']|role\s*=\s*["']dialog["']/g,
  )) {
    const tagStart = source.lastIndexOf("<", match.index);
    const tagEnd = source.indexOf(">", match.index);
    const openingTag =
      tagStart >= 0 && tagEnd >= 0 ? source.slice(tagStart, tagEnd + 1) : "";
    const isInsideModalShell = (() => {
      const shellStart = source.lastIndexOf("<ModalShell", match.index);
      if (shellStart === -1) return false;
      const shellClose = source.lastIndexOf("</ModalShell", match.index);
      const shellOpenEnd = source.indexOf(">", shellStart);
      const shellEnd = source.indexOf("</ModalShell", shellStart);
      return (
        shellStart > shellClose && shellOpenEnd !== -1 && shellEnd > match.index
      );
    })();
    const hasLocalFocusTrap = /\buse:focusTrap\b|\bfocusTrap\b/.test(
      openingTag,
    );
    const keyHandler = openingTag.match(
      /on(?::)?keydown\s*=\s*\{([^}]+)\}/,
    )?.[1];
    const explicitHandler = keyHandler?.match(/^[\w$]+$/)
      ? new RegExp(
          `(?:function\\s+${keyHandler}\\s*\\([^)]*\\)\\s*\\{|(?:const|let)\\s+${keyHandler}\\s*=\\s*\\([^)]*\\)\\s*=>\\s*\\{)([\\s\\S]*?)\\n?\\s*\\}`,
        ).exec(source)?.[1]
      : keyHandler;
    // The explicit exception is attached to this dialog element and must
    // actually intercept Tab and move focus. Unrelated keyboard or opener
    // code elsewhere in the component cannot satisfy it.
    const hasExplicitTabTrap =
      !!explicitHandler &&
      /(?:\.key|\.code)\s*===?\s*["']Tab["']/.test(explicitHandler) &&
      /\.preventDefault\s*\(/.test(explicitHandler) &&
      /\.focus\s*\(/.test(explicitHandler);
    if (isInsideModalShell || hasLocalFocusTrap || hasExplicitTabTrap) continue;
    problems.push({
      rule: "modal-focus",
      line: source.slice(0, match.index).split("\n").length,
      message:
        'Dialog markup (`aria-modal="true"` / `role="dialog"`) without `use:focusTrap` or `ModalShell` lets keyboard focus escape behind the modal. Use `use:focusTrap` from `$lib/actions/focusTrap` or `ModalShell`.',
    });
  }
  return problems;
}

export function normalizeRepoPath(file, cwd = process.cwd()) {
  return relative(cwd, resolve(cwd, file)).replace(/\\/g, "/");
}

export function problemTouchesChangedLines(problem, lines) {
  if (!lines || lines.size === 0) return false;
  return (problem.lines ?? [problem.line]).some((line) => lines.has(line));
}

/** Drop problems on lines marked `ui-check-ignore`. */
export function withoutIgnored(problems, source) {
  const lines = source.split("\n");
  return problems.filter((problem) => {
    const here = lines[problem.line - 1] ?? "";
    const above = lines[problem.line - 2] ?? "";
    return !/ui-check-ignore/.test(here) && !/ui-check-ignore/.test(above);
  });
}

export function checkSource(source, file, themes) {
  const problems = [
    ...remoteImageProblems(source),
    ...basePathProblems(source),
    ...resolveConcatProblems(source),
  ];
  if (file.endsWith(".svelte")) {
    const variants = classVariants(source);
    for (const variant of variants)
      problems.push(...contrastProblems(variant, themes));
    problems.push(
      ...smallTextProblems(variants),
      ...visualOrderProblems(variants),
      ...timerProblems(source, file),
      ...modalFocusProblems(source, file),
    );
  }
  return withoutIgnored(problems, source);
}

// ------------------------------------------------------------------- CLI --

export async function loadThemes() {
  const module = await import("../packages/schema/src/theme-templates.ts");
  const all = new Map();
  const add = (template) => {
    if (template?.tokens && template.id) all.set(template.id, template);
  };
  for (const value of Object.values(module)) {
    add(value);
    if (value && typeof value === "object" && !value.tokens)
      for (const nested of Object.values(value)) add(nested);
  }
  return withCssOverrides([...all.values()], readFileSync(APP_CSS, "utf8"));
}

const APP_CSS = new URL("../apps/web/src/app.css", import.meta.url);

/**
 * app.css overrides a few tokens per theme (`--color-theme-on-primary`,
 * `--color-text-muted`, `--color-danger`, `--color-warning`,
 * `--border-interactive`); fold them into the theme tokens the checks read.
 */
export function withCssOverrides(themes, css) {
  const overrides = new Map();
  const rootDanger = css.match(
    /--color-danger:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/i,
  )?.[1];
  const rootWarning = css.match(
    /--color-warning:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/i,
  )?.[1];
  for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const ids = [...block[1].matchAll(/data-theme="([^"]+)"/g)].map(
      (m) => m[1],
    );
    const onPrimary = block[2].match(
      /--color-theme-on-primary:\s*(#[0-9a-f]{3,6})/i,
    );
    const muted = block[2].match(/--color-text-muted:\s*(#[0-9a-f]{3,6})/i);
    const danger = block[2].match(
      /--color-(?:theme-)?danger:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/i,
    );
    const warning = block[2].match(
      /--color-(?:theme-)?warning:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/i,
    );
    const borderInteractive = block[2].match(
      /--border-interactive:\s*(#[0-9a-f]{3,6}|rgba?\([^)]+\))/i,
    );
    for (const id of ids) {
      const entry = overrides.get(id) ?? {};
      if (onPrimary) entry.onPrimaryOverride = onPrimary[1];
      if (muted) entry.mutedOverride = muted[1];
      if (danger) entry.dangerOverride = danger[1];
      if (warning) entry.warningOverride = warning[1];
      if (borderInteractive)
        entry.borderInteractiveOverride = borderInteractive[1];
      overrides.set(id, entry);
    }
  }
  return themes.map((theme) => ({
    ...theme,
    tokens: {
      ...(rootDanger ? { dangerOverride: rootDanger } : {}),
      ...(rootWarning ? { warningOverride: rootWarning } : {}),
      ...theme.tokens,
      ...(overrides.get(theme.id) ?? {}),
    },
  }));
}

/** Changed line numbers per file against the base, from a zero-context diff. */
export function changedLines(diff) {
  const result = new Map();
  let file = null;
  for (const line of diff.split("\n")) {
    const header = line.match(/^\+\+\+ b\/(.+)$/);
    if (header) {
      file = header[1];
      result.set(file, new Set());
      continue;
    }
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (hunk && file) {
      const start = +hunk[1];
      const count = hunk[2] === undefined ? 1 : +hunk[2];
      for (let n = start; n < start + count; n++) result.get(file).add(n);
    }
  }
  return result;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const baseIndex = args.indexOf("--base");
  const base =
    baseIndex !== -1
      ? args[baseIndex + 1]
      : execFileSync("git", ["merge-base", "HEAD", "origin/staging"], {
          encoding: "utf8",
        }).trim();
  const diff = execFileSync(
    "git",
    [
      "diff",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "-U0",
      base,
      "--",
      "**/*.svelte",
      "**/*.ts",
    ],
    {
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    },
  );
  const changed = changedLines(diff);
  const untracked = new Set(
    execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean),
  );
  const filesIndex = args.indexOf("--files");
  const files =
    filesIndex !== -1 ? args.slice(filesIndex + 1) : [...changed.keys()];
  const themes = await loadThemes();

  let count = 0;
  for (const rawFile of files) {
    const file = normalizeRepoPath(rawFile);
    if (!existsSync(file) || /\.test\.ts$|\.spec\.ts$/.test(file)) continue;
    const isUntracked = untracked.has(file);
    const lines = changed.get(file);
    if (!isUntracked && (!lines || lines.size === 0)) continue;
    const problems = checkSource(
      readFileSync(file, "utf8"),
      file,
      themes,
    ).filter(
      (problem) => isUntracked || problemTouchesChangedLines(problem, lines),
    );
    for (const problem of problems) {
      count++;
      console.log(
        `${file}:${problem.line}  [${problem.rule}] ${problem.message}`,
      );
    }
  }
  if (count > 0) {
    console.log(
      `\n✖ ${count} UI pattern problem(s). Fix them, or add "ui-check-ignore: <reason>" on the line if reviewed.`,
    );
    process.exit(1);
  }
  console.log(
    `✅ UI patterns: no problems in changed lines (${themes.length} themes).`,
  );
}

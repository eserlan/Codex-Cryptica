import {
  splitMarkdownSections,
  updateMarkdownFence,
} from "./generator-markdown-sections";

/** Keep an entire labelled secret bullet, including wrapped/nested lines. */
function extractTableCardSecretBlocks(body: string) {
  const moved: string[] = [];
  const kept: string[] = [];
  const lines = body.split("\n");
  let fence: string | null = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const nextFence = updateMarkdownFence(line, fence);
    if (fence !== null || nextFence !== null) {
      kept.push(line);
      fence = nextFence;
      continue;
    }
    const secretIndent = getTableCardSecretIndent(line);
    if (secretIndent === null) {
      kept.push(line);
      continue;
    }

    const blockEnd = findSecretBlockEnd(lines, index, secretIndent);
    moved.push(
      lines
        .slice(index, blockEnd + 1)
        .join("\n")
        .trim(),
    );
    index = blockEnd;
  }

  return { kept: kept.join("\n").trim(), moved };
}

function getTableCardSecretIndent(line: string): number | null {
  const match = line.match(/^([ \t]{0,3})-[ \t]+\*\*Knowledge & Secrets\*\*/);
  return match ? getMarkdownIndentWidth(match[1] ?? "") : null;
}

function findSecretBlockEnd(
  lines: string[],
  startIndex: number,
  secretIndent: number,
): number {
  let endIndex = startIndex;
  let fence: string | null = null;
  while (endIndex + 1 < lines.length) {
    const line = lines[endIndex + 1] ?? "";
    if (fence === null && isPeerListItem(line, secretIndent)) break;
    fence = updateMarkdownFence(line, fence);
    endIndex += 1;
  }
  return endIndex;
}

function isPeerListItem(line: string, secretIndent: number): boolean {
  const match = line.match(/^([ \t]*)-[ \t]+/);
  return !!match && getMarkdownIndentWidth(match[1] ?? "") <= secretIndent;
}

function getMarkdownIndentWidth(indent: string): number {
  let width = 0;
  for (const character of indent) {
    width = character === "\t" ? width + (4 - (width % 4)) : width + 1;
  }
  return width;
}

export function extractTableCardSecrets(
  markdown: string,
  gmOnlyBullets: string[],
): string {
  // The Table Card extractor owns fenced secret blocks; other section-based
  // handoffs retain their existing conservative heading rules.
  const sections = splitMarkdownSections(markdown, true);
  return (sections.length ? sections : [{ heading: "", body: markdown }])
    .map((section) => {
      const { kept, moved } = extractTableCardSecretBlocks(section.body);
      for (const bullet of moved) {
        if (!gmOnlyBullets.includes(bullet)) {
          gmOnlyBullets.push(bullet);
        }
      }
      if (
        moved.length > 0 &&
        /^###\s+The Six Elements\b/i.test(kept) &&
        !kept.includes("GM Reference")
      ) {
        const publicCueCount = kept
          .split("\n")
          .filter((line) => /^\s*-\s+\*\*[^*]+\*\*:/.test(line)).length;
        const note =
          publicCueCount === 5
            ? "*Five public cues below; the sixth element (secrets) is in GM Reference for spoiler protection.*"
            : "*The sixth element (secrets) is in GM Reference for spoiler protection.*";
        return kept.replace(
          /^(###\s+The Six Elements\b[^\n]*)/i,
          `$1\n${note}`,
        );
      }
      return kept;
    })
    .filter(Boolean)
    .join("\n\n");
}

export function routeTableCardSecrets(
  content: string,
  lore: string,
  isTableCard: boolean,
) {
  if (!isTableCard) {
    return { content, lore, gmOnlyBullets: [] as string[] };
  }

  const gmOnlyBullets: string[] = [];
  const publicContent = extractTableCardSecrets(content, gmOnlyBullets);
  const privateLore = extractTableCardSecrets(lore, gmOnlyBullets);

  return {
    content: publicContent,
    lore: privateLore,
    gmOnlyBullets,
  };
}

/** Apply Table Card secrecy routing without changing the source's section layout. */
export function routeTableCardSecretHandoff(
  content: string,
  lore: string,
  isTableCard: boolean,
) {
  const routed = routeTableCardSecrets(content, lore, isTableCard);
  return {
    content: routed.content,
    lore: appendGmOnlySecrets(routed.lore, routed.gmOnlyBullets),
  };
}

export function appendGmOnlySecrets(lore: string, bullets: string[]): string {
  const missingBullets = bullets.filter((bullet) => !lore.includes(bullet));
  if (missingBullets.length === 0) {
    return lore;
  }

  return [lore, `### GM-Only Secrets\n${missingBullets.join("\n")}`]
    .filter(Boolean)
    .join("\n\n");
}

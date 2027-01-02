import { edgeRefsOf, type EdgeLink } from "./edges";

export const normalTitle = (title: string) =>
  title.normalize("NFC").trim().toLowerCase();

/** Whether two links join the same entry with the very same type and label. */
export const isExactLink = (a: EdgeLink, b: EdgeLink) =>
  a.target === b.target &&
  a.type === b.type &&
  (a.label ?? "") === (b.label ?? "");

/** Whether two links join the same entry and read the same to the user. */
export const isSameLink = (a: EdgeLink, b: EdgeLink) =>
  a.target === b.target &&
  a.type === b.type &&
  normalTitle(a.label ?? "") === normalTitle(b.label ?? "");

/** The links to one entry, in order, with only what tells them apart. */
export const linksTo = (
  links: readonly EdgeLink[] | undefined,
  targetId: string,
): EdgeLink[] =>
  edgeRefsOf("", links, targetId).map(({ link }) => ({
    target: link.target,
    type: link.type,
    ...(link.label ? { label: link.label } : {}),
    ...(link.hidden ? { hidden: true } : {}),
    ...(link.gmOnly ? { gmOnly: true } : {}),
  }));

/** Whether two lists from `linksTo` are the same. */
export const areSameLinks = (a: readonly EdgeLink[], b: readonly EdgeLink[]) =>
  a.length === b.length &&
  a.every((link, i) => {
    const other = b[i];
    return (
      isExactLink(link, other) &&
      !link.hidden === !other.hidden &&
      !link.gmOnly === !other.gmOnly
    );
  });

/** Whether an entry already holds the link a client asks for. */
export const hasLink = (
  links: readonly EdgeLink[] | undefined,
  link: { targetId: string; relation: string; label?: string },
) => {
  const { targetId: target, relation: type, label } = link;
  return !!links?.some((other) => isSameLink(other, { target, type, label }));
};

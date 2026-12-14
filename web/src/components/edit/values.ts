import {
  createLinkResolver,
  linkKey,
  parseWikilinks,
  type FieldType,
  type FieldValue,
  type GraphNode,
} from "@brain/shared";

export type LinkTarget = Pick<GraphNode, "id" | "slug" | "title" | "aliases">;

export function isRaw(value: FieldValue | undefined): value is { raw: string } {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isBlank(value: FieldValue | undefined): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function sameValue(left: FieldValue | undefined, right: FieldValue | undefined): boolean {
  if (isBlank(left) || isBlank(right)) {
    return isBlank(left) && isBlank(right);
  }

  return JSON.stringify(left) === JSON.stringify(right);
}

export function inferType(value: FieldValue | undefined): FieldType {
  if (value === true || value === false) return "boolean";

  if (value !== null && value !== undefined && Number.isFinite(value) && value === Number(value))
    return "number";

  if (Array.isArray(value)) return "list";

  return "text";
}

export function isTextValue(value: unknown): value is string {
  return typeof value === "string";
}

/** A date input holds full dates only; partial dates and free text stay in a text input. */
export function isFullDate(value: string): boolean {
  return value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function wikilinkTarget(text: string): string | null {
  const [link] = parseWikilinks(text);

  return link && link.raw === text.trim() ? link.target : null;
}

export function isWikilink(value: unknown): value is string {
  return typeof value === "string" && wikilinkTarget(value) !== null;
}

export function findTarget(text: string, targets: LinkTarget[]): LinkTarget | undefined {
  const target = wikilinkTarget(text) ?? text;
  const direct = createLinkResolver(targets, (entry) => entry.id)(target);

  if (direct) return direct;

  const matches = targets.filter((entry) =>
    entry.aliases?.some((alias) => linkKey(alias) === linkKey(target)),
  );

  return matches.length === 1 ? matches[0] : undefined;
}

/** `[[slug]]`, or the path without `.md` when the slug is shared by several items. */
export function wikilinkFor(node: LinkTarget, targets: LinkTarget[]): string {
  const shared = targets.some((entry) => entry.id !== node.id && entry.slug === node.slug);

  return `[[${shared ? node.id.replace(/\.md$/, "") : node.slug}]]`;
}

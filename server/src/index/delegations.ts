import {
  DelegationStatusSchema,
  delegationPersonKey,
  linkKey,
  parseVaultDate,
  parseWikilinks,
  slugOf,
  type DelegationInlineLink,
  type DelegationItem,
  type DelegationPersonRef,
  type DelegationRegister,
  type DelegationResultLink,
  type DelegationWarning,
  type ItemSummary,
} from "@brain/shared";

import type { VaultFile } from "../vault/types.ts";

const EMPTY_CELLS = new Set(["", "-", "—", "–"]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const FENCE = /^\s*(?:```|~~~)/;
const SEPARATOR_CELL = /^:?-{3,}:?$/;
const MARKDOWN_LINK = /^\[([^\]]+)\]\(([^)\s]+)\)$/;

type ColumnKey =
  | "id"
  | "team"
  | "title"
  | "lead"
  | "contributors"
  | "assignedBy"
  | "status"
  | "due"
  | "nextStep"
  | "result"
  | "resultLink";

const HEADER_ALIASES = new Map<string, ColumnKey>([
  ["id", "id"],
  ["team", "team"],
  ["title", "title"],
  ["lead", "lead"],
  ["contributors", "contributors"],
  ["assigned by", "assignedBy"],
  ["assignedby", "assignedBy"],
  ["assegnato da", "assignedBy"],
  ["assegnatoda", "assignedBy"],
  ["delegated by", "assignedBy"],
  ["delegatedby", "assignedBy"],
  ["status", "status"],
  ["due", "due"],
  ["next step", "nextStep"],
  ["nextstep", "nextStep"],
  ["result", "result"],
  ["result link", "resultLink"],
  ["resultlink", "resultLink"],
]);

const REQUIRED_COLUMNS: readonly ColumnKey[] = [
  "id",
  "team",
  "title",
  "lead",
  "contributors",
  "status",
];

function normalizeHeader(cell: string): string {
  return cell.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
}

function normalizeOptional(cell: string): string | null {
  const trimmed = cell.trim();

  return EMPTY_CELLS.has(trimmed) ? null : trimmed;
}

function humanizeSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();

  if (!words) return slug;

  return words
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function fallbackSlug(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || raw.trim().toLowerCase()
  );
}

/**
 * Splits a GFM pipe table row while keeping pipes inside `[[wikilink|alias]]`, inline code spans,
 * and escaped `\|` intact.
 */
export function splitTableRow(line: string): string[] | null {
  const trimmed = line.trim();

  if (!trimmed.includes("|")) return null;

  const hasLeadingPipe = trimmed.startsWith("|");
  const hasTrailingPipe = trimmed.endsWith("|") && !trimmed.endsWith("\\|");
  const start = hasLeadingPipe ? 1 : 0;
  const end = hasTrailingPipe ? trimmed.length - 1 : trimmed.length;
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  let wikiDepth = 0;

  for (let index = start; index < end; index += 1) {
    const ch = trimmed[index] ?? "";
    const next = trimmed[index + 1] ?? "";

    if (ch === "\\" && next === "|" && !inCode) {
      current += "|";
      index += 1;
      continue;
    }

    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }

    if (!inCode) {
      if (ch === "[" && next === "[") {
        wikiDepth += 1;
        current += "[[";
        index += 1;
        continue;
      }

      if (ch === "]" && next === "]" && wikiDepth > 0) {
        wikiDepth -= 1;
        current += "]]";
        index += 1;
        continue;
      }

      if (ch === "|" && wikiDepth === 0) {
        cells.push(current.trim());
        current = "";
        continue;
      }
    }

    current += ch;
  }

  cells.push(current.trim());

  return cells;
}

function isSeparatorRow(cells: string[], expectedLength: number): boolean {
  if (cells.length !== expectedLength) return false;

  return cells.every((cell) => SEPARATOR_CELL.test(cell.trim()));
}

function splitCommaTokens(raw: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let wikiDepth = 0;

  for (let index = 0; index < raw.length; index += 1) {
    const ch = raw[index] ?? "";
    const next = raw[index + 1] ?? "";

    if (ch === "[" && next === "[") {
      wikiDepth += 1;
      current += "[[";
      index += 1;
      continue;
    }

    if (ch === "]" && next === "]" && wikiDepth > 0) {
      wikiDepth -= 1;
      current += "]]";
      index += 1;
      continue;
    }

    if (ch === "," && wikiDepth === 0) {
      if (current.trim()) tokens.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  if (current.trim()) tokens.push(current.trim());

  return tokens;
}

function safeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

    return parsed.toString();
  } catch {
    return null;
  }
}

function friendlyUrlLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const tail = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "");
    const combined = `${parsed.host}${tail}`;

    return combined.length > 48 ? `${combined.slice(0, 45)}…` : combined;
  } catch {
    return url;
  }
}

function parsePersonToken(
  token: string,
  resolveTarget: (target: string) => string | null,
  itemsByPath: ReadonlyMap<string, ItemSummary>,
  onUnresolved: (target: string) => void,
): DelegationPersonRef {
  const trimmed = token.trim();

  if (trimmed.toLowerCase() === "self") {
    return { kind: "self", raw: "self" };
  }

  const links = parseWikilinks(trimmed);
  const first = links[0];

  if (first) {
    const resolvedPath = resolveTarget(first.target);
    const resolvedItem = resolvedPath ? itemsByPath.get(resolvedPath) : undefined;

    if (resolvedItem) {
      return {
        kind: "person",
        raw: first.raw,
        target: first.target,
        slug: resolvedItem.slug,
        label: resolvedItem.title,
        path: resolvedItem.path,
        resolved: true,
      };
    }

    const slug = slugOf(first.target);
    onUnresolved(first.target);

    return {
      kind: "person",
      raw: first.raw,
      target: first.target,
      slug,
      label: first.alias ?? humanizeSlug(slug),
      path: null,
      resolved: false,
    };
  }

  if (trimmed !== "…") onUnresolved(trimmed);

  return {
    kind: "person",
    raw: trimmed,
    target: trimmed,
    slug: fallbackSlug(trimmed),
    label: trimmed,
    path: null,
    resolved: false,
  };
}

function parseResultLink(
  raw: string | null,
  resolveTarget: (target: string) => string | null,
  itemsByPath: ReadonlyMap<string, ItemSummary>,
): DelegationResultLink | null {
  if (!raw) return null;

  const mdMatch = MARKDOWN_LINK.exec(raw);

  if (mdMatch) {
    const label = mdMatch[1]?.trim() ?? raw;
    const href = mdMatch[2]?.trim() ?? "";
    const url = safeHttpUrl(href);

    if (url) {
      return { kind: "url", raw, url, label };
    }
  }

  const directUrl = safeHttpUrl(raw);

  if (directUrl) {
    return { kind: "url", raw, url: directUrl, label: friendlyUrlLabel(directUrl) };
  }

  const links = parseWikilinks(raw);
  const first = links[0];

  if (first) {
    const resolvedPath = resolveTarget(first.target);
    const resolvedItem = resolvedPath ? itemsByPath.get(resolvedPath) : undefined;

    if (resolvedItem) {
      return {
        kind: "item",
        raw: first.raw,
        target: first.target,
        path: resolvedItem.path,
        label: first.alias ?? resolvedItem.title,
        resolved: true,
      };
    }

    const slug = slugOf(first.target);

    return {
      kind: "item",
      raw: first.raw,
      target: first.target,
      path: null,
      label: first.alias ?? humanizeSlug(slug),
      resolved: false,
    };
  }

  return { kind: "text", raw, label: raw };
}

function collectInlineLinks(
  texts: Array<string | null>,
  resolveTarget: (target: string) => string | null,
  itemsByPath: ReadonlyMap<string, ItemSummary>,
): DelegationInlineLink[] {
  const seen = new Set<string>();
  const resolved: DelegationInlineLink[] = [];

  for (const text of texts) {
    if (!text) continue;

    for (const link of parseWikilinks(text)) {
      const key = linkKey(link.target);

      if (seen.has(key)) continue;
      const path = resolveTarget(link.target);
      const item = path ? itemsByPath.get(path) : undefined;

      if (!item) continue;
      seen.add(key);
      resolved.push({ target: link.target, path: item.path, title: item.title });
    }
  }

  return resolved;
}

function lineOffsetOfBody(file: VaultFile): number {
  const prefix = file.content.slice(0, file.frontmatter.block.end);

  if (!prefix) return 1;

  return prefix.split(/\r?\n/).length;
}

function mapColumns(headerCells: string[]): Partial<Record<ColumnKey, number>> | null {
  const indices: Partial<Record<ColumnKey, number>> = {};

  for (let index = 0; index < headerCells.length; index += 1) {
    const normalized = normalizeHeader(headerCells[index] ?? "");
    const key = HEADER_ALIASES.get(normalized);

    if (key && indices[key] === undefined) indices[key] = index;
  }

  for (const required of REQUIRED_COLUMNS) {
    if (indices[required] === undefined) return null;
  }

  return indices;
}

interface ParsedDelegationFile {
  items: DelegationItem[];
  warnings: DelegationWarning[];
  tableFound: boolean;
}

function parseFileDelegations(
  file: VaultFile,
  resolveTarget: (target: string) => string | null,
  itemsByPath: ReadonlyMap<string, ItemSummary>,
  seenIds: Set<string>,
): ParsedDelegationFile {
  const lines = file.body.split(/\r?\n/);
  const baseLine = lineOffsetOfBody(file);
  const items: DelegationItem[] = [];
  const warnings: DelegationWarning[] = [];
  let inFence = false;
  let tableFound = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }

    if (inFence) continue;

    const headerCells = splitTableRow(line);
    const nextLine = lines[index + 1];

    if (!headerCells || nextLine === undefined) continue;
    const separatorCells = splitTableRow(nextLine);

    if (!separatorCells || !isSeparatorRow(separatorCells, headerCells.length)) continue;

    const columns = mapColumns(headerCells);

    if (!columns) continue;
    tableFound = true;

    const expectedColumns = headerCells.length;
    index += 2;

    for (; index < lines.length; index += 1) {
      const rowLine = lines[index] ?? "";

      if (!rowLine.trim() || !rowLine.includes("|")) {
        index -= 1;
        break;
      }

      if (FENCE.test(rowLine)) {
        index -= 1;
        break;
      }

      const cells = splitTableRow(rowLine);
      const lineNumber = baseLine + index;

      if (!cells || cells.every((cell) => cell === "")) continue;

      // Appending the optional column must not require rewriting historical rows.
      const legacyRow =
        columns.assignedBy === expectedColumns - 1 && cells.length === expectedColumns - 1;

      if (!legacyRow && cells.length !== expectedColumns) {
        const candidateId =
          columns.id !== undefined ? normalizeOptional(cells[columns.id] ?? "") : null;

        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "malformed-row",
          message: `Expected ${expectedColumns} columns, found ${cells.length}`,
          rowId: candidateId,
        });
        continue;
      }

      const cell = (key: ColumnKey): string => {
        const idx = columns[key];

        return idx === undefined ? "" : (cells[idx] ?? "").trim();
      };

      const id = normalizeOptional(cell("id"));
      const rawTeam = normalizeOptional(cell("team"));
      const title = normalizeOptional(cell("title"));

      if (!id || !rawTeam || !title) {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "malformed-row",
          message: "Missing required ID, Team, or Title",
          rowId: id,
        });
        continue;
      }

      if (seenIds.has(id)) {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "duplicate-id",
          message: `Duplicate delegation ID "${id}" skipped`,
          rowId: id,
        });
        continue;
      }

      const rawStatus = cell("status").toLowerCase();
      const parsedStatus = DelegationStatusSchema.safeParse(rawStatus);

      if (!parsedStatus.success) {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "invalid-status",
          message: `Invalid status "${cell("status") || "(empty)"}"`,
          rowId: id,
        });
        continue;
      }

      const rawLead = normalizeOptional(cell("lead"));

      if (!rawLead) {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "invalid-lead",
          message: "Missing Lead",
          rowId: id,
        });
        continue;
      }

      const leadLinks = parseWikilinks(rawLead);

      if (leadLinks.length > 1) {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "invalid-lead",
          message: "Lead must be a single person link or self",
          rowId: id,
        });
        continue;
      }

      const lead = parsePersonToken(rawLead, resolveTarget, itemsByPath, (target) => {
        warnings.push({
          sourcePath: file.path,
          line: lineNumber,
          code: "unresolved-person",
          message: `Unresolved lead reference "${target}"`,
          rowId: id,
        });
      });

      const rawContributors = normalizeOptional(cell("contributors"));
      const contributors: DelegationPersonRef[] = [];
      const seenContributors = new Set<string>();

      if (rawContributors) {
        for (const token of splitCommaTokens(rawContributors)) {
          const wikiLinks = parseWikilinks(token);

          const entries = wikiLinks.length > 1 ? wikiLinks.map((entry) => entry.raw) : [token];

          for (const entry of entries) {
            const ref = parsePersonToken(entry, resolveTarget, itemsByPath, (target) => {
              warnings.push({
                sourcePath: file.path,
                line: lineNumber,
                code: "unresolved-person",
                message: `Unresolved contributor reference "${target}"`,
                rowId: id,
              });
            });

            const key = delegationPersonKey(ref);

            if (!seenContributors.has(key)) {
              seenContributors.add(key);
              contributors.push(ref);
            }
          }
        }
      }

      const rawAssignedBy = normalizeOptional(cell("assignedBy"));
      let assignedBy: DelegationPersonRef | null = null;

      if (rawAssignedBy && rawAssignedBy !== "…") {
        const assignedByLinks = parseWikilinks(rawAssignedBy);

        if (rawAssignedBy.toLowerCase() !== "self" && assignedByLinks[0]?.raw !== rawAssignedBy) {
          warnings.push({
            sourcePath: file.path,
            line: lineNumber,
            code: "invalid-assigned-by",
            message: "Assigned by must be a single person link or self",
            rowId: id,
          });
        } else {
          assignedBy = parsePersonToken(rawAssignedBy, resolveTarget, itemsByPath, (target) => {
            warnings.push({
              sourcePath: file.path,
              line: lineNumber,
              code: "unresolved-person",
              message: `Unresolved assigner reference "${target}"`,
              rowId: id,
            });
          });

          if (assignedBy.kind === "person" && !assignedBy.resolved) assignedBy = null;
        }
      }

      const rawDue = normalizeOptional(cell("due"));
      let due: string | null = null;

      if (rawDue) {
        const parsedDate = ISO_DATE.test(rawDue) ? parseVaultDate(rawDue) : null;

        if (parsedDate && parsedDate.day !== null) {
          due = parsedDate.text;
        } else {
          warnings.push({
            sourcePath: file.path,
            line: lineNumber,
            code: "invalid-due",
            message: `Invalid Due date "${rawDue}" (expected YYYY-MM-DD)`,
            rowId: id,
          });
        }
      }

      const nextStep = normalizeOptional(cell("nextStep"));
      const result = normalizeOptional(cell("result"));

      const resultLink = parseResultLink(
        normalizeOptional(cell("resultLink")),
        resolveTarget,
        itemsByPath,
      );

      seenIds.add(id);
      items.push({
        id,
        team: rawTeam.toLowerCase(),
        title,
        lead,
        contributors,
        assignedBy,
        status: parsedStatus.data,
        due,
        nextStep,
        result,
        resultLink,
        sourcePath: file.path,
        line: lineNumber,
        private: file.isPrivate,
        links: collectInlineLinks([nextStep, result], resolveTarget, itemsByPath),
      });
    }
  }

  return { items, warnings, tableFound };
}

function normalizeConfiguredPaths(configured: string | string[] | undefined): string[] | null {
  if (!configured) return null;

  const list = Array.isArray(configured) ? configured : [configured];

  const normalized = list
    .map((entry) => entry.trim().replace(/^\.?\//, ""))
    .filter((entry) => entry !== "");

  return normalized.length > 0 ? normalized : null;
}

export function parseDelegationsFromFiles(
  files: readonly VaultFile[],
  resolveTarget: (target: string) => string | null,
  itemsByPath: ReadonlyMap<string, ItemSummary>,
  configured?: string | string[],
): DelegationRegister {
  const configuredPaths = normalizeConfiguredPaths(configured);

  const candidates = configuredPaths
    ? files.filter((file) => configuredPaths.includes(file.path))
    : files.filter((file) => slugOf(file.path).toLowerCase() === "delegations");

  const sorted = candidates.toSorted((left, right) => left.path.localeCompare(right.path));

  if (sorted.length === 0) {
    return { found: false, sources: [], items: [], warnings: [] };
  }

  const items: DelegationItem[] = [];
  const warnings: DelegationWarning[] = [];
  const sources: string[] = [];
  const seenIds = new Set<string>();

  for (const file of sorted) {
    const parsed = parseFileDelegations(file, resolveTarget, itemsByPath, seenIds);
    sources.push(file.path);

    // Not a spread: a register of very many rows would be more arguments than a call can take.
    for (const item of parsed.items) items.push(item);

    for (const warning of parsed.warnings) warnings.push(warning);

    if (!parsed.tableFound) {
      warnings.push({
        sourcePath: file.path,
        line: null,
        code: "missing-table",
        message: "No valid delegation table found in register file",
        rowId: null,
      });
    }
  }

  return { found: true, sources, items, warnings };
}

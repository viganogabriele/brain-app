import { createHash, randomBytes, randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

import {
  ISSUE_DIR,
  IssuePrioritySchema,
  IssueStatusSchema,
  IssueTypeSchema,
  defaultIssueStatus,
  isFieldString,
  isIssuePath,
  issuePriorityToTaskPriority,
  slugOf,
  type AppTask,
  type Fields,
  type IssueConvertToTaskInput,
  type IssueConvertToTaskResult,
  type IssueCreateInput,
  type IssuePriority,
  type IssueRemoveInput,
  type IssueStatus,
  type IssueType,
  type IssueUpdateInput,
  type ProjectIssue,
} from "@brain/shared";
import { z } from "zod";

import type { GitQueue } from "../git/queue.ts";
import type { VaultIndex, Visibility } from "../index/vault-index.ts";
import type { TaskStore } from "../tasks/store.ts";

import { parseFrontmatter } from "../vault/frontmatter.ts";
import { hasPrivateLines, stripPrivateLines } from "../vault/privacy.ts";
import { formatEntry } from "../writer/format.ts";
import { slugify } from "../writer/slug.ts";

export type IssuesQueue = Pick<GitQueue, "blocked" | "pull" | "push" | "runAtomic">;

export interface IssuesDeps {
  root: string;
  index: VaultIndex;
  queue: IssuesQueue;
  tasks: TaskStore;
  now?: () => Date;
  changed?: () => void;
  tasksChanged?: () => void;
  /** Commit subject prefix for issue writes (`app` for the dashboard, `agent` for MCP clients). */
  origin?: "app" | "agent";
}

export type IssuesStatus = 400 | 404 | 409 | 422 | 423 | 500;

export type IssuesOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; status: IssuesStatus; message: string };

interface StoredIssue {
  id: string;
  path: string;
  hash: string;
  projectPath: string;
  projectSlug: string;
  title: string;
  description: string;
  type: IssueType;
  priority: IssuePriority;
  status: IssueStatus;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  taskId: string | null;
  ownPrivate: boolean;
  hasHiddenPrivateLines: boolean;
}

const MissingError = z.object({ code: z.enum(["ENOENT", "ENOTDIR", "ELOOP"]) });
const SyncBlocked = z.object({ status: z.literal(423) });

class Refused extends Error {
  readonly status: IssuesStatus;

  constructor(status: IssuesStatus, message: string) {
    super(message);
    this.status = status;
  }
}

const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

async function writeAtomic(full: string, content: string): Promise<void> {
  await mkdir(dirname(full), { recursive: true });
  const temporary = join(dirname(full), `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);

  try {
    await writeFile(temporary, content, { flag: "wx", mode: 0o644 });
    await rename(temporary, full);
  } catch (error) {
    await rm(temporary, { force: true });

    throw error;
  }
}

async function readIfPresent(full: string): Promise<Buffer | null> {
  try {
    return await readFile(full);
  } catch (error) {
    if (MissingError.safeParse(error).success) return null;

    throw error;
  }
}

function stringField(fields: Fields, keys: string[]): string | null {
  for (const key of keys) {
    const value = fields[key];

    if (isFieldString(value) && value.trim() !== "") return value.trim();
  }

  return null;
}

function humanizeSlug(slug: string): string {
  const words = slug.replace(/[-_]+/g, " ").trim();

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
}

function stripWikilink(raw: string): string {
  const trimmed = raw.trim();
  const match = /^\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/.exec(trimmed);

  return match?.[1]?.trim() ?? trimmed;
}

function serializeIssue(issue: {
  id: string;
  projectPath: string;
  title: string;
  description: string;
  type: IssueType;
  priority: IssuePriority;
  status: IssueStatus;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  taskId: string | null;
  private: boolean;
}): string {
  const lines = [
    "---\n",
    formatEntry("id", issue.id, "\n"),
    formatEntry("project", issue.projectPath, "\n"),
    formatEntry("title", issue.title, "\n"),
    formatEntry("type", issue.type, "\n"),
    formatEntry("priority", issue.priority, "\n"),
    formatEntry("status", issue.status, "\n"),
    formatEntry("archived", issue.archived, "\n"),
    formatEntry("created", issue.createdAt, "\n"),
    formatEntry("updated", issue.updatedAt, "\n"),
  ];

  if (issue.archivedAt) lines.push(formatEntry("archivedAt", issue.archivedAt, "\n"));

  if (issue.taskId) lines.push(formatEntry("taskId", issue.taskId, "\n"));

  if (issue.private) lines.push(formatEntry("private", true, "\n"));

  lines.push("---\n");

  const body = issue.description.replace(/\r\n/g, "\n").trimEnd();

  if (body) lines.push("\n", body, "\n");

  return lines.join("");
}

function defaultTaskNotes(issue: Pick<ProjectIssue, "projectSlug" | "description">): string {
  const header = `Project: [[${issue.projectSlug}]]`;
  const detail = issue.description.trim();

  return detail ? `${header}\n\n${detail}` : header;
}

export function createIssuesService(deps: IssuesDeps) {
  const { root, index, queue, tasks } = deps;
  const origin = deps.origin ?? "app";
  const nowIso = () => (deps.now?.() ?? new Date()).toISOString();

  function resolveProjectReference(rawRef: string | null, folderSlug: string | null) {
    const nodes = index.graphNodes({ includePrivate: true });

    const byPath = (candidate: string) => nodes.find((node) => node.id === candidate);

    const bySlug = (candidate: string) =>
      nodes.find((node) => node.slug.toLowerCase() === candidate.toLowerCase());

    if (rawRef) {
      const cleaned = stripWikilink(rawRef);

      const direct =
        byPath(cleaned) ??
        byPath(cleaned.endsWith(".md") ? cleaned : `${cleaned}.md`) ??
        bySlug(cleaned);

      if (direct) return { projectPath: direct.id, projectSlug: direct.slug };

      const fallbackPath = cleaned.endsWith(".md") ? cleaned : `${cleaned}.md`;

      return { projectPath: fallbackPath, projectSlug: slugOf(fallbackPath) };
    }

    if (folderSlug) {
      const matched = bySlug(folderSlug);

      if (matched) return { projectPath: matched.id, projectSlug: matched.slug };

      return { projectPath: `${folderSlug}.md`, projectSlug: folderSlug };
    }

    return { projectPath: "unknown.md", projectSlug: "unknown" };
  }

  async function scanFiles(): Promise<string[]> {
    let boundary: string;

    try {
      boundary = await realpath(root);
    } catch {
      return [];
    }

    const found: string[] = [];

    async function walk(relDir: string, depth: number): Promise<void> {
      const fullDir = join(root, relDir);
      let entries;

      try {
        if ((await lstat(fullDir)).isSymbolicLink()) return;
        entries = await readdir(fullDir, { withFileTypes: true });
      } catch (error) {
        if (MissingError.safeParse(error).success) return;

        throw error;
      }

      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
        const rel = `${relDir}/${entry.name}`;

        if (entry.isDirectory()) {
          if (depth < 1) await walk(rel, depth + 1);
        } else if (entry.isFile() && isIssuePath(rel)) {
          try {
            const actual = await realpath(join(root, rel));
            const local = relative(boundary, actual);

            if (isAbsolute(local) || local === ".." || local.startsWith("../")) continue;
            found.push(rel);
          } catch {
            // Skip vanished or unreadable entries.
          }
        }
      }
    }

    await walk(ISSUE_DIR, 0);

    return found.toSorted();
  }

  async function readStoredIssue(relPath: string): Promise<StoredIssue | null> {
    if (!isIssuePath(relPath)) return null;
    const full = join(root, relPath);

    if (resolve(root, relPath) !== resolve(full)) return null;

    let info;

    try {
      info = await lstat(full);

      if (!info.isFile() || info.isSymbolicLink()) return null;
    } catch (error) {
      if (MissingError.safeParse(error).success) return null;

      throw error;
    }

    const bytes = await readIfPresent(full);

    if (!bytes) return null;
    const content = bytes.toString("utf8");
    const parsed = parseFrontmatter(content);
    const fields = parsed.ok ? parsed.fields : {};

    const body = content
      .slice(parsed.block.end)
      .replace(/^\r?\n/, "")
      .trimEnd();

    const relInner = relPath.slice(ISSUE_DIR.length + 1);
    const segments = relInner.split("/");
    const folderSlug = segments.length === 2 ? (segments[0] ?? null) : null;
    const fileStem = slugOf(relPath);
    const id = stringField(fields, ["id"]) ?? relInner.replace(/\.md$/i, "").replaceAll("/", "__");

    const { projectPath, projectSlug } = resolveProjectReference(
      stringField(fields, ["project", "item"]),
      folderSlug,
    );

    const headingTitle = /^# +(.+?)\s*$/m.exec(body)?.[1]?.trim() ?? null;
    const title = stringField(fields, ["title"]) ?? headingTitle ?? humanizeSlug(fileStem);

    const parsedType = IssueTypeSchema.safeParse(stringField(fields, ["type"]));
    const type: IssueType = parsedType.success ? parsedType.data : "idea";

    const parsedPriority = IssuePrioritySchema.safeParse(stringField(fields, ["priority"]));
    const priority: IssuePriority = parsedPriority.success ? parsedPriority.data : "normal";

    const rawStatus = stringField(fields, ["status"]);
    const statusArchived = rawStatus === "archived";
    const parsedStatus = IssueStatusSchema.safeParse(rawStatus);

    const status: IssueStatus = parsedStatus.success
      ? parsedStatus.data
      : statusArchived
        ? "done"
        : defaultIssueStatus(type);

    const archived = fields.archived === true || statusArchived;
    const fallbackDate = new Date(info.mtimeMs).toISOString();
    const createdAt = stringField(fields, ["created", "createdAt", "created_at"]) ?? fallbackDate;
    const updatedAt = stringField(fields, ["updated", "updatedAt", "updated_at"]) ?? createdAt;

    const archivedAt = archived
      ? (stringField(fields, ["archivedAt", "archived_at"]) ?? updatedAt)
      : null;

    const taskId = stringField(fields, ["taskId", "task_id"]);
    const ownPrivate = fields.private === true;

    return {
      id,
      path: relPath,
      hash: sha256(bytes),
      projectPath,
      projectSlug,
      title,
      description: body,
      type,
      priority,
      status,
      archived,
      archivedAt,
      createdAt,
      updatedAt,
      taskId,
      ownPrivate,
      hasHiddenPrivateLines: hasPrivateLines(body),
    };
  }

  function toVisible(stored: StoredIssue, visibility: Visibility): ProjectIssue | null {
    const fullItem = index.item(stored.projectPath, { includePrivate: true });

    const isPrivate =
      stored.ownPrivate ||
      index.isPrivatePath(stored.projectPath) ||
      (fullItem !== null && fullItem.private);

    if (!visibility.includePrivate && isPrivate) return null;

    const visibleItem = index.item(stored.projectPath, visibility);

    return {
      id: stored.id,
      path: stored.path,
      hash: stored.hash,
      projectPath: stored.projectPath,
      projectSlug: visibleItem?.slug ?? stored.projectSlug,
      projectTitle: visibleItem?.title ?? humanizeSlug(stored.projectSlug),
      projectCollection: visibleItem?.collection ?? null,
      title: stored.title,
      description: visibility.includePrivate
        ? stored.description
        : stripPrivateLines(stored.description).trimEnd(),
      type: stored.type,
      priority: stored.priority,
      status: stored.status,
      archived: stored.archived,
      archivedAt: stored.archivedAt,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
      taskId: stored.taskId,
      private: isPrivate,
    };
  }

  async function readAllStored(): Promise<StoredIssue[]> {
    const paths = await scanFiles();
    const loaded = await Promise.all(paths.map((path) => readStoredIssue(path)));

    return loaded.flatMap((entry) => (entry ? [entry] : []));
  }

  async function list(visibility: Visibility, projectPath?: string): Promise<ProjectIssue[]> {
    const stored = await readAllStored();

    const visible = stored.flatMap((entry) => {
      const issue = toVisible(entry, visibility);

      if (!issue) return [];

      if (projectPath && issue.projectPath !== projectPath) return [];

      return [issue];
    });

    return visible.toSorted(
      (left, right) =>
        Number(left.archived) - Number(right.archived) ||
        right.createdAt.localeCompare(left.createdAt) ||
        left.id.localeCompare(right.id),
    );
  }

  async function findById(id: string, visibility: Visibility): Promise<StoredIssue | null> {
    const stored = await readAllStored();
    const match = stored.find((entry) => entry.id === id);

    if (!match || !toVisible(match, visibility)) return null;

    return match;
  }

  async function chooseFilePath(projectSlug: string, title: string, id: string): Promise<string> {
    const safeProject = slugify(projectSlug) || "item";
    const baseSlug = slugify(title) || "issue";
    const first = `${ISSUE_DIR}/${safeProject}/${baseSlug}.md`;

    if ((await readIfPresent(join(root, first))) === null) return first;

    for (let suffix = 2; suffix <= 99; suffix += 1) {
      const candidate = `${ISSUE_DIR}/${safeProject}/${baseSlug}-${suffix}.md`;

      if ((await readIfPresent(join(root, candidate))) === null) return candidate;
    }

    return `${ISSUE_DIR}/${safeProject}/${baseSlug}-${id.slice(0, 8)}.md`;
  }

  async function attempt<T>(
    label: string,
    job: (
      commit: (path: string, message: string) => Promise<string | null>,
    ) => Promise<{ data: T; tasksChanged?: boolean }>,
  ): Promise<IssuesOutcome<T>> {
    try {
      if (queue.blocked) throw new Refused(423, "Sync conflict: resolve it before writing");

      try {
        await queue.pull();
      } catch (error) {
        console.error("Pull before issue write failed; continuing offline", error);
      }

      if (queue.blocked) throw new Refused(423, "Sync conflict: resolve it before writing");

      const outcome = await queue.runAtomic(label, (transaction) =>
        job((path, message) => transaction.commitPaths([path], message)),
      );

      if (outcome.tasksChanged) deps.tasksChanged?.();
      deps.changed?.();
      void queue.push().catch(() => {});

      return { ok: true, data: outcome.data };
    } catch (error) {
      if (SyncBlocked.safeParse(error).success) {
        return { ok: false, status: 423, message: "Sync conflict: resolve it before writing" };
      }

      if (error instanceof Refused) {
        return { ok: false, status: error.status, message: error.message };
      }

      throw error;
    }
  }

  function create(
    input: IssueCreateInput,
    visibility: Visibility,
  ): Promise<IssuesOutcome<ProjectIssue>> {
    return attempt("create issue", async (commitPath) => {
      const target = index.item(input.projectPath, visibility);

      if (!target) throw new Refused(404, "Target item not found");

      const id = randomUUID();
      const timestamp = nowIso();
      const status = input.status ?? defaultIssueStatus(input.type);
      const path = await chooseFilePath(target.slug, input.title, id);
      const full = join(root, path);

      const content = serializeIssue({
        id,
        projectPath: target.path,
        title: input.title,
        description: input.description,
        type: input.type,
        priority: input.priority,
        status,
        archived: false,
        archivedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        taskId: null,
        private: false,
      });

      await writeAtomic(full, content);

      try {
        await commitPath(path, `${origin}: create issue ${path}`);
      } catch (error) {
        await rm(full, { force: true });

        throw error;
      }

      const saved = await readStoredIssue(path);
      const visible = saved ? toVisible(saved, visibility) : null;

      if (!visible) throw new Refused(500, "Created issue could not be read back");

      return { data: visible };
    });
  }

  function update(
    id: string,
    patch: IssueUpdateInput,
    visibility: Visibility,
  ): Promise<IssuesOutcome<ProjectIssue>> {
    return attempt("update issue", async (commitPath) => {
      const current = await findById(id, visibility);

      if (!current) throw new Refused(404, "Issue not found");

      if (current.hash !== patch.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      if (!visibility.includePrivate && current.hasHiddenPrivateLines) {
        throw new Refused(422, "This issue has private lines: turn on Show private to edit it");
      }

      const timestamp = nowIso();
      const nextArchived = patch.archived ?? current.archived;

      const nextArchivedAt = nextArchived
        ? current.archived
          ? (current.archivedAt ?? timestamp)
          : timestamp
        : null;

      const content = serializeIssue({
        id: current.id,
        projectPath: current.projectPath,
        title: patch.title ?? current.title,
        description: patch.description ?? current.description,
        type: patch.type ?? current.type,
        priority: patch.priority ?? current.priority,
        status: patch.status ?? current.status,
        archived: nextArchived,
        archivedAt: nextArchivedAt,
        createdAt: current.createdAt,
        updatedAt: timestamp,
        taskId: current.taskId,
        private: current.ownPrivate,
      });

      const full = join(root, current.path);
      const previousBytes = await readIfPresent(full);

      if (!previousBytes) throw new Refused(404, "Issue not found");

      if (sha256(previousBytes) !== patch.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      await writeAtomic(full, content);

      const verb =
        patch.archived !== undefined && patch.archived !== current.archived
          ? patch.archived
            ? "archive issue"
            : "unarchive issue"
          : "update issue";

      try {
        await commitPath(current.path, `${origin}: ${verb} ${current.path}`);
      } catch (error) {
        await writeFile(full, previousBytes);

        throw error;
      }

      const saved = await readStoredIssue(current.path);
      const visible = saved ? toVisible(saved, visibility) : null;

      if (!visible) throw new Refused(500, "Updated issue could not be read back");

      return { data: visible };
    });
  }

  function remove(
    id: string,
    input: IssueRemoveInput,
    visibility: Visibility,
  ): Promise<IssuesOutcome<{ removed: boolean }>> {
    return attempt("delete issue", async (commitPath) => {
      const current = await findById(id, visibility);

      if (!current) throw new Refused(404, "Issue not found");

      if (current.hash !== input.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      const full = join(root, current.path);
      const previousBytes = await readIfPresent(full);

      if (!previousBytes) throw new Refused(404, "Issue not found");

      if (sha256(previousBytes) !== input.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      await rm(full, { force: true });

      try {
        await commitPath(current.path, `${origin}: delete issue ${current.path}`);
      } catch (error) {
        await writeFile(full, previousBytes);

        throw error;
      }

      return { data: { removed: true } };
    });
  }

  function convertToTask(
    id: string,
    input: IssueConvertToTaskInput,
    visibility: Visibility,
  ): Promise<IssuesOutcome<IssueConvertToTaskResult>> {
    return attempt("convert issue to task", async (commitPath) => {
      const current = await findById(id, visibility);

      if (!current) throw new Refused(404, "Issue not found");

      if (current.hash !== input.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      if (!visibility.includePrivate && current.hasHiddenPrivateLines) {
        throw new Refused(422, "This issue has private lines: turn on Show private to edit it");
      }

      if (input.listId && !tasks.lists().some((entry) => entry.id === input.listId)) {
        throw new Refused(400, "Task list not found");
      }

      const full = join(root, current.path);
      const previousBytes = await readIfPresent(full);

      if (!previousBytes) throw new Refused(404, "Issue not found");

      if (sha256(previousBytes) !== input.baseHash) {
        throw new Refused(409, "The issue changed since it was read");
      }

      const visibleBefore = toVisible(current, visibility);

      if (!visibleBefore) throw new Refused(404, "Issue not found");

      const createdTask: AppTask = tasks.create({
        title: input.title ?? visibleBefore.title,
        notes: input.notes ?? defaultTaskNotes(visibleBefore),
        due: input.due ?? null,
        priority: input.priority ?? issuePriorityToTaskPriority(current.priority),
        listId: input.listId ?? null,
      });

      const timestamp = nowIso();
      const nextStatus: IssueStatus = current.status === "evaluating" ? "todo" : current.status;

      const content = serializeIssue({
        id: current.id,
        projectPath: current.projectPath,
        title: current.title,
        description: current.description,
        type: current.type,
        priority: current.priority,
        status: nextStatus,
        archived: current.archived,
        archivedAt: current.archivedAt,
        createdAt: current.createdAt,
        updatedAt: timestamp,
        taskId: createdTask.id,
        private: current.ownPrivate,
      });

      try {
        await writeAtomic(full, content);
        await commitPath(current.path, `${origin}: convert issue to task ${current.path}`);
      } catch (error) {
        await writeFile(full, previousBytes).catch(() => {});
        tasks.remove(createdTask.id, createdTask.version);

        throw error;
      }

      const saved = await readStoredIssue(current.path);
      const visibleAfter = saved ? toVisible(saved, visibility) : null;

      if (!visibleAfter) throw new Refused(500, "Updated issue could not be read back");

      return { data: { issue: visibleAfter, task: createdTask }, tasksChanged: true };
    });
  }

  return { list, create, update, remove, convertToTask };
}

export type IssuesService = ReturnType<typeof createIssuesService>;

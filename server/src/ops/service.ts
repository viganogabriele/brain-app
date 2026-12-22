import { createHash, randomBytes } from "node:crypto";
import {
  lstat,
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { slugOf } from "@brain/shared";
import { z } from "zod";

import type {
  ApiError,
  CreateItemRequest,
  DocumentRequest,
  FieldValue,
  ProblemKind,
  SetFieldRequest,
  SetFieldsRequest,
  WritableValue,
  WriteResult,
  WriteSourceRequest,
} from "@brain/shared";

import type { GitQueue, GitQueueTransaction } from "../git/queue.ts";
import type { Visibility, VaultIndex } from "../index/vault-index.ts";
import type { VaultFile } from "../vault/types.ts";
import type { WriteOutcome } from "../writer/set-field.ts";

import { genericProblems } from "../index/problems.ts";
import { isRaw } from "../index/visibility.ts";
import { parseBrainSchema } from "../schema/brain-schema.ts";
import { compileRules } from "../vault/globs.ts";
import { isCandidatePath, toVaultFile } from "../vault/read-file.ts";
import { createItemContent } from "../writer/create-item.ts";
import { setField } from "../writer/set-field.ts";
import { slugify } from "../writer/slug.ts";

export type OpsQueue = Pick<GitQueue, "blocked" | "pull" | "push" | "runAtomic">;

export interface OpsDeps {
  /** The vault's git clone. */
  root: string;
  index: VaultIndex;
  queue: OpsQueue;
  /** Commit subject prefix for vault writes (`app` for the dashboard, `agent` for MCP clients). */
  origin?: "app" | "agent";
}

export type OpsStatus = 403 | 404 | 409 | 422 | 423 | 500;

export type OpsResult =
  | { ok: true; result: WriteResult }
  | { ok: false; status: OpsStatus; error: ApiError["error"] };

export interface OpsService {
  setField(request: SetFieldRequest, visibility: Visibility): Promise<OpsResult>;
  setFields(request: SetFieldsRequest, visibility: Visibility): Promise<OpsResult>;
  createDocument(request: DocumentRequest, visibility: Visibility): Promise<OpsResult>;
  createItem(request: CreateItemRequest, visibility: Visibility): Promise<OpsResult>;
  writeSource(request: WriteSourceRequest, visibility: Visibility): Promise<OpsResult>;
}

const CODES = {
  403: "readonly",
  404: "not-found",
  409: "conflict",
  422: "invalid",
  423: "sync-blocked",
  500: "internal",
} as const;

/** The problems a write is refused for (SPEC §5.7): the ones a single file can have by itself. */
const WRITE_PROBLEMS: ProblemKind[] = [
  "frontmatter",
  "missing-required",
  "wrong-type",
  "enum-value",
];

const MissingSchema = z.object({ code: z.literal("ENOENT") });
const MissingFile = z.object({ code: z.enum(["ENOENT", "ENOTDIR"]) });
const SyncBlocked = z.object({ status: z.literal(423) });

const syncBlocked = () => new Refused(423, "Sync conflict: resolve it before writing");

class Refused extends Error {
  readonly status: OpsStatus;

  constructor(status: OpsStatus, message: string) {
    super(message);
    this.status = status;
  }
}

/** A field's entries: the list itself, or the one value it holds. */
function listOf(value: FieldValue | undefined): (string | number | boolean | null)[] {
  if (Array.isArray(value)) return value;

  if (value === null || value === undefined || value === "") return [];

  return [isRaw(value) ? value.raw : value];
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function notFound(): Refused {
  return new Refused(404, "Item not found");
}

function fromOutcome(outcome: WriteOutcome): string {
  if (outcome.ok) return outcome.content;

  throw new Refused(outcome.refusal.code === "readonly" ? 403 : 422, outcome.refusal.message);
}

async function writeAtomic(full: string, bytes: Buffer, mode: number): Promise<void> {
  const temporary = join(dirname(full), `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);

  try {
    await writeFile(temporary, bytes, { mode, flag: "wx" });
    await chmod(temporary, mode);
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
    if (MissingFile.safeParse(error).success) return null;

    throw error;
  }
}

async function slugsOnDisk(root: string, directory = ""): Promise<Set<string>> {
  const slugs = new Set<string>();

  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    const path = directory ? `${directory}/${entry.name}` : entry.name;

    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;

    if (entry.isDirectory()) {
      for (const slug of await slugsOnDisk(root, path)) slugs.add(slug);
    } else if (entry.name.endsWith(".md")) {
      slugs.add(slugOf(path).toLowerCase());
    }
  }

  return slugs;
}

export function createOpsService(deps: OpsDeps): OpsService {
  const { root, index, queue } = deps;
  const origin = deps.origin ?? "app";

  async function attempt(
    paths: string[],
    job: (transaction: GitQueueTransaction) => Promise<WriteResult>,
  ): Promise<OpsResult> {
    try {
      await guard();

      return {
        ok: true,
        result: await queue.runAtomic("dashboard operation", async (transaction) => {
          await index.refresh(paths);

          return job(transaction);
        }),
      };
    } catch (error) {
      if (SyncBlocked.safeParse(error).success) {
        return {
          ok: false,
          status: 423,
          error: { code: CODES[423], message: "Sync conflict: resolve it before writing" },
        };
      }

      if (error instanceof Refused) {
        return {
          ok: false,
          status: error.status,
          error: { code: CODES[error.status], message: error.message },
        };
      }

      throw error;
    }
  }

  async function guard(): Promise<void> {
    if (queue.blocked) throw syncBlocked();

    try {
      await queue.pull();
    } catch (error) {
      console.error("Pull before write failed; continuing offline", error);
    }

    if (queue.blocked) throw syncBlocked();
  }

  async function problemsOf(file: VaultFile | null): Promise<Map<string, string>> {
    if (!file) return new Map();
    let schemaText: string | null = null;

    try {
      schemaText = await readFile(join(root, ".brain/schema.json"), "utf8");
    } catch (error) {
      if (!MissingSchema.safeParse(error).success) throw error;
    }

    const { schema } = parseBrainSchema(schemaText);

    const problems = genericProblems([file], index.model, schema, (target) => target).filter(
      (problem) => problem.path === file.path && WRITE_PROBLEMS.includes(problem.kind),
    );

    return new Map(
      problems.map((problem) => [
        problem.id,
        problem.kind === "missing-required" || !problem.field
          ? problem.message
          : `${problem.field}: ${problem.message}`,
      ]),
    );
  }

  async function validate(previous: VaultFile | null, path: string, content: string) {
    const rules = compileRules(index.model.rules);
    const known = await problemsOf(previous);
    const next = await problemsOf(toVaultFile(path, Buffer.from(content), 0, rules));
    const added = [...next].flatMap(([id, message]) => (known.has(id) ? [] : [message]));

    if (added.length > 0) throw new Refused(422, added.join("; "));
  }

  async function load(path: string, visibility: Visibility) {
    const rules = compileRules(index.model.rules);

    if (path.includes("\\") || path.includes("\0") || !isCandidatePath(path, rules)) {
      throw notFound();
    }

    const full = join(root, path);
    const info = await stat(full).catch(() => null);
    const bytes = info?.isFile() ? await readIfPresent(full) : null;

    if (!info || !bytes) throw notFound();

    if (!index.item(path, visibility)) throw notFound();
    const file = toVaultFile(path, bytes, info.mtimeMs, rules);

    if (file.isTemplate || (!visibility.includePrivate && file.isPrivate)) throw notFound();

    if (file.isReadonly) throw new Refused(403, "This file is read-only");

    return { file, bytes, mode: info.mode & 0o777 };
  }

  async function restore(
    transaction: GitQueueTransaction,
    path: string,
    previous: { bytes: Buffer; mode: number } | null,
  ) {
    await transaction.git(["reset", "-q", "--", path]);

    if (previous) await writeAtomic(join(root, path), previous.bytes, previous.mode);
    else await rm(join(root, path), { force: true });
  }

  async function land(
    transaction: GitQueueTransaction,
    path: string,
    content: string,
    previous: { bytes: Buffer; mode: number } | null,
    operation: string,
  ): Promise<WriteResult> {
    const full = join(root, path);
    const bytes = Buffer.from(content);
    await mkdir(dirname(full), { recursive: true });
    await writeAtomic(full, bytes, previous?.mode ?? 0o644);
    let commit: string | null;

    try {
      commit = await transaction.commitPaths([path], `${origin}: ${operation} ${path}`);
    } catch (error) {
      await restore(transaction, path, previous);

      throw new Refused(
        SyncBlocked.safeParse(error).success ? 423 : 500,
        SyncBlocked.safeParse(error).success
          ? "Sync conflict: resolve it before writing"
          : "The change could not be committed and was undone",
      );
    }

    if (commit === null) {
      await restore(transaction, path, previous);

      throw new Refused(500, "The change could not be committed and was undone");
    }

    await index.reload([path]);
    void queue.push().catch(() => {});

    return { commit, path, hash: sha256(bytes) };
  }

  async function edit(
    transaction: GitQueueTransaction,
    path: string,
    baseHash: string,
    visibility: Visibility,
    operation: string,
    compute: (content: string) => string,
  ): Promise<WriteResult> {
    const current = await load(path, visibility);

    if (sha256(current.bytes) !== baseHash) {
      throw new Refused(409, "The file changed since it was read");
    }

    if (!Buffer.from(current.file.content).equals(current.bytes)) {
      throw new Refused(422, "The file is not valid UTF-8 and cannot be edited here");
    }

    const content = compute(current.file.content);

    if (content === current.file.content) throw new Refused(422, "Nothing to change");
    await validate(current.file, path, content);

    return land(transaction, path, content, current, operation);
  }

  /**
   * Without private items a value was shown with "…" where it links to something private. What comes back is
   * put together with what the file really says, so an edit never writes the placeholder over the link.
   */
  function withHidden(
    path: string,
    key: string,
    value: WritableValue,
    visibility: Visibility,
  ): WritableValue {
    if (visibility.includePrivate) return value;
    const real = listOf(index.item(path, { includePrivate: true })?.fields[key]);
    const shown = listOf(index.item(path, visibility)?.fields[key]);

    const hidden = real.flatMap((entry, at) =>
      entry === shown[at] ? [] : [{ entry, shown: shown[at] }],
    );

    if (hidden.length === 0) return value;

    const next = listOf(value).map((entry) => {
      const at = hidden.findIndex((item) => item.entry === entry || item.shown === entry);

      return at === -1 ? entry : (hidden.splice(at, 1)[0]?.entry ?? entry);
    });

    if (hidden.length > 0 || !Array.isArray(value))
      throw new Refused(422, `${key} has something private in it: turn on Show private to edit it`);

    return next;
  }

  return {
    setField: (request, visibility) =>
      attempt([request.path], (transaction) =>
        edit(transaction, request.path, request.baseHash, visibility, "setField", (content) =>
          fromOutcome(
            setField(
              content,
              request.key,
              withHidden(request.path, request.key, request.value, visibility),
            ),
          ),
        ),
      ),

    setFields: (request, visibility) =>
      attempt([request.path], (transaction) =>
        edit(transaction, request.path, request.baseHash, visibility, "setFields", (content) => {
          let next = content;

          for (const [key, value] of Object.entries(request.fields))
            next = fromOutcome(
              setField(next, key, withHidden(request.path, key, value, visibility)),
            );

          return next;
        }),
      ),
    writeSource: (request, visibility) =>
      attempt([request.path], (transaction) =>
        edit(transaction, request.path, request.baseHash, visibility, "writeSource", (content) => {
          if (!visibility.includePrivate && /\[private\]/i.test(content)) {
            throw new Refused(422, "This file has private lines: turn on Show private to edit it");
          }

          if (
            !visibility.includePrivate &&
            toVaultFile(
              request.path,
              Buffer.from(request.content),
              0,
              compileRules(index.model.rules),
            ).isPrivate
          ) {
            throw new Refused(403, "Turn on Show private to mark a file private");
          }

          return request.content;
        }),
      ),

    createDocument: (request, visibility) =>
      attempt([], async (transaction) => {
        const category = slugify(request.category);
        const slug = slugify(request.name.replace(/\.md$/i, ""));

        if (!category || !slug || slug === "template")
          throw new Refused(422, "Choose a usable category and file name");
        const path = `documents/${category}/${slug}.md`;
        const rules = compileRules(index.model.rules);

        if (!isCandidatePath(path, rules) || rules.isReadonly(path))
          throw new Refused(403, "This document location is unavailable");

        if (
          !visibility.includePrivate &&
          toVaultFile(path, Buffer.from(request.content), 0, rules).isPrivate
        )
          throw new Refused(403, "Turn on Show private to create this document");

        for (const part of ["documents", `documents/${category}`]) {
          const info = await lstat(join(root, part)).catch((error) => {
            if (error.code !== "ENOENT") throw error;

            return null;
          });

          if (info && !info.isDirectory()) throw new Refused(422, "Invalid document folder");
        }

        const existingTarget = await lstat(join(root, path)).catch((error) => {
          if (error.code !== "ENOENT") throw error;

          return null;
        });

        if (existingTarget || (await slugsOnDisk(root)).has(slug))
          throw new Refused(
            422,
            "This name is in use. Choose another name or attach the existing file.",
          );
        await validate(null, path, request.content);

        return land(transaction, path, request.content, null, "createDocument");
      }),
    createItem: (request) =>
      attempt([], async (transaction) => {
        const collection = index.model.collections.find((item) => item.name === request.collection);

        if (!collection) throw new Refused(404, "Collection not found");
        const titleField = collection.titleField ?? "title";
        const title = z.string().safeParse(request.fields[titleField]);

        if (!title.success || title.data.trim() === "") {
          throw new Refused(422, `${titleField} is required`);
        }

        const slug = slugify(title.data);

        if (slug === "" || slug === "template") {
          throw new Refused(422, `${titleField} does not make a usable file name`);
        }

        if ((await slugsOnDisk(root)).has(slug)) {
          throw new Refused(422, `The slug "${slug}" is already used in the vault`);
        }

        const path = `${collection.folder}/${slug}.md`;

        if (!isCandidatePath(path, compileRules(index.model.rules))) {
          throw new Refused(422, `The collection's folder cannot hold new items`);
        }

        if (compileRules(index.model.rules).isReadonly(path)) {
          throw new Refused(403, "This file is read-only");
        }

        const template = collection.template
          ? await readIfPresent(join(root, collection.template))
          : null;

        const declared = collection.fields
          .filter((field) => field.declared)
          .map((field) => field.name);

        const content = fromOutcome(
          createItemContent(template?.toString("utf8") ?? null, request.fields, declared),
        );

        await validate(null, path, content);

        return land(transaction, path, content, null, "createItem");
      }),
  };
}

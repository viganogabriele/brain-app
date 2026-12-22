import { readFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { todayIn, linkKey, isFieldString } from "@brain/shared";
import type {
  Collection,
  DelegationRegister,
  Graph,
  ItemDetail,
  ItemSummary,
  LinkRef,
  Problem,
} from "@brain/shared";
import { parseBrainSchema, rulesOf } from "../schema/brain-schema.ts";
import type { BrainSchema } from "../schema/brain-schema.ts";
import { buildVaultModel } from "../schema/model.ts";
import { compileRules } from "../vault/globs.ts";
import { isTemplatePath } from "../vault/read-file.ts";
import type { VaultFile, VaultModel } from "../vault/types.ts";
import { agendaEntries, staleEntries, todayEntries } from "./agenda.ts";
import { createShellCheckRunner } from "./check-runner.ts";
import type { CheckRunner } from "./check-runner.ts";
import { parseDelegationsFromFiles } from "./delegations.ts";
import { excerptOf } from "./excerpt.ts";
import { linkResolver, resolvedLinks } from "./links.ts";
import { checkProblems, genericProblems, problem } from "./problems.ts";
import { readIndexFile, scanIndexFiles } from "./read.ts";
import { VaultSearch } from "./search.ts";
import { publicFile, publicRedactor } from "./visibility.ts";

export interface IndexOptions {
  timezone: string;
  /** Fixed trusted schema for an agent worktree; null means no schema. */
  trustedSchema?: string | null;
  now?: () => Date;
  checkRunner?: CheckRunner;
  checkDebounceMs?: number;
  /** Server-configured check command; overrides `.brain/schema.json` `check`. */
  checkCommand?: string | null;
  /** Opt-in: allow executing `.brain/schema.json` `check` command. */
  allowVaultCheck?: boolean;
}

export interface IndexChange {
  version: number;
  changed: Array<{ path: string; private: boolean }>;
}

export interface Visibility {
  includePrivate: boolean;
}

interface View {
  resolveTarget: (target: string) => string | null;
  files: Map<string, VaultFile>;
  items: Map<string, ItemSummary>;
  links: Map<string, LinkRef[]>;
  model: VaultModel;
  problems: Problem[];
  delegations: DelegationRegister;
}

function makeView(
  files: VaultFile[],
  templates: VaultFile[],
  schema: BrainSchema | null,
  schemaError: string | null,
  resolveLink: (target: string) => string | null,
  sources?: Map<string, VaultFile>,
  problemResolver = resolveLink,
): View {
  const model = buildVaultModel({ items: files, templates }, schema, schemaError);

  const aliases = (file: VaultFile) => {
    const collection = model.collections.find((c) => c.name === model.collectionOf(file.path));
    const names = collection?.fields.filter((f) => f.alias).map((f) => f.name) ?? ["aliases"];

    const values = names
      .flatMap((name) => [file.frontmatter.fields[name]].flat())
      .flatMap((value) => (isFieldString(value) && value.trim() ? [value.trim()] : []));

    return [...new Set(values)];
  };

  const namesByPath = new Map(files.map((file) => [file.path, aliases(file)]));
  const owners = new Map<string, Set<string>>();

  for (const [path, names] of namesByPath) {
    for (const name of names) {
      const key = linkKey(name);
      const paths = owners.get(key) ?? new Set<string>();
      paths.add(path);
      owners.set(key, paths);
    }
  }

  function aliasPath(target: string) {
    const paths = owners.get(linkKey(target));

    return paths?.size === 1 ? (paths.values().next().value ?? null) : null;
  }

  const resolveTarget = (target: string) =>
    resolveLink(target) ?? (problemResolver(target) ? null : aliasPath(target));

  const links = new Map(files.map((file) => [file.path, resolvedLinks(file, resolveTarget)]));

  const problems = genericProblems(
    files,
    model,
    schema,
    (target) => problemResolver(target) ?? aliasPath(target),
    sources,
  );

  for (const [name, paths] of owners) {
    if (paths.size < 2) continue;

    for (const path of paths)
      problems.push(
        problem("duplicate-alias", path, `Alias "${name}" is shared by ${paths.size} files`),
      );
  }

  const neighbors = new Map<string, Set<string>>();

  for (const [path, refs] of links) {
    for (const ref of refs) {
      // A page linking to itself is not connected to anything.
      if (!ref.resolved || ref.resolved === path) continue;

      for (const [from, to] of [
        [path, ref.resolved],
        [ref.resolved, path],
      ]) {
        if (from === undefined || to === undefined) continue;
        const set = neighbors.get(from) ?? new Set<string>();
        set.add(to);
        neighbors.set(from, set);
      }
    }
  }

  const titles = new Map(files.map((file) => [file.path, model.titleOf(file)]));

  const titleOfTarget = (target: string) => titles.get(resolveTarget(target) ?? "") ?? null;

  const items = new Map(
    files.map((file) => [
      file.path,
      {
        path: file.path,
        slug: file.slug,
        title: model.titleOf(file),
        aliases: namesByPath.get(file.path)?.length ? namesByPath.get(file.path) : undefined,
        collection: model.collectionOf(file.path),
        fields: file.frontmatter.fields,
        private: file.isPrivate,
        readonly: file.isReadonly,
        hash: file.hash,
        linkCount: neighbors.get(file.path)?.size ?? 0,
        excerpt: excerptOf(file.body, titleOfTarget) || undefined,
      },
    ]),
  );

  const delegations = parseDelegationsFromFiles(files, resolveTarget, items, schema?.delegations);

  return {
    resolveTarget,
    files: new Map(files.map((file) => [file.path, file])),
    items,
    links,
    model,
    problems,
    delegations,
  };
}

export class VaultIndex {
  readonly root: string;
  private revision = 1;
  private files = new Map<string, VaultFile>();
  private schema: BrainSchema | null = null;
  private schemaText: string | null = null;
  private schemaError: string | null = null;
  private full: View = makeView([], [], null, null, () => null);
  private visible: View = this.full;
  private searchIndex = new VaultSearch(new Map(), new Map(), new Map(), new Map());
  private checks: Problem[] = [];
  private readErrors = new Map<string, Problem>();
  private readonly deletedPrivate = new Set<string>();
  private readonly listeners = new Set<(change: IndexChange) => void>();
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private checkGeneration = 0;
  private checkRunning: Promise<void> | null = null;
  private closed = false;
  private pending: Promise<IndexChange | null> = Promise.resolve(null);
  private readonly runner: CheckRunner;
  private readonly options: IndexOptions;
  private constructor(root: string, options: IndexOptions) {
    this.options = options;
    this.root = resolve(root);
    this.runner = options.checkRunner ?? createShellCheckRunner();
  }
  static async open(root: string, options: IndexOptions): Promise<VaultIndex> {
    const index = new VaultIndex(root, options);
    await index.scan();
    index.rebuild();
    index.scheduleCheck();

    return index;
  }
  get version() {
    return this.revision;
  }
  get schemaSource(): string | null {
    return this.schemaText;
  }
  get model() {
    return this.full.model;
  }
  private view(v: Visibility) {
    return v.includePrivate ? this.full : this.visible;
  }
  private day() {
    return todayIn(this.options.timezone, this.options.now?.() ?? new Date());
  }
  private redactor() {
    return publicRedactor(
      [...this.files.values()],
      [...this.deletedPrivate].filter((path) => !this.files.has(path)),
      this.full.resolveTarget,
    );
  }
  collections(v: Visibility): Collection[] {
    const view = this.view(v);

    return view.model.collections.map((collection) => ({
      ...collection,
      count: [...view.items.values()].filter((item) => item.collection === collection.name).length,
    }));
  }
  /** How many items (of one collection, or of the whole vault) this visibility leaves out. */
  hiddenCount(v: Visibility, collection?: string): number {
    if (v.includePrivate) return 0;

    return [...this.full.items.values()].filter(
      (item) =>
        !this.visible.items.has(item.path) &&
        (collection === undefined || item.collection === collection),
    ).length;
  }
  notesCount(v: Visibility) {
    return this.notes(v).length;
  }
  items(collection: string, v: Visibility): ItemSummary[] | null {
    const view = this.view(v);

    if (!view.model.collections.some((candidate) => candidate.name === collection)) return null;

    return [...view.items.values()]
      .filter((item) => item.collection === collection)
      .toSorted((a, b) => a.title.localeCompare(b.title) || a.path.localeCompare(b.path));
  }
  notes(v: Visibility): ItemSummary[] {
    return [...this.view(v).items.values()]
      .filter((item) => item.collection === null)
      .toSorted((a, b) => a.path.localeCompare(b.path));
  }
  delegations(v: Visibility): DelegationRegister {
    return this.view(v).delegations;
  }
  item(path: string, v: Visibility): Omit<ItemDetail, "history"> | null {
    const view = this.view(v);
    const item = view.items.get(path);
    const file = view.files.get(path);
    const raw = this.files.get(path);

    if (!item || !file || !raw) return null;
    const refs = view.links.get(path) ?? [];

    const linked = [...view.items.values()]
      .flatMap((candidate) => {
        const outgoing = refs.some((ref) => ref.resolved === candidate.path);

        const incoming =
          view.links.get(candidate.path)?.some((ref) => ref.resolved === path) ?? false;

        const incomingFields = (view.links.get(candidate.path) ?? []).flatMap((ref) =>
          ref.resolved === path && ref.field ? [ref.field] : [],
        );

        return outgoing || incoming
          ? [
              {
                item: candidate,
                outgoing,
                incoming,
                incomingFields: incomingFields.length ? incomingFields : undefined,
              },
            ]
          : [];
      })
      .toSorted((a, b) => a.item.title.localeCompare(b.item.title));

    return {
      ...item,
      body: file.body,
      source: v.includePrivate || raw.content === file.content ? raw.content : null,
      frontmatterError: file.frontmatter.error,
      links: refs,
      linked,
      problems: this.problems(v).filter((entry) => entry.path === path),
    };
  }
  graphNodes(v: Visibility) {
    const view = this.view(v);

    return [...view.items.values()].map((item) => ({
      id: item.path,
      modified: item.path.startsWith("documents/") ? view.files.get(item.path)?.mtimeMs : undefined,
      slug: item.slug,
      title: item.title,
      collection: item.collection,
      linkCount: item.linkCount,
      aliases: item.aliases,
      tags: z.array(z.string()).safeParse(item.fields.tags).data ?? [],
    }));
  }
  graph(v: Visibility): Graph {
    const view = this.view(v);
    const edges = new Map<string, { source: string; target: string }>();

    for (const [path, refs] of view.links)
      for (const ref of refs) {
        if (!ref.resolved || ref.resolved === path || !view.items.has(ref.resolved)) continue;
        const source = path < ref.resolved ? path : ref.resolved;
        const target = path < ref.resolved ? ref.resolved : path;
        edges.set(JSON.stringify([source, target]), { source, target });
      }

    return {
      nodes: this.graphNodes(v),
      edges: [...edges.values()],
    };
  }
  search(query: string, limit: number, v: Visibility) {
    return this.searchIndex.search(query, limit, this.view(v).items, v.includePrivate);
  }
  agenda(from: string, to: string, v: Visibility) {
    const view = this.view(v);

    return agendaEntries([...view.items.values()], view.model, this.day()).filter(
      (entry) => entry.day >= from && entry.day <= to,
    );
  }
  today(v: Visibility) {
    const view = this.view(v);
    const today = this.day();
    const items = [...view.items.values()];

    const stale = staleEntries(items, view.model, today);

    const keepInTouch = stale
      .filter((entry) => entry.tier !== undefined)
      .toSorted((a, b) => (b.priority ?? -1) - (a.priority ?? -1) || b.ageDays - a.ageDays);

    return {
      today,
      agenda: todayEntries(agendaEntries(items, view.model, today), view.model, today),
      stale: stale.slice(0, 5),
      keepInTouch,
      problemCount: this.problems(v).length,
      quickAddCollection:
        view.model.collections.find((collection) => collection.doneField !== null)?.name ?? null,
    };
  }
  problems(v: Visibility): Problem[] {
    const redact = this.redactor();

    const privatePaths = v.includePrivate
      ? []
      : [
          ...[...this.files.values()].flatMap((file) => (file.isPrivate ? [file.path] : [])),
          ...this.deletedPrivate,
        ];

    const checks = v.includePrivate
      ? this.checks
      : this.checks.flatMap((entry) => {
          if (entry.path && this.isPrivatePath(entry.path)) return [];
          const message = redact(entry.message);

          if (message !== entry.message || /\[private\]/i.test(message)) return [];

          if (privatePaths.some((path) => message.includes(path))) return [];

          return [entry];
        });

    return [
      ...this.view(v).problems,
      ...[...this.readErrors.values()].filter(
        (entry) =>
          entry.path !== null &&
          !isTemplatePath(entry.path) &&
          (v.includePrivate || !this.isPrivatePath(entry.path)),
      ),
      ...checks,
    ];
  }
  file(path: string) {
    return this.files.get(path);
  }
  isPrivatePath(path: string) {
    return (
      this.files.get(path)?.isPrivate ??
      (this.deletedPrivate.has(path) || compileRules(this.model.rules).isPrivatePath(path))
    );
  }
  async refresh(paths: string[]): Promise<IndexChange | null> {
    let text: string | null = null;

    try {
      text = await readFile(join(this.root, ".brain/schema.json"), "utf8");
    } catch (error) {
      if (!z.object({ code: z.literal("ENOENT") }).safeParse(error).success) throw error;
    }

    return this.reload(text === this.schemaText ? paths : undefined);
  }
  reload(paths?: string[]): Promise<IndexChange | null> {
    const next = this.pending.then(() => this.performReload(paths));
    this.pending = next.catch(() => null);

    return next;
  }
  onChange(listener: (change: IndexChange) => void) {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }
  /** Resolves once no check run is scheduled or running (a scheduled one is started at once). */
  async settled(): Promise<void> {
    while (this.checkTimer !== undefined || this.checkRunning) {
      if (this.checkTimer !== undefined) {
        clearTimeout(this.checkTimer);
        this.checkTimer = undefined;
        this.startCheck();
      }

      await this.checkRunning;
    }
  }
  close() {
    this.closed = true;
    this.checkGeneration += 1;
    clearTimeout(this.checkTimer);
    this.checkTimer = undefined;
    this.listeners.clear();
  }
  private async scan() {
    let readError: string | null = null;

    try {
      this.schemaText =
        this.options.trustedSchema !== undefined
          ? this.options.trustedSchema
          : await readFile(join(this.root, ".brain/schema.json"), "utf8");
    } catch (error) {
      this.schemaText = null;

      if (!z.object({ code: z.literal("ENOENT") }).safeParse(error).success)
        readError = "Could not read schema";
    }

    const parsed = parseBrainSchema(this.schemaText);
    this.schema = parsed.schema;
    this.schemaError = readError ?? parsed.error;
    this.readErrors = new Map();
    this.files = await scanIndexFiles(
      this.root,
      compileRules(rulesOf(this.schema)),
      this.readErrors,
    );
  }
  private rebuild() {
    const files = [...this.files.values()]
      .filter((file) => !file.isTemplate)
      .toSorted((a, b) => a.path.localeCompare(b.path));

    const templates = [...this.files.values()].filter((file) => file.isTemplate);
    const resolveLink = linkResolver(files);
    this.full = makeView(files, templates, this.schema, this.schemaError, resolveLink);
    const redact = this.redactor();
    const publicFiles = files.flatMap((file) => (file.isPrivate ? [] : [publicFile(file, redact)]));
    const publicPaths = new Set(publicFiles.map((file) => file.path));
    this.visible = makeView(
      publicFiles,
      templates.flatMap((file) => (file.isPrivate ? [] : [publicFile(file, redact)])),
      this.schema,
      this.schemaError,
      (target) => {
        const path = resolveLink(target);

        return path && publicPaths.has(path) ? path : null;
      },
      this.files,
      resolveLink,
    );
    this.visible.problems = this.visible.problems.filter((entry) => {
      if (!entry.path || !entry.field) return true;
      const raw = this.files.get(entry.path);
      const projected = this.visible.files.get(entry.path);

      return (
        JSON.stringify(raw?.frontmatter.fields[entry.field]) ===
        JSON.stringify(projected?.frontmatter.fields[entry.field])
      );
    });
    this.searchIndex = new VaultSearch(
      this.full.items,
      this.visible.items,
      this.full.files,
      this.visible.files,
    );
  }
  private async performReload(paths?: string[]): Promise<IndexChange | null> {
    if (this.closed) return null;
    const previous = this.files;
    const previousSchema = this.schemaText;
    const previousSchemaError = this.schemaError;
    const previousErrors = this.readErrors;

    if (!paths || paths.includes(".brain/schema.json")) await this.scan();
    else {
      this.files = new Map(previous);
      this.readErrors = new Map(previousErrors);
      const rules = compileRules(this.model.rules);

      for (const path of new Set(paths)) {
        const local = relative(this.root, resolve(this.root, path));

        if (isAbsolute(path) || local.startsWith("..")) continue;
        const file = await readIndexFile(this.root, path, rules, this.readErrors);

        if (file) this.files.set(path, file);
        else this.files.delete(path);
      }
    }

    const changed: IndexChange["changed"] = [];

    for (const path of new Set([
      ...previous.keys(),
      ...this.files.keys(),
      ...previousErrors.keys(),
      ...this.readErrors.keys(),
    ])) {
      const before = previous.get(path);
      const after = this.files.get(path);

      if (
        before?.hash === after?.hash &&
        before?.isPrivate === after?.isPrivate &&
        before?.isReadonly === after?.isReadonly &&
        previousErrors.get(path)?.id === this.readErrors.get(path)?.id
      )
        continue;

      if (before?.isPrivate) this.deletedPrivate.add(path);
      changed.push({ path, private: before?.isPrivate === true || after?.isPrivate === true });
    }

    if (previousSchema !== this.schemaText || previousSchemaError !== this.schemaError)
      changed.push({ path: ".brain/schema.json", private: false });

    if (!changed.length) return null;
    this.checkGeneration += 1;
    this.rebuild();

    if (!this.activeCheckCommand()) this.checks = [];
    const change = this.emit(changed);
    this.scheduleCheck();

    return change;
  }
  private activeCheckCommand(): string | null {
    if (this.options.checkCommand) return this.options.checkCommand;

    return this.options.allowVaultCheck ? this.model.check : null;
  }
  private emit(changed: IndexChange["changed"]) {
    const change = { version: ++this.revision, changed };

    for (const listener of this.listeners) listener(change);

    return change;
  }
  private scheduleCheck() {
    clearTimeout(this.checkTimer);
    this.checkTimer = undefined;

    if (!this.activeCheckCommand() || this.closed) return;
    this.checkTimer = setTimeout(() => {
      this.checkTimer = undefined;
      this.startCheck();
    }, this.options.checkDebounceMs ?? 1000);
    this.checkTimer.unref();
  }
  private startCheck() {
    const running = this.runCheck().finally(() => {
      if (this.checkRunning === running) this.checkRunning = null;
    });

    this.checkRunning = running;
  }
  private async runCheck() {
    const command = this.activeCheckCommand();

    if (!command) return;
    const generation = this.checkGeneration;
    let checks: Problem[];

    try {
      checks = checkProblems(await this.runner.run(command, this.root), this.files);
    } catch (error) {
      checks = [
        problem("check", null, error instanceof Error ? error.message : "Check command failed"),
      ];
    }

    if (this.closed || generation !== this.checkGeneration) return;

    if (JSON.stringify(checks) !== JSON.stringify(this.checks)) {
      this.checks = checks;
      this.emit([]);
    }
  }
}

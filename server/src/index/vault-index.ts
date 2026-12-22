import { isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { ISSUE_DIR, todayIn, linkKey, isFieldString } from "@brain/shared";
import type {
  Collection,
  DelegationRegister,
  Graph,
  ItemDetail,
  ItemSummary,
  LinkRef,
  Problem,
} from "@brain/shared";
import {
  LOCKED_RULES,
  parseBrainSchema,
  parseVaultRules,
  rulesOf,
} from "../schema/brain-schema.ts";
import type { BrainSchema } from "../schema/brain-schema.ts";
import { buildVaultModel } from "../schema/model.ts";
import { compileRules } from "../vault/globs.ts";
import { isTemplatePath } from "../vault/read-file.ts";
import { isPrivateFrontmatter, stripPrivateLines } from "../vault/privacy.ts";
import { readVaultBytes } from "../vault/safe-path.ts";
import type { VaultFile, VaultModel, VaultRules } from "../vault/types.ts";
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

/** Keeps the private paths between runs of the server. */
export interface PathStore {
  load(): string[];
  /** `hasRules`: whether the schema had `private` globs when they were saved. */
  save(paths: string[], hasRules: boolean): void;
  /** What `save` was last told; null when nothing was saved yet. */
  hadRules(): boolean | null;
}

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
  /**
   * Remembers which paths are private, so that references to a private file stay hidden when it is deleted
   * or renamed, also while the server is down. Without it they are forgotten at every restart.
   */
  privatePaths?: PathStore;
}

export interface IndexChange {
  version: number;
  changed: Array<{ path: string; private: boolean }>;
}

export interface Visibility {
  includePrivate: boolean;
  /**
   * Without private items: also hides links that point to nothing, for a reader who must not learn which
   * names exist. The owner, who only has private items turned off, keeps seeing them.
   */
  hideUnresolved?: boolean;
}

/** Whether this is an MCP client without private access: it must not learn which private names exist. */
export function isPublicToken(v: Visibility): boolean {
  return !v.includePrivate && v.hideUnresolved === true;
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
  rules: VaultRules,
  resolveLink: (target: string) => string | null,
  sources?: Map<string, VaultFile>,
  problemResolver = resolveLink,
): View {
  const model = buildVaultModel({ items: files, templates }, schema, schemaError, rules);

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
  private schemaUnreadable = false;
  /** The last glob lists that could be read; null before the first. */
  private rules: VaultRules | null = null;
  private full: View = makeView([], [], null, null, rulesOf(null), () => null);
  private visible: View = this.full;
  /** The visible view and its search with unresolved links hidden too, built when first asked for. */
  private guarded: View | null = null;
  private guardedSearch: VaultSearch | null = null;
  private guardView: () => View = () => this.visible;
  private searchIndex = new VaultSearch(new Map(), new Map(), new Map(), new Map());
  private checks: Problem[] = [];
  private readErrors = new Map<string, Problem>();
  private readonly deletedPrivate = new Set<string>();
  private storedPrivate = "";
  private hideLinks: (text: string) => string = (text) => text;
  private hideUnresolvedLinks: (text: string) => string = (text) => text;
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

    for (const path of options.privatePaths?.load() ?? [])
      if (!index.files.has(path)) index.deletedPrivate.add(path);

    index.rebuild();
    index.storePrivatePaths();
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
  /** Every file counts as private because the schema's rules are not known. */
  get locked() {
    return this.rules === null;
  }
  private view(v: Visibility) {
    if (v.includePrivate) return this.full;

    if (!v.hideUnresolved) return this.visible;
    this.guarded ??= this.guardView();

    return this.guarded;
  }
  private day() {
    return todayIn(this.options.timezone, this.options.now?.() ?? new Date());
  }
  /** Paths that are not indexed and must not be named: private files that are gone, files nobody could read. */
  private withheldPaths(): string[] {
    return [
      ...[...this.deletedPrivate].filter((path) => !this.files.has(path)),
      ...this.readErrors.keys(),
    ];
  }
  /** Every path known to be private, saved whenever the set changes. */
  private storePrivatePaths() {
    const store = this.options.privatePaths;

    if (!store || !this.rules) return;

    const paths = [
      ...new Set([
        ...this.withheldPaths(),
        ...[...this.files.values()].flatMap((file) => (file.isPrivate ? [file.path] : [])),
      ]),
    ].toSorted();

    const hasRules = this.rules.private.length > 0;
    const next = JSON.stringify([hasRules, paths]);

    if (next === this.storedPrivate) return;

    try {
      store.save(paths, hasRules);
      this.storedPrivate = next;
    } catch (error) {
      console.error("Could not save the private paths", error);
    }
  }
  /**
   * `text` with its links to private pages replaced exactly as in the public body of a page. Links that
   * point to nothing stay, since the owner reads them too when private items are hidden; `unresolved`
   * replaces them as well, for a reader who must not learn which names exist. It does not remove
   * `[private]` lines.
   */
  redact(text: string, options: { unresolved?: boolean } = {}): string {
    return options.unresolved ? this.hideUnresolvedLinks(text) : this.hideLinks(text);
  }
  /** Text kept outside the pages (a task, an issue) as this visibility may read it. */
  textFor(text: string, v: Visibility): string {
    return v.includePrivate
      ? text
      : this.redact(stripPrivateLines(text), { unresolved: v.hideUnresolved });
  }
  /** Whether this visibility reads the whole file, with nothing left out or replaced. */
  isWhole(path: string, v: Visibility): boolean {
    return (
      v.includePrivate || this.files.get(path)?.content === this.view(v).files.get(path)?.content
    );
  }
  collections(v: Visibility): Collection[] {
    const view = this.view(v);

    return view.model.collections.map((collection) => ({
      ...collection,
      count: [...view.items.values()].filter((item) => item.collection === collection.name).length,
    }));
  }
  /** The files and folders that could not be read, without the templates. */
  private unread(): Problem[] {
    return [...this.readErrors.values()].filter(
      (entry) => entry.path !== null && !isTemplatePath(entry.path),
    );
  }
  /** Tells the owner, with private items turned off, about files that are hidden only by a mistake. */
  private hiddenUnread(): Problem[] {
    const broken = [...this.full.files.values()].filter(
      (file) => file.isPrivate && file.frontmatter.error !== null,
    );

    const count = this.unread().length + broken.length;

    if (count === 0) return [];

    return [
      problem(
        "frontmatter",
        null,
        count === 1
          ? "1 file is hidden because it cannot be read. Turn on Show private to see it."
          : `${count} files are hidden because they cannot be read. Turn on Show private to see them.`,
      ),
    ];
  }
  /**
   * How many items (of one collection, or of the whole vault) the owner does not see while private items are
   * turned off, with the files that could not be read.
   */
  hiddenCount(v: Visibility, collection?: string): number {
    if (v.includePrivate || isPublicToken(v)) return 0;

    return [
      ...[...this.full.items.values()].flatMap((item) =>
        this.visible.items.has(item.path) ? [] : [item.collection],
      ),
      ...this.unread().map((entry) => this.model.collectionOf(entry.path ?? "")),
    ].filter((name) => collection === undefined || name === collection).length;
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
    const targets = new Set(refs.map((ref) => ref.resolved));

    const linked = [...view.items.values()]
      .flatMap((candidate) => {
        const outgoing = targets.has(candidate.path);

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
      source: this.isWhole(path, v) ? raw.content : null,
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
    const { items, files } = this.view(v);

    if (v.includePrivate || !v.hideUnresolved)
      return this.searchIndex.search(query, limit, items, v.includePrivate);
    this.guardedSearch ??= new VaultSearch(items, items, files, files);

    return this.guardedSearch.search(query, limit, items, false);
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
    const privatePaths = v.includePrivate
      ? []
      : [
          ...[...this.files.values()].flatMap((file) => (file.isPrivate ? [file.path] : [])),
          ...this.withheldPaths(),
        ];

    const checks = v.includePrivate
      ? this.checks
      : this.checks.flatMap((entry) => {
          if (entry.path && this.isPrivatePath(entry.path)) return [];
          const message = this.redact(entry.message, { unresolved: v.hideUnresolved });

          if (message !== entry.message || /\[private\]/i.test(message)) return [];

          if (privatePaths.some((path) => message.includes(path))) return [];

          return [entry];
        });

    return [
      ...this.view(v).problems,
      ...(v.includePrivate ? this.unread() : isPublicToken(v) ? [] : this.hiddenUnread()),
      ...checks,
    ];
  }
  file(path: string) {
    return this.files.get(path);
  }
  isPrivatePath(path: string) {
    // The file name of an issue is its title, and whether that is private depends on a project that may be
    // gone by now: outside the issues themselves none of them is named.
    if (path.startsWith(`${ISSUE_DIR}/`)) return true;

    return (
      this.files.get(path)?.isPrivate ??
      (this.deletedPrivate.has(path) ||
        this.readErrors.has(path) ||
        compileRules(this.model.rules).isPrivatePath(path))
    );
  }
  async refresh(paths: string[]): Promise<IndexChange | null> {
    const { text, unreadable } = await this.readSchema();
    const same = text === this.schemaText && unreadable === this.schemaUnreadable;

    return this.reload(same ? paths : undefined);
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
  private async readSchema(): Promise<{ text: string | null; unreadable: boolean }> {
    if (this.options.trustedSchema !== undefined)
      return { text: this.options.trustedSchema, unreadable: false };

    try {
      const file = await readVaultBytes(this.root, ".brain/schema.json");

      return { text: file?.bytes.toString("utf8") ?? null, unreadable: false };
    } catch {
      return { text: null, unreadable: true };
    }
  }
  /** Whether there were `private` globs to lose, now that the schema is not there. */
  private hadPrivateRules(): boolean {
    if (this.rules) return this.rules.private.length > 0;

    // Already locked: deleting a schema that could not be read does not open the vault.
    if (this.schemaError !== null) return true;
    const store = this.options.privatePaths;

    return store ? (store.hadRules() ?? store.load().length > 0) : false;
  }
  /** The rules in force. A schema that is broken or gone never makes a private file public. */
  private currentRules(): VaultRules {
    return this.rules ?? LOCKED_RULES;
  }
  private async scan() {
    const { text, unreadable } = await this.readSchema();

    const missing =
      text === null &&
      !unreadable &&
      this.options.trustedSchema === undefined &&
      this.hadPrivateRules();

    this.schemaText = text;
    this.schemaUnreadable = unreadable;
    this.rules = (unreadable || missing ? null : parseVaultRules(text)) ?? this.rules;

    const parsed = parseBrainSchema(text);

    const error = unreadable
      ? "Could not read schema"
      : missing
        ? "The schema is missing, but it had privacy rules. Put it back, or save one that only contains {} to drop them"
        : parsed.error;

    this.schema = parsed.schema;
    this.schemaError =
      error && !this.rules
        ? `${error}. Every file is private and read-only until this is fixed`
        : error;
    const errors = new Map<string, Problem>();
    this.files = await scanIndexFiles(this.root, compileRules(this.currentRules()), errors);
    this.readErrors = errors;
  }
  private rebuild() {
    const files = [...this.files.values()]
      .filter((file) => !file.isTemplate)
      .toSorted((a, b) => a.path.localeCompare(b.path));

    const templates = [...this.files.values()].filter((file) => file.isTemplate);
    const resolveLink = linkResolver(files);
    const rules = this.currentRules();
    this.full = makeView(files, templates, this.schema, this.schemaError, rules, resolveLink);
    const withheld = this.withheldPaths();
    const redact = publicRedactor([...this.files.values()], withheld, this.full.resolveTarget);
    const publicPaths = new Set(files.flatMap((file) => (file.isPrivate ? [] : [file.path])));

    const publicView = (hide: (text: string) => string) =>
      makeView(
        files.flatMap((file) => (file.isPrivate ? [] : [publicFile(file, hide)])),
        templates.flatMap((file) => (file.isPrivate ? [] : [publicFile(file, hide)])),
        this.schema,
        this.schemaError,
        rules,
        (target) => {
          const path = resolveLink(target);

          return path && publicPaths.has(path) ? path : null;
        },
        this.files,
        resolveLink,
      );

    this.visible = publicView(redact);
    this.hideLinks = redact;
    this.hideUnresolvedLinks = publicRedactor(
      [...this.files.values()],
      withheld,
      this.full.resolveTarget,
      (target) => this.visible.resolveTarget(target) === null,
    );
    this.guarded = null;
    this.guardedSearch = null;
    this.guardView = () => this.withoutHiddenProblems(publicView(this.hideUnresolvedLinks));
    this.withoutHiddenProblems(this.visible);
    this.searchIndex = new VaultSearch(
      this.full.items,
      this.visible.items,
      this.full.files,
      this.visible.files,
    );
  }
  /** Drops the problems of a public view about fields it does not show as they are. */
  private withoutHiddenProblems(view: View): View {
    // Many problems can be about one field, and comparing a long one takes time.
    const sameField = new Map<string, boolean>();

    view.problems = view.problems.filter((entry) => {
      if (!entry.path || !entry.field) return true;
      const key = JSON.stringify([entry.path, entry.field]);
      const known = sameField.get(key);

      if (known !== undefined) return known;
      const raw = this.files.get(entry.path);
      const projected = view.files.get(entry.path);

      const same =
        JSON.stringify(raw?.frontmatter.fields[entry.field]) ===
        JSON.stringify(projected?.frontmatter.fields[entry.field]);

      sameField.set(key, same);

      return same;
    });

    return view;
  }
  private async performReload(paths?: string[]): Promise<IndexChange | null> {
    if (this.closed) return null;
    const previous = this.files;
    const previousSchema = this.schemaText;
    const previousSchemaError = this.schemaError;
    const previousErrors = this.readErrors;
    const wasLocked = this.rules === null;

    if (!paths || paths.includes(".brain/schema.json")) await this.scan();
    else {
      // Assigned at the end: a private file that is gone must not count as public while the rest is read.
      const files = new Map(previous);
      const errors = new Map(previousErrors);
      const rules = compileRules(this.model.rules);

      for (const path of new Set(paths)) {
        const local = relative(this.root, resolve(this.root, path));

        if (isAbsolute(path) || local.startsWith("..")) continue;
        const file = await readIndexFile(this.root, path, rules, errors);

        if (file) files.set(path, file);
        else files.delete(path);
      }

      this.files = files;
      this.readErrors = errors;
    }

    const nextRules = compileRules(this.currentRules());

    // While the schema could not be read every file counted as private, also the ones it ignores.
    const wasPrivate = (file: VaultFile) =>
      wasLocked
        ? isPrivateFrontmatter(file.frontmatter) || nextRules.isPrivatePath(file.path)
        : file.isPrivate;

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

      if (before && !after && wasPrivate(before)) this.deletedPrivate.add(path);
      changed.push({
        path,
        private:
          before?.isPrivate === true ||
          after?.isPrivate === true ||
          previousErrors.has(path) ||
          this.readErrors.has(path),
      });
    }

    if (previousSchema !== this.schemaText || previousSchemaError !== this.schemaError)
      changed.push({ path: ".brain/schema.json", private: false });

    if (!changed.length) return null;
    this.checkGeneration += 1;
    this.rebuild();
    this.storePrivatePaths();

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

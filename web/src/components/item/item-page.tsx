import { ProjectDocuments } from "../documents.tsx";
import { ItemTasks } from "../tasks/item-tasks.tsx";
import { isProjectCollection } from "../issues/issue-meta.ts";
import { fieldText } from "../fields/field-value-view.tsx";
import { Email, emailAddress } from "../fields/email.tsx";
import { isPhoneShell } from "../../lib/viewport.ts";
import "./item-page.css";

import {
  ItemDetailSchema,
  githubRepository,
  type Collection,
  type FieldValue,
  type ItemDetail,
  type ItemSummary,
  type LinkedItem,
} from "@brain/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  CircleDot,
  Copy,
  FileQuestion,
  FolderGit2,
  Lock,
  MoreHorizontal,
  TriangleAlert,
  Waypoints,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { collectionDotClass } from "../../lib/collections.ts";
import { itemLinkResolver } from "../../lib/item-links.ts";
import { ApiRequestError, itemApiPath } from "../../lib/api.ts";
import { relativeAge } from "../../lib/format.ts";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { useSpaceOf } from "../../lib/spaces.ts";
import { VaultIcon } from "../cockpit/vault-icon.tsx";
import { queryKeys, useApiClient, useItem, useMeta } from "../../lib/queries.ts";
import { cn } from "../../lib/utils.ts";
import { Markdown, displayBody, type MarkdownProps } from "../markdown/markdown.tsx";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Disclosure } from "../ui/disclosure.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { OriginBadge } from "../ui/origin-badge.tsx";
import { EditItemDialog } from "../edit/edit-item-dialog.tsx";
import { SourceEditor } from "../edit/source-editor.tsx";
import { UndoButton } from "../edit/undo-button.tsx";
import { IssueDialog } from "../issues/issue-dialog.tsx";
import { ProjectIssues } from "../issues/project-issues.tsx";
import { PersonDelegations } from "../delegations/person-delegations.tsx";
import { GithubActivity, LinkRepositoryDialog } from "../projects/github-activity.tsx";
import { visibleFields } from "../collection/presentation.ts";
import { PropertyRows } from "./property-rows.tsx";
import { PropertyValue } from "./property-value.tsx";

const hiddenFields = new Set(["private", "language", "lang", "slug", "brain_documents"]);

function isEmpty(value: FieldValue | undefined): boolean {
  return (
    value === undefined ||
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function CollectionDot({ collection }: { collection?: Collection }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        collectionDotClass[collection?.color ?? "white"],
      )}
    />
  );
}

function Summary({
  item,
  collection,
  today,
  resolve,
}: {
  item: ItemSummary;
  collection?: Collection;
  today: string;
  resolve: MarkdownProps["resolve"];
}) {
  const names = collection?.summary.filter((name) => !isEmpty(item.fields[name])) ?? [];

  if (!names.length) return null;

  return (
    <div data-inline-values data-item-summary>
      {names.map((name) => (
        <span key={name} data-item-summary-value>
          <PropertyValue
            label={name}
            value={item.fields[name]}
            type={collection?.fields.find((field) => field.name === name)?.type}
            today={today}
            resolve={resolve}
          />
        </span>
      ))}
    </div>
  );
}

function Direction({ entry }: { entry: LinkedItem }) {
  const both = entry.incoming && entry.outgoing;
  const label = both ? "Links both ways" : entry.outgoing ? "Linked from this page" : "Links here";
  const Icon = both ? ArrowLeftRight : entry.outgoing ? ArrowRight : ArrowLeft;

  return (
    <span data-link-direction data-tip={label}>
      <Icon aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function fileBlock(path: string, body: string): string {
  const attribute = path
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

  return `<file path="${attribute}">\n${body}\n</file>`;
}

function MissingItem({
  path,
  pending,
  missing,
  retry,
}: {
  path: string;
  pending: boolean;
  missing: boolean;
  retry: () => void;
}) {
  const { isPrivate, setPrivate } = usePrivateMode();

  if (pending)
    return (
      <div className="page-content" role="status">
        <div data-item-skeleton aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span className="sr-only">Loading item…</span>
      </div>
    );

  return (
    <div className="page-content">
      <div data-item-missing>
        <IconBadge icon={missing ? FileQuestion : TriangleAlert} size="lg" />
        <h1>{missing ? "Not found or private" : "Could not load this item"}</h1>
        <p className="break-all font-mono text-xs text-muted-foreground">{path}</p>
        {missing ? (
          <div className="flex flex-wrap justify-center gap-2">
            {!isPrivate && (
              <Button onClick={() => setPrivate(true)}>Show private files and retry</Button>
            )}
            <Button asChild variant="outline">
              <Link to="/">Go home</Link>
            </Button>
          </div>
        ) : (
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}

export function ItemPage({ path }: { path: string }) {
  const query = useItem(path);
  const meta = useMeta();

  const client = useQueryClient();
  const api = useApiClient();
  const { isPrivate } = usePrivateMode();
  const space = useSpaceOf(query.data?.collection);
  const [copying, setCopying] = useState(false);
  const [linkingRepository, setLinkingRepository] = useState(false);
  const [addingIssue, setAddingIssue] = useState(false);
  const item = query.data;

  if (!item)
    return (
      <MissingItem
        path={path}
        pending={query.isPending}
        missing={query.error instanceof ApiRequestError && query.error.status === 404}
        retry={() => void query.refetch()}
      />
    );

  const collections = meta.data?.collections ?? [];
  const collection = collections.find((entry) => entry.name === item.collection);
  // Until meta arrives, today is the browser's local date (not UTC's).
  const today = meta.data?.today ?? new Date().toLocaleDateString("en-CA");

  const names = [
    ...new Set([
      ...(collection ? visibleFields(collection).map((field) => field.name) : []),
      ...Object.keys(item.fields).filter((name) => !hiddenFields.has(name)),
    ]),
  ].filter(
    // Already on the page: the title heads it and the other names stand under it.
    (name) =>
      name !== "aliases" &&
      !(name === collection?.titleField && fieldText(item.fields[name]) === item.title),
  );

  const metricNames =
    (collection?.fields.filter((field) => field.type === "number").length ?? 0) >= 2
      ? names.filter(
          (name) => collection?.fields.find((field) => field.name === name)?.type === "number",
        )
      : [];

  const resolve: MarkdownProps["resolve"] = itemLinkResolver(item);

  const contactGroups = [
    {
      label: "Contact for",
      entries: item.linked.filter((entry) => entry.incomingFields?.includes("contacts")),
    },
    {
      label: "Contacts",
      entries: item.linked.filter((entry) =>
        item.links.some((ref) => ref.field === "contacts" && ref.resolved === entry.item.path),
      ),
    },
  ];

  // Collections in navigation order, then any the meta does not list (yet), then notes.
  const linkedCollections = new Set(item.linked.map((entry) => entry.item.collection));

  const groups = [
    ...collections.flatMap((entry) =>
      linkedCollections.has(entry.name) ? [{ collection: entry, name: entry.name }] : [],
    ),
    ...[...linkedCollections].flatMap((name) =>
      name !== null && !collections.some((entry) => entry.name === name)
        ? [{ collection: undefined, name }]
        : [],
    ),
    ...(linkedCollections.has(null) ? [{ collection: undefined, name: null }] : []),
  ].map((group) => ({
    ...group,
    rows: item.linked.filter((entry) => entry.item.collection === group.name),
  }));

  // A project is mostly what is left to do on it; other pages are mostly their text.
  const isProject = isProjectCollection(collection);
  const hasRepository = githubRepository(item) !== null;

  async function copyContext(current: ItemDetail) {
    setCopying(true);

    try {
      const paths = new Set(
        current.links.flatMap((link) => (link.resolved ? [link.resolved] : [])),
      );

      for (const linked of current.linked) {
        if (linked.outgoing) paths.add(linked.item.path);
      }

      paths.delete(current.path);

      const results = await Promise.allSettled(
        [...paths].map((linkedPath) =>
          client.fetchQuery({
            queryKey: queryKeys.item(linkedPath, isPrivate),
            queryFn: () => api.get(itemApiPath(linkedPath), ItemDetailSchema),
          }),
        ),
      );

      const blocks = [fileBlock(current.path, current.body)];

      for (const result of results) {
        if (result.status === "fulfilled")
          blocks.push(fileBlock(result.value.path, result.value.body));
      }

      await navigator.clipboard.writeText(blocks.join("\n\n"));
      toast.success(`Copied ${blocks.length} ${blocks.length === 1 ? "file" : "files"} as context`);
    } catch {
      toast.error("Could not copy context");
    } finally {
      setCopying(false);
    }
  }

  return (
    <article data-item-page-container className="page-content">
      <div data-item-page-layout>
        <div data-item-page-reading>
          <header data-item-page-header>
            <div data-item-page-eyebrow>
              {space && space.dashboard.meta.title !== collection?.label && (
                <Link
                  data-item-collection-link
                  to="/d/$name"
                  params={{ name: space.dashboard.name }}
                >
                  <VaultIcon name={space.dashboard.meta.icon} className="size-3.5" />
                  {space.dashboard.meta.title}
                </Link>
              )}
              {collection ? (
                <Link data-item-collection-link to="/c/$name" params={{ name: collection.name }}>
                  <CollectionDot collection={collection} />
                  {collection.label}
                </Link>
              ) : (
                <Link data-item-collection-link to="/notes">
                  <CollectionDot />
                  Notes
                </Link>
              )}
              {item.readonly && <Badge variant="outline">Readonly</Badge>}
              {item.private && (
                <Badge variant="outline">
                  <Lock aria-hidden="true" />
                  Private
                </Badge>
              )}
              <div data-item-page-actions>
                {collection && <EditItemDialog item={item} collection={collection} />}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link to="/graph" search={{ focus: path }}>
                        <Waypoints aria-hidden="true" />
                        Open in graph
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={copying} onSelect={() => void copyContext(item)}>
                      <Copy aria-hidden="true" />
                      Copy as context
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setAddingIssue(true)}>
                      <CircleDot aria-hidden="true" />
                      Add internal issue
                    </DropdownMenuItem>
                    {!hasRepository && !item.readonly && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => setLinkingRepository(true)}>
                          <FolderGit2 aria-hidden="true" />
                          Link GitHub repository
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <h1 data-item-page-title>{item.title}</h1>
            {item.aliases?.length ? (
              <p className="break-words text-muted-foreground">{item.aliases.join(" · ")}</p>
            ) : null}
            <Summary item={item} collection={collection} today={today} resolve={resolve} />
          </header>
          {contactGroups.map(
            ({ label, entries: contacts }) =>
              contacts.length > 0 && (
                <section key={label} className="space-y-2">
                  <h2 className="text-sm font-medium">{label}</h2>
                  <ul className="flex flex-wrap gap-2">
                    {contacts.map(({ item: contact }) => {
                      const email = emailAddress.safeParse(contact.fields.email);

                      return (
                        <li
                          key={contact.path}
                          className="flex max-w-full flex-wrap items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm"
                        >
                          <Link
                            className="break-words hover:underline"
                            to="/items/$"
                            params={{ _splat: contact.path }}
                          >
                            {contact.title}
                          </Link>
                          {contact.fields.closeness && (
                            <span className="text-muted-foreground">
                              {fieldText(contact.fields.closeness)}
                            </span>
                          )}
                          {email.success && <Email address={email.data} />}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ),
          )}
          {item.problems.length > 0 && (
            <section aria-label="Problems" data-item-callout>
              <Disclosure
                title={
                  <>
                    <TriangleAlert aria-hidden="true" className="size-4 text-warning" />
                    {item.problems.length} {item.problems.length === 1 ? "item" : "items"} to review
                  </>
                }
              >
                <ul className="space-y-1">
                  {item.problems.map((problem) => (
                    <li data-item-problem key={problem.id}>
                      <span className="min-w-0 flex-1 break-words">{problem.message}</span>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            </section>
          )}
          {isProject && <ItemTasks item={item} today={today} />}
          <section aria-label="Body" data-item-page-body>
            {item.frontmatterError && (
              <div role="alert" data-item-frontmatter-error>
                <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-medium">Frontmatter warning</h2>
                  <p className="break-words">{item.frontmatterError}</p>
                </div>
              </div>
            )}
            <SourceEditor key={item.path} item={item} resolve={resolve}>
              {item.body.trim() ? (
                <div data-item-prose>
                  <Markdown text={displayBody(item.body, item.title)} resolve={resolve} />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">This page has no notes yet.</p>
              )}
            </SourceEditor>
          </section>
          {!isProject && <ItemTasks item={item} today={today} />}
          <PersonDelegations item={item} today={today} />
          <ProjectIssues item={item} collection={collection} today={today} />
          {isProject && <ProjectDocuments item={item} />}
          <GithubActivity item={item} />
          <section aria-label="History" data-item-page-history>
            <Disclosure title={<span className="text-sm font-medium">History</span>}>
              {item.history.length === 0 ? (
                <p className="px-3 py-2 text-sm text-muted-foreground">No history</p>
              ) : (
                <ol data-item-history-list>
                  {item.history.map((commit) => (
                    <li data-item-history-row key={commit.hash}>
                      <OriginBadge origin={commit.origin} />
                      <p className="min-w-0 flex-1 break-words text-sm">{commit.subject}</p>
                      <time className="text-xs text-muted-foreground" dateTime={commit.date}>
                        {relativeAge(commit.date.slice(0, 10), today)}
                      </time>
                      {commit.undoable && (
                        <UndoButton commit={commit.hash} label={`Undo ${commit.subject}`} />
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </Disclosure>
          </section>
        </div>
        <aside data-item-page-inspector>
          <section aria-label="Properties" data-item-page-properties>
            <Disclosure defaultOpen={!isPhoneShell()} title={<>Properties</>}>
              {names.length > metricNames.length ? (
                <PropertyRows
                  key={item.path}
                  names={names.filter((name) => !metricNames.includes(name))}
                  item={item}
                  collection={collection}
                  today={today}
                  resolve={resolve}
                />
              ) : (
                <p className="px-1 py-2 text-sm text-muted-foreground">No properties</p>
              )}
              <p data-item-path data-tip={item.path}>
                {item.path}
              </p>
            </Disclosure>
          </section>
          {metricNames.length > 0 && (
            <section aria-label="Metrics" data-item-page-properties>
              <Disclosure title={<>Metrics</>}>
                <PropertyRows
                  key={item.path}
                  names={metricNames}
                  item={item}
                  collection={collection}
                  today={today}
                  resolve={resolve}
                />
              </Disclosure>
            </section>
          )}
          <section aria-label="Linked" data-item-page-linked>
            <Disclosure
              defaultOpen={item.linked.length > 0}
              title={
                <>
                  Linked{" "}
                  <span className="tabular-nums text-muted-foreground">{item.linked.length}</span>
                </>
              }
            >
              {item.linked.length === 0 && (
                <p className="px-1 py-2 text-sm text-muted-foreground">
                  Nothing links here yet. Mention <code>[[{item.slug}]]</code> in another page to
                  connect it.
                </p>
              )}
              {groups.map((group) => (
                <div key={group.name ?? "notes"} data-item-linked-group>
                  <h3>
                    <CollectionDot collection={group.collection} />
                    {group.collection?.label ?? group.name ?? "Notes"}
                    <span className="tabular-nums">{group.rows.length}</span>
                  </h3>
                  <ul>
                    {group.rows.map((entry) => (
                      <li key={entry.item.path} data-item-linked-row>
                        <Link to="/items/$" params={{ _splat: entry.item.path }}>
                          <span className="min-w-0 flex-1 break-words">{entry.item.title}</span>
                          <Direction entry={entry} />
                        </Link>
                        <Summary
                          item={entry.item}
                          collection={group.collection}
                          today={today}
                          resolve={resolve}
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Disclosure>
          </section>
        </aside>
      </div>
      <LinkRepositoryDialog
        item={item}
        open={linkingRepository}
        onOpenChange={setLinkingRepository}
      />
      <IssueDialog
        projectPath={item.path}
        projectTitle={item.title}
        open={addingIssue}
        onOpenChange={setAddingIssue}
        trigger={false}
      />
    </article>
  );
}

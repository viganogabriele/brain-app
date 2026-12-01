import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  WIDGET_SIZES,
  type DashboardBlock,
  type MarkdownBlock,
  type Meta,
  type WidgetBlock,
  type WidgetSize,
  type YamlRecord,
} from "@brain/shared";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Check,
  Copy,
  FileCode2,
  GripVertical,
  Home,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import {
  useDashboards,
  useRemoveDashboard,
  useSaveCockpitFile,
  useSaveDashboard,
  type LoadedDashboard,
} from "../../lib/cockpit.tsx";
import { useChatDock } from "../../lib/chat-dock.tsx";
import { useLinkTargets, useMeta } from "../../lib/queries.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { cn } from "../../lib/utils.ts";
import { Markdown } from "../markdown/markdown.tsx";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Skeleton } from "../ui/skeleton.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { typing } from "../shell/shortcuts.tsx";
import { SourceDialog } from "./source-dialog.tsx";
import { SpaceDetailsDialog } from "./space-details-dialog.tsx";
import { VaultIcon } from "./vault-icon.tsx";
import { WidgetGallery } from "./widget-gallery.tsx";
import { WidgetSettings } from "./widget-settings.tsx";
import { WIDGET_MAP } from "./widgets/registry.tsx";
import { WidgetEmpty } from "./widgets/parts.tsx";

/* ---- keys ---------------------------------------------------------------------------------------- */

function signature(block: DashboardBlock): string {
  return block.kind === "markdown"
    ? `md:${block.text.slice(0, 80)}`
    : `${block.type}:${block.title ?? ""}`;
}

/**
 * Keys that survive a reorder and an option change (a ticked habit must not remount its widget): the
 * widget's type and title, plus its occurrence number.
 */
function withKeys(blocks: DashboardBlock[]): Array<{ key: string; block: DashboardBlock }> {
  const seen = new Map<string, number>();

  return blocks.map((block) => {
    const base = signature(block);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);

    return { key: `${base}#${count}`, block };
  });
}

/* ---- error boundary ------------------------------------------------------------------------------ */

interface BoundaryState {
  error: Error | null;
}

class WidgetBoundary extends Component<
  { children: ReactNode; type: string },
  { error: Error | null }
> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Widget ${this.props.type} failed`, error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return <WidgetEmpty>This widget failed: {this.state.error.message}</WidgetEmpty>;
    }

    return this.props.children;
  }
}

/* ---- frames -------------------------------------------------------------------------------------- */

const SIZE_LABEL: Record<WidgetSize, string> = { s: "S", m: "M", l: "L", xl: "XL", full: "Full" };

function EditBar({
  handle,
  onSettings,
  onRemove,
  onDuplicate,
  size,
  onSize,
}: {
  handle: ReactNode;
  onSettings?: () => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  size?: WidgetSize;
  onSize?: (size: WidgetSize) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.96 }}
      className="absolute right-3 top-3 z-20 flex items-center gap-0.5 rounded-full border bg-popover/95 p-1 shadow-float backdrop-blur"
    >
      {handle}
      {size && onSize && (
        // Below 560px every widget spans the full row, so widths would change nothing there.
        <div className="flex items-center gap-0.5 px-1 max-[559px]:hidden">
          {WIDGET_SIZES.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-label={`Width ${entry}`}
              aria-pressed={entry === size}
              onClick={() => onSize(entry)}
              className={cn(
                "h-7 min-w-7 rounded-full px-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                entry === size &&
                  "bg-primary text-primary-foreground hover:text-primary-foreground",
              )}
            >
              {SIZE_LABEL[entry]}
            </button>
          ))}
        </div>
      )}
      {onSettings && (
        <button
          type="button"
          aria-label="Widget settings"
          onClick={onSettings}
          className="edit-button"
        >
          <Settings2 className="size-3.5" />
        </button>
      )}
      {onDuplicate && (
        <button type="button" aria-label="Duplicate" onClick={onDuplicate} className="edit-button">
          <Copy className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        aria-label="Remove"
        onClick={onRemove}
        className="edit-button"
        data-danger
      >
        <Trash2 className="size-3.5" />
      </button>
    </motion.div>
  );
}

function WidgetFrame({
  block,
  meta,
  editing,
  index,
  handle,
  onSettings,
  onRemove,
  onDuplicate,
  onSize,
  onOptions,
}: {
  block: WidgetBlock;
  meta: Meta;
  editing: boolean;
  index: number;
  handle: ReactNode;
  onSettings: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onSize: (size: WidgetSize) => void;
  onOptions: (options: YamlRecord) => void;
}) {
  const definition = WIDGET_MAP.get(block.type);
  const bare = definition?.chrome === "bare";

  const title =
    block.title ?? definition?.title?.(block.options, meta) ?? definition?.label ?? block.type;

  const Icon = definition?.icon;

  return (
    <section
      aria-label={title}
      data-spotlight
      data-bare={bare || undefined}
      data-editing={editing || undefined}
      ref={styleVars({ "--i": index })}
      className={cn("rise flex h-full min-w-0 flex-col", bare ? "widget-bare" : "widget-card")}
    >
      {!bare && (
        <header className="flex items-center gap-2.5">
          {Icon && <Icon aria-hidden="true" className="size-3.5 text-primary" />}
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium tracking-wide text-subtle-foreground">
            {title}
          </h2>
        </header>
      )}
      <div className="widget-body min-h-0 flex-1">
        {block.error ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-destructive">This block could not be read: {block.error}</p>
            <pre className="overflow-x-auto rounded-xl bg-raised p-3 font-mono text-xs text-muted-foreground">
              {block.raw}
            </pre>
          </div>
        ) : definition ? (
          <WidgetBoundary type={block.type}>
            <definition.component
              block={block}
              options={block.options}
              meta={meta}
              size={block.size}
              height={block.height}
              editing={editing}
              update={onOptions}
            />
          </WidgetBoundary>
        ) : (
          <WidgetEmpty>
            Unknown widget type “{block.type}”. Known: {[...WIDGET_MAP.keys()].join(", ")}.
          </WidgetEmpty>
        )}
      </div>
      <AnimatePresence>
        {editing && (
          <EditBar
            handle={handle}
            size={block.size}
            onSize={onSize}
            onSettings={onSettings}
            onDuplicate={onDuplicate}
            onRemove={onRemove}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

function MarkdownSection({
  block,
  editing,
  handle,
  onChange,
  onRemove,
}: {
  block: MarkdownBlock;
  editing: boolean;
  handle: ReactNode;
  onChange: (text: string) => void;
  onRemove: () => void;
}) {
  const targets = useLinkTargets();
  const [draft, setDraft] = useState(block.text);
  const headingOnly = /^#{1,6} [^\n]+$/.test(block.text.trim());

  useEffect(() => setDraft(block.text), [block.text]);

  const resolve = (target: string) => {
    const found = targets.data?.find(
      (entry) => entry.slug === target || entry.id === `${target}.md`,
    );

    return found ? { path: found.id, title: found.title } : null;
  };

  return (
    <div className="relative">
      {editing ? (
        <div className="pr-44">
          <Textarea
            aria-label="Section Markdown"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => draft.trim() !== block.text && draft.trim() && onChange(draft.trim())}
          />
        </div>
      ) : headingOnly ? (
        <h2 className="dash-heading">{block.text.replace(/^#+\s*/, "")}</h2>
      ) : (
        <div className="widget-prose">
          <Markdown text={block.text} resolve={resolve} />
        </div>
      )}
      <AnimatePresence>
        {editing && <EditBar handle={handle} onRemove={onRemove} />}
      </AnimatePresence>
    </div>
  );
}

function SortableBlock({
  id,
  className,
  size,
  height,
  children,
}: {
  id: string;
  className: string;
  size: WidgetSize | "section";
  height?: number;
  children: (handle: ReactNode) => ReactNode;
}) {
  const sortable = useSortable({ id });

  const handle = (
    <button
      type="button"
      aria-label="Drag to move"
      className="edit-button cursor-grab touch-none active:cursor-grabbing"
      {...sortable.attributes}
      {...sortable.listeners}
    >
      <GripVertical className="size-3.5" />
    </button>
  );

  return (
    <div
      ref={(element) => {
        sortable.setNodeRef(element);
        styleVars({
          "--drag": CSS.Translate.toString(sortable.transform) ?? "none",
          "--drag-transition": sortable.transition ?? "none",
        })(element);
      }}
      className={cn(className, "draggable")}
      data-dragging={sortable.isDragging || undefined}
      data-size={size}
      data-height={height}
    >
      {children(handle)}
    </div>
  );
}

/* ---- view ---------------------------------------------------------------------------------------- */

function DashboardView({
  dashboard,
  meta,
  isHome,
}: {
  dashboard: LoadedDashboard;
  meta: Meta;
  isHome: boolean;
}) {
  const saveDashboard = useSaveDashboard();
  const saveFile = useSaveCockpitFile();
  const remove = useRemoveDashboard();
  const navigate = useNavigate();
  const { dashboards } = useDashboards();
  const chat = useChatDock();
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [source, setSource] = useState(false);
  const [details, setDetails] = useState(false);
  const [settingsKey, setSettingsKey] = useState<string | null>(null);
  const [blocks, setBlocks] = useState(dashboard.blocks);
  const dragging = useRef(false);
  const unreadable = dashboard.error !== null;

  useEffect(() => {
    if (!dragging.current) setBlocks(dashboard.blocks);
  }, [dashboard.blocks]);

  useEffect(() => {
    // `g` starts a navigation chord (`g h`, `g t`…): the key after it is not an edit toggle.
    let chordUntil = 0;

    const keydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || typing(event.target))
        return;

      const inChord = Date.now() < chordUntil;

      chordUntil = event.key === "g" && !inChord ? Date.now() + 900 : 0;

      if (event.key === "e" && !inChord && !event.defaultPrevented && !unreadable) {
        event.preventDefault();
        setEditing((value) => !value);
      }

      if (event.key === "Escape") setEditing(false);
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, [unreadable]);

  const keyed = useMemo(() => withKeys(blocks), [blocks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function commit(next: DashboardBlock[]) {
    if (unreadable) {
      toast.error(`Fix the frontmatter of ${dashboard.path} before changing it here`);

      return;
    }

    setBlocks(next);
    void saveDashboard({ ...dashboard, blocks: next }).catch(() => {});
  }

  function update(index: number, block: DashboardBlock) {
    commit(blocks.map((entry, other) => (other === index ? block : entry)));
  }

  function removeAt(index: number) {
    const removed = blocks[index];
    const next = blocks.filter((_, other) => other !== index);
    commit(next);
    toast("Removed from the dashboard", {
      action: removed
        ? {
            label: "Undo",
            onClick: () => commit([...next.slice(0, index), removed, ...next.slice(index)]),
          }
        : undefined,
    });
  }

  function onDragEnd(event: DragEndEvent) {
    dragging.current = false;
    const from = keyed.findIndex((entry) => entry.key === event.active.id);
    const to = keyed.findIndex((entry) => entry.key === event.over?.id);

    if (from < 0 || to < 0 || from === to) return;
    commit(arrayMove(blocks, from, to));
  }

  // The actions float over the greeting only when it opens the page; over any other first block
  // (a framed card, Markdown) they would cover its edge.
  const firstBlock = blocks[0];
  const hasHero = firstBlock?.kind === "widget" && firstBlock.type === "hero";
  const settingsIndex = keyed.findIndex((entry) => entry.key === settingsKey);
  const settingsBlock = settingsIndex >= 0 ? keyed[settingsIndex]?.block : undefined;

  return (
    <div className="page-content">
      <header
        data-hero={(hasHero && !editing) || undefined}
        className="dash-header flex flex-wrap items-end justify-between gap-4"
      >
        <div className="min-w-0">
          {!hasHero && (
            <>
              <p className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
                <VaultIcon name={dashboard.meta.icon} className="size-3.5 text-primary" />
                {isHome ? "Home" : "Space"}
              </p>
              <h1 className="font-display text-4xl tracking-tight md:text-5xl">
                {dashboard.meta.title}
              </h1>
              {dashboard.meta.description && (
                <p className="mt-2 text-subtle-foreground">{dashboard.meta.description}</p>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <AnimatePresence mode="popLayout">
            {editing && (
              <motion.div
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
              >
                <Button variant="outline" size="sm" onClick={() => setGallery(true)}>
                  <Plus /> Widget
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
          <Button
            variant={editing ? "default" : "outline"}
            size="sm"
            disabled={unreadable}
            onClick={() => setEditing((value) => !value)}
            aria-pressed={editing}
          >
            {editing ? <Check /> : <Pencil />}
            {editing ? "Done" : "Edit"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon-sm" aria-label="Dashboard actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDetails(true)}>
                <Pencil /> Rename, icon and description
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSource(true)}>
                <FileCode2 /> Edit Markdown source
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setGallery(true)}>
                <Plus /> Add a widget
              </DropdownMenuItem>
              {meta.agent.enabled && (
                <DropdownMenuItem
                  onSelect={() => chat.prefill(`Redesign my dashboard in ${dashboard.path}: `, [])}
                >
                  <Sparkles /> Ask the agent to change it
                </DropdownMenuItem>
              )}
              {!isHome && (
                <DropdownMenuItem
                  onSelect={async () => {
                    const lowest = Math.min(...dashboards.map((entry) => entry.meta.order));

                    try {
                      await saveDashboard({
                        ...dashboard,
                        blocks,
                        meta: { ...dashboard.meta, order: lowest - 10 },
                      });
                      void navigate({ to: "/" });
                    } catch {
                      // Reported by the save.
                    }
                  }}
                >
                  <Home /> Make this the home page
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={dashboards.length < 2 || !dashboard.file.exists}
                variant="destructive"
                onSelect={async () => {
                  if (
                    !window.confirm(
                      `Delete ${dashboard.path}? It is removed with a commit you can revert.`,
                    )
                  )
                    return;

                  try {
                    await remove.mutateAsync(dashboard.file);
                    void navigate({ to: "/" });
                  } catch {
                    // Reported by the mutation.
                  }
                }}
              >
                <Trash2 /> Delete this space
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {unreadable && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
        >
          <span className="min-w-0 flex-1">
            The frontmatter of <code className="font-mono">{dashboard.path}</code> could not be read
            ({dashboard.error}). The app will not rewrite the file until it is fixed.
          </span>
          <Button variant="outline" size="sm" onClick={() => setSource(true)}>
            <FileCode2 /> Edit Markdown source
          </Button>
        </div>
      )}

      <AnimatePresence>
        {editing && (
          <motion.p
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-2 overflow-hidden text-xs text-muted-foreground"
          >
            <span className="live-dot shrink-0" />
            {/* One inline run of text: the flex gap would otherwise split it around the code and keys. */}
            <span>
              Editing <code className="font-mono text-foreground">{dashboard.path}</code>: drag,
              resize, open settings. Each change is a commit.
              {!dashboard.file.exists &&
                " This layout was generated from your vault: the first change creates the file."}{" "}
              <kbd className="kbd">E</kbd> toggles, <kbd className="kbd">Esc</kbd> ends.
            </span>
          </motion.p>
        )}
      </AnimatePresence>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={() => {
          dragging.current = true;
        }}
        onDragCancel={() => {
          dragging.current = false;
        }}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={keyed.map((entry) => entry.key)} strategy={rectSortingStrategy}>
          <div className="dash-grid" data-editing={editing || undefined}>
            {keyed.map(({ key, block }, index) =>
              block.kind === "markdown" ? (
                <SortableBlock key={key} id={key} className="dash-cell" size="section">
                  {(handle) => (
                    <MarkdownSection
                      block={block}
                      editing={editing}
                      handle={handle}
                      onChange={(text) => update(index, { ...block, text })}
                      onRemove={() => removeAt(index)}
                    />
                  )}
                </SortableBlock>
              ) : (
                <SortableBlock
                  key={key}
                  id={key}
                  className="dash-cell"
                  size={block.size}
                  height={block.height}
                >
                  {(handle) => (
                    <WidgetFrame
                      block={block}
                      meta={meta}
                      editing={editing}
                      index={index}
                      handle={handle}
                      onSettings={() => setSettingsKey(key)}
                      onRemove={() => removeAt(index)}
                      onDuplicate={() =>
                        commit([
                          ...blocks.slice(0, index + 1),
                          { ...block },
                          ...blocks.slice(index + 1),
                        ])
                      }
                      onSize={(size) => update(index, { ...block, size })}
                      onOptions={(options) => update(index, { ...block, options })}
                    />
                  )}
                </SortableBlock>
              ),
            )}
            {editing && (
              <motion.button
                type="button"
                layout
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={() => setGallery(true)}
                data-size="add"
                className="dash-cell flex min-h-36 flex-col items-center justify-center gap-2 rounded-3xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
              >
                <Plus className="size-5" />
                Add a widget
              </motion.button>
            )}
          </div>
        </SortableContext>
      </DndContext>

      {blocks.length === 0 && !editing && (
        <div className="flex flex-col items-center gap-4 py-20 text-center">
          <LayoutDashboard className="size-8 text-primary" />
          <p className="font-display text-2xl">An empty space</p>
          <Button onClick={() => setEditing(true)}>
            <Pencil /> Start building
          </Button>
        </div>
      )}

      <WidgetGallery
        open={gallery}
        onOpenChange={setGallery}
        meta={meta}
        onAdd={(block) => {
          commit([...blocks, block]);
          setEditing(true);
        }}
        onAddHeading={() => {
          commit([...blocks, { kind: "markdown", id: "new", text: "## New section" }]);
          setEditing(true);
        }}
      />
      <WidgetSettings
        block={settingsBlock?.kind === "widget" ? settingsBlock : null}
        meta={meta}
        open={settingsBlock !== undefined}
        onOpenChange={(open) => !open && setSettingsKey(null)}
        onChange={(block) => {
          if (settingsIndex < 0) return;
          const next = blocks.map((entry, other) => (other === settingsIndex ? block : entry));
          commit(next);
          setSettingsKey(withKeys(next)[settingsIndex]?.key ?? null);
        }}
      />
      <SpaceDetailsDialog
        meta={dashboard.meta}
        path={dashboard.path}
        open={details}
        onOpenChange={setDetails}
        onSave={(next) => void saveDashboard({ ...dashboard, blocks, meta: next }).catch(() => {})}
      />
      <SourceDialog
        file={dashboard.file}
        open={source}
        onOpenChange={setSource}
        help={
          <>
            Frontmatter sets the title, icon and order. Each{" "}
            <code className="font-mono">```widget</code> block is a widget; Markdown between them
            becomes section text.
          </>
        }
      />
      {saveFile.isPending && <span className="sr-only">Saving</span>}
    </div>
  );
}

export function DashboardRoute({ name }: { name: string | null }) {
  const meta = useMeta();
  const { dashboards, pending, error } = useDashboards();

  if (pending || meta.isPending) {
    return (
      <div className="page-content" role="status" aria-label="Loading dashboard">
        <Skeleton>
          <div className="h-40 w-full rounded-3xl" />
        </Skeleton>
        <div className="grid grid-cols-3 gap-4">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index}>
              <div className="h-48 rounded-3xl" />
            </Skeleton>
          ))}
        </div>
      </div>
    );
  }

  if (error || !meta.data) {
    return (
      <div className="page-content">
        <p role="alert">Could not load the dashboards: {error?.message ?? meta.error?.message}</p>
      </div>
    );
  }

  const dashboard = name === null ? dashboards[0] : dashboards.find((entry) => entry.name === name);

  if (!dashboard) {
    return (
      <div className="page-content items-center py-24 text-center">
        <p className="font-display text-3xl">No space called “{name}”</p>
        <Link to="/" className="text-primary">
          Back home
        </Link>
      </div>
    );
  }

  return (
    <DashboardView
      key={dashboard.path}
      dashboard={dashboard}
      meta={meta.data}
      isHome={dashboard === dashboards[0]}
    />
  );
}

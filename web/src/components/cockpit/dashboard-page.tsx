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
  ArrowUpRight,
  Check,
  Copy,
  FileCode2,
  GripVertical,
  Home,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCw,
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
import { ConfirmDialog } from "./confirm-dialog.tsx";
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
import { Textarea } from "../ui/textarea.tsx";
import { typing } from "../shell/shortcuts.tsx";
import { SourceDialog } from "./source-dialog.tsx";
import { SpaceDetailsDialog } from "./space-details-dialog.tsx";
import { VaultIcon } from "./vault-icon.tsx";
import { WidgetGallery } from "./widget-gallery.tsx";
import { WidgetSettings } from "./widget-settings.tsx";
import { WIDGET_MAP } from "./widgets/registry.tsx";
import { WidgetEmpty } from "./widgets/parts.tsx";
import type { WidgetLink } from "./widgets/types.ts";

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

const HEIGHTS = [1, 2, 3, 4] as const;

function EditBar({
  handle,
  onSettings,
  onRemove,
  onDuplicate,
  size,
  onSize,
  height,
  onHeight,
}: {
  handle: ReactNode;
  onSettings?: () => void;
  onRemove: () => void;
  onDuplicate?: () => void;
  size?: WidgetSize;
  onSize?: (size: WidgetSize) => void;
  height?: number;
  onHeight?: (height: number) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.96 }}
      className="edit-bar"
    >
      {handle}
      {size && onSize && (
        // Below 560px every widget spans the full row, so widths would change nothing there.
        <div
          role="group"
          aria-label="Width"
          data-kind="width"
          className="edit-bar-group max-[559px]:hidden"
        >
          {WIDGET_SIZES.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-label={`Width ${entry}`}
              aria-pressed={entry === size}
              onClick={() => onSize(entry)}
              className="edit-chip"
            >
              {SIZE_LABEL[entry]}
            </button>
          ))}
        </div>
      )}
      {height !== undefined && onHeight && (
        // Rows only apply where widgets sit side by side.
        <div
          role="group"
          aria-label="Height"
          data-kind="height"
          className="edit-bar-group max-[559px]:hidden"
        >
          {HEIGHTS.map((entry) => (
            <button
              key={entry}
              type="button"
              aria-label={`Height ${entry}`}
              aria-pressed={entry === height}
              onClick={() => onHeight(entry)}
              className="edit-chip"
            >
              {entry}×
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
  onHeight,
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
  onHeight: (height: number) => void;
  onOptions: (options: YamlRecord) => void;
}) {
  const definition = WIDGET_MAP.get(block.type);
  const bare = definition?.chrome === "bare";

  const title =
    block.title || definition?.title?.(block.options, meta) || definition?.label || block.type;

  const Icon = definition?.icon;
  const link = block.error ? null : (definition?.link?.(block.options, meta) ?? null);
  const Aside = block.error ? undefined : definition?.aside;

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
        <header className="widget-head">
          {Icon && (
            <span className="widget-icon">
              <Icon aria-hidden="true" className="size-3.5" />
            </span>
          )}
          <h2 className="min-w-0 truncate text-sm font-medium tracking-wide text-subtle-foreground">
            {title}
          </h2>
          {Aside && <Aside options={block.options} meta={meta} />}
          <span className="flex-1" />
          {link && !editing && <OpenLink link={link} title={title} />}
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
      {editing && (
        // In edit mode the content is frozen; a click anywhere on it opens its settings.
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={onSettings}
          className="widget-hit"
        />
      )}
      <AnimatePresence>
        {editing && (
          <EditBar
            handle={handle}
            size={block.size}
            onSize={onSize}
            height={bare ? undefined : block.height}
            onHeight={onHeight}
            onSettings={onSettings}
            onDuplicate={onDuplicate}
            onRemove={onRemove}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

/** The "Open" link in a widget's title row, to the page that shows all of it. */
function OpenLink({ link, title }: { link: WidgetLink; title: string }) {
  const targets = useLinkTargets();
  const label = `Open ${title}`;

  const content = (
    <>
      Open
      <ArrowUpRight aria-hidden="true" className="size-3.5" />
    </>
  );

  if (link.to === "/c/$name") {
    return (
      <Link to="/c/$name" params={{ name: link.name }} aria-label={label} className="widget-open">
        {content}
      </Link>
    );
  }

  if (link.to === "/items/$") {
    const node = targets.data?.find(
      (entry) =>
        entry.slug === link.slug || entry.id === link.slug || entry.id === `${link.slug}.md`,
    );

    return node ? (
      <Link to="/items/$" params={{ _splat: node.id }} aria-label={label} className="widget-open">
        {content}
      </Link>
    ) : null;
  }

  return (
    <Link to={link.to} aria-label={label} className="widget-open">
      {content}
    </Link>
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
  // A section that opens with a heading draws it as the divider every section uses; the rest is prose.
  const heading = /^#{1,6} ([^\n]+)(?:\n+([\s\S]*))?$/.exec(block.text.trim());
  const headingText = heading?.[1]?.trim();
  const rest = heading?.[2]?.trim() ?? "";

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
        <div className="pt-14 sm:pt-0 sm:pr-48">
          <Textarea
            aria-label="Section Markdown"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => draft.trim() !== block.text && draft.trim() && onChange(draft.trim())}
          />
        </div>
      ) : headingText ? (
        <div className="flex flex-col gap-1.5">
          <h2 className="dash-heading">{headingText}</h2>
          {rest && (
            <div className="widget-prose dash-section-note">
              <Markdown text={rest} resolve={resolve} />
            </div>
          )}
        </div>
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

/** Whether a dialog, sheet or menu sits over the page: page shortcuts leave its keys alone. */
function overlayOpen(): boolean {
  return document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') !== null;
}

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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [settingsKey, setSettingsKey] = useState<string | null>(null);
  const [blocks, setBlocks] = useState(dashboard.blocks);
  const dragging = useRef(false);
  const unreadable = dashboard.error !== null;

  // The latest blocks and file, for callbacks that run later (a toast's Undo, a menu action).
  const latest = useRef({ blocks, dashboard });
  latest.current = { blocks, dashboard };

  useEffect(() => {
    if (!dragging.current) setBlocks(dashboard.blocks);
  }, [dashboard.blocks]);

  useEffect(() => {
    // `g` starts a navigation chord (`g h`, `g t`…): the key after it is not an edit toggle.
    let chordUntil = 0;

    const keydown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat || typing(event.target))
        return;

      // Keys pressed in a dialog (the gallery, a widget's settings) belong to it.
      if (event.defaultPrevented || overlayOpen()) return;

      const inChord = Date.now() < chordUntil;

      chordUntil = event.key === "g" && !inChord ? Date.now() + 900 : 0;

      if (event.key === "e" && !inChord && !unreadable) {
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
    const current = latest.current.dashboard;

    if (current.error !== null) {
      toast.error(`Fix the frontmatter of ${current.path} before changing it here`);

      return;
    }

    latest.current = { ...latest.current, blocks: next };
    setBlocks(next);
    void saveDashboard({ ...current, blocks: next }).catch(() => {});
  }

  function update(index: number, block: DashboardBlock) {
    commit(blocks.map((entry, other) => (other === index ? block : entry)));
  }

  function removeAt(index: number) {
    const removed = blocks[index];
    commit(blocks.filter((_, other) => other !== index));

    toast("Removed from the dashboard", {
      action: removed
        ? {
            label: "Undo",
            // Put it back where it was in the dashboard as it is now, keeping later changes.
            onClick: () => {
              const now = latest.current.blocks;
              const at = Math.min(index, now.length);
              commit([...now.slice(0, at), removed, ...now.slice(at)]);
            },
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

  async function makeHome() {
    const lowest = Math.min(...dashboards.map((entry) => entry.meta.order));

    try {
      await saveDashboard({
        ...dashboard,
        blocks,
        meta: { ...dashboard.meta, order: lowest - 10 },
      });
      toast.success(`${dashboard.meta.title} is now the home page`);
      void navigate({ to: "/" });
    } catch {
      // Reported by the save.
    }
  }

  // The actions sit on the greeting's date line only when the greeting opens the page; over any other
  // first block (a framed card, Markdown) they would cover its edge.
  const firstBlock = blocks[0];
  const hasHero = firstBlock?.kind === "widget" && firstBlock.type === "hero";
  const overlay = hasHero && !editing;

  const compactHero =
    firstBlock?.kind === "widget" &&
    firstBlock.type === "hero" &&
    firstBlock.options.style === "compact";

  const settingsIndex = keyed.findIndex((entry) => entry.key === settingsKey);
  const settingsBlock = settingsIndex >= 0 ? keyed[settingsIndex]?.block : undefined;

  const actions = (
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
        aria-label={editing ? "Done" : "Edit"}
        title={editing ? "Done (E or Esc)" : "Edit this space (E)"}
      >
        {editing ? <Check /> : <Pencil />}
        <span className="max-[559px]:sr-only">{editing ? "Done" : "Edit"}</span>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-sm" aria-label="Dashboard actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDetails(true)} disabled={unreadable}>
            <Pencil /> Rename, icon and description
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSource(true)}>
            <FileCode2 /> Edit Markdown source
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setGallery(true)} disabled={unreadable}>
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
            <DropdownMenuItem onSelect={() => void makeHome()} disabled={unreadable}>
              <Home /> Make this the home page
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={dashboards.length < 2 || !dashboard.file.exists}
            variant="destructive"
            onSelect={() => setConfirmDelete(true)}
          >
            <Trash2 /> Delete this space
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  return (
    <div className="page-content">
      {!overlay && (
        <header className="dash-header flex flex-wrap items-end justify-between gap-4">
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
                  <p className="mt-2 max-w-2xl text-subtle-foreground">
                    {dashboard.meta.description}
                  </p>
                )}
              </>
            )}
          </div>
          {actions}
        </header>
      )}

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
              resize, click a widget for its settings. Each change is a commit.
              {!dashboard.file.exists &&
                " This layout was generated from your vault: the first change creates the file."}{" "}
              <kbd className="kbd">E</kbd> toggles, <kbd className="kbd">Esc</kbd> ends.
            </span>
          </motion.p>
        )}
      </AnimatePresence>

      <div className="relative">
        {overlay && (
          <header data-hero data-compact={compactHero || undefined} className="dash-header">
            {actions}
          </header>
        )}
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
                        onHeight={(height) => update(index, { ...block, height })}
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
                  className="dash-cell dash-add"
                >
                  <span className="widget-icon size-10">
                    <Plus className="size-5" />
                  </span>
                  Add a widget
                </motion.button>
              )}
            </div>
          </SortableContext>
        </DndContext>
      </div>

      {blocks.length === 0 && !editing && (
        <div className="dash-empty">
          <span className="widget-icon size-14">
            <LayoutDashboard className="size-6" />
          </span>
          <div className="space-y-1.5">
            <p className="font-display text-2xl">An empty space</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Add widgets for your tasks, a collection, a timer or a note. Everything you place here
              is written to <code className="font-mono">{dashboard.path}</code>.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => setGallery(true)} disabled={unreadable}>
              <Plus /> Add a widget
            </Button>
            {meta.agent.enabled && (
              <Button
                variant="outline"
                onClick={() => chat.prefill(`Design a dashboard in ${dashboard.path} for: `, [])}
              >
                <Sparkles /> Ask the agent
              </Button>
            )}
          </div>
        </div>
      )}

      <WidgetGallery
        open={gallery}
        onOpenChange={setGallery}
        meta={meta}
        onAdd={(block) => {
          commit([...latest.current.blocks, block]);
          setEditing(true);
        }}
        onAddHeading={() => {
          commit([
            ...latest.current.blocks,
            { kind: "markdown", id: "new", text: "## New section" },
          ]);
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
        onSave={(next) =>
          void saveDashboard({ ...dashboard, blocks: latest.current.blocks, meta: next }).catch(
            () => {},
          )
        }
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
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete “${dashboard.meta.title}”?`}
        description={`${dashboard.path} is removed with a commit, so Undo in Today or git can bring it back.`}
        actionLabel="Delete space"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          await remove.mutateAsync(dashboard.file);
          void navigate({ to: "/" });
        }}
      />
      {saveFile.isPending && <span className="sr-only">Saving</span>}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="page-content" role="status" aria-label="Loading dashboard">
      <div className="flex flex-col gap-4 py-4">
        <span className="widget-shimmer h-4 w-56 rounded-full" />
        <span className="widget-shimmer h-14 w-full max-w-xl rounded-2xl" />
        <span className="widget-shimmer h-8 w-72 rounded-full" />
      </div>
      <div className="dash-grid">
        {(["l", "l", "m", "m", "m"] as const).map((size, index) => (
          <div
            // oxlint-disable-next-line react/no-array-index-key -- placeholder cells have no identity
            key={index}
            className="dash-cell"
            data-size={size}
            data-height={index < 2 ? 2 : 1}
          >
            <div className="widget-shimmer h-full rounded-3xl" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardRoute({ name }: { name: string | null }) {
  const meta = useMeta();
  const { dashboards, pending, error, refetch } = useDashboards();

  if ((pending && !error) || (meta.isPending && !meta.error)) return <DashboardSkeleton />;

  if (error || !meta.data) {
    return (
      <div className="page-content">
        <div role="alert" className="dash-empty">
          <span className="widget-icon size-14" data-tone="danger">
            <LayoutDashboard className="size-6" />
          </span>
          <div className="space-y-1.5">
            <p className="font-display text-2xl">The dashboards could not be loaded</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {error?.message ?? meta.error?.message ?? "The server did not answer."}
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => {
              void refetch();
              void meta.refetch();
            }}
          >
            <RotateCw /> Retry
          </Button>
        </div>
      </div>
    );
  }

  const dashboard = name === null ? dashboards[0] : dashboards.find((entry) => entry.name === name);

  if (!dashboard) {
    return (
      <div className="page-content">
        <div className="dash-empty">
          <span className="widget-icon size-14">
            <LayoutDashboard className="size-6" />
          </span>
          <p className="font-display text-3xl">No space called “{name}”</p>
          <Button asChild variant="outline">
            <Link to="/">Back home</Link>
          </Button>
        </div>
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

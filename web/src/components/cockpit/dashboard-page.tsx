import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  type SortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  WIDGET_SIZES,
  type DashboardBlock,
  type DashboardMeta,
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
  Settings2,
  RotateCw,
  Trash2,
  Undo2,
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
import { useIsMutating } from "@tanstack/react-query";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import {
  cockpitWriteKey,
  useDashboards,
  useRemoveDashboard,
  useSaveDashboard,
  type LoadedDashboard,
} from "../../lib/cockpit.tsx";
import { useLinkTargets, useMeta } from "../../lib/queries.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { useSpaces } from "../../lib/spaces.ts";
import { fillRows, type Fill } from "./grid-fill.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { cn } from "../../lib/utils.ts";
import { Markdown } from "../markdown/markdown.tsx";
import { Button } from "../ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx";
import { Textarea } from "../ui/textarea.tsx";
import { typing } from "../shell/shortcuts.tsx";
import { SourceDialog } from "./source-dialog.tsx";
import { SpaceDetailsDialog } from "./space-details-dialog.tsx";
import { VaultIcon } from "./vault-icon.tsx";
import { reconcileKeys, type KeyedBlock } from "./block-keys.ts";
import { LoadError, PageSkeleton } from "../shell/page-state.tsx";
import { SpaceTabs } from "../shell/space-tabs.tsx";
import { WidgetGallery } from "./widget-gallery.tsx";
import { WidgetSettings } from "./widget-settings.tsx";
import { WIDGET_MAP } from "./widgets/registry.tsx";
import { WidgetEmpty } from "./widgets/parts.tsx";
import type { WidgetLink } from "./widgets/types.ts";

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
      data-spotlight={bare || editing ? undefined : true}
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
      <Link
        to="/c/$name"
        params={{ name: link.name }}
        search={link.search ?? {}}
        aria-label={label}
        className="widget-open"
      >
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

// Different spans cannot be previewed by translating neighbours into each other's rectangles.
// Keep the grid stable, highlight the destination and let CSS lay out the final order on drop.
const stableGrid: SortingStrategy = () => null;

function SortableBlock({
  id,
  className,
  size,
  height,
  fill,
  children,
}: {
  id: string;
  className: string;
  size: WidgetSize | "section";
  height?: number;
  fill?: Fill;
  children: (handle: ReactNode) => ReactNode;
}) {
  const sortable = useSortable({ id });

  const handle = useMemo(
    () => (
      <button
        type="button"
        aria-label="Drag to move"
        ref={sortable.setActivatorNodeRef}
        className="edit-button cursor-grab touch-none active:cursor-grabbing"
        {...sortable.attributes}
        {...sortable.listeners}
      >
        <GripVertical className="size-3.5" />
      </button>
    ),
    [sortable.attributes, sortable.listeners, sortable.setActivatorNodeRef],
  );

  const content = useMemo(() => children(handle), [children, handle]);

  return (
    <div
      ref={(element) => {
        sortable.setNodeRef(element);
        styleVars({
          "--drag": CSS.Translate.toString(sortable.transform) ?? "none",
          "--drag-transition": sortable.transition ?? "none",
          "--fill-wide": fill?.wide ?? "",
          "--fill-mid": fill?.mid ?? "",
          "--fill-narrow": fill?.narrow ?? "",
        })(element);
      }}
      className={cn(className, "draggable")}
      data-dragging={sortable.isDragging || undefined}
      data-drop-target={(sortable.isOver && !sortable.isDragging) || undefined}
      data-size={size}
      data-height={height}
      data-fill={fill ? true : undefined}
    >
      {content}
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
  const remove = useRemoveDashboard();
  const navigate = useNavigate();
  const { dashboards } = useDashboards();
  const [editing, setEditing] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [source, setSource] = useState(false);
  const [details, setDetails] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [settingsKey, setSettingsKey] = useState<string | null>(null);
  const [blocks, setBlocks] = useState(dashboard.blocks);
  const dragSource = useRef<string | null>(null);
  const unreadable = dashboard.error !== null;

  // The latest blocks and file, for callbacks that run later (a toast's Undo, a menu action).
  const latest = useRef({ blocks, dashboard });
  latest.current = { blocks, dashboard };

  useEffect(() => {
    if (dragSource.current === null) setBlocks(dashboard.blocks);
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

      if (event.key === "Escape" && dragSource.current === null) setEditing(false);
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, [unreadable]);

  const keyCounter = useRef(0);
  const keyedBefore = useRef<KeyedBlock[]>([]);

  const keyed = useMemo(() => {
    const next = reconcileKeys(keyedBefore.current, blocks, () => {
      keyCounter.current += 1;

      return `block-${keyCounter.current}`;
    });

    keyedBefore.current = next;

    return next;
  }, [blocks]);

  // Keep retired widgets in the user's Markdown without exposing phantom drag targets.
  const visible = keyed.flatMap(({ key, block }, index) =>
    block.kind === "widget" && block.type === "ask" ? [] : [{ key, block, index }],
  );

  // Read view only: while editing, every widget shows the width it is set to.
  const fills = editing
    ? null
    : fillRows(
        visible.map(({ block }) =>
          block.kind === "widget"
            ? { size: block.size, rows: block.height }
            : { size: "section", rows: 1 },
        ),
      );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Layouts before each change of this visit, newest last: Undo (and ⌘Z while editing) walks back.
  const history = useRef<DashboardBlock[][]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const writing = useIsMutating({ mutationKey: cockpitWriteKey }) > 0;

  const [saveState, setSaveState] = useState<{ saved: boolean; error: string | null }>({
    saved: false,
    error: null,
  });

  function apply(next: DashboardBlock[]): boolean {
    const current = latest.current.dashboard;

    if (current.error !== null) {
      toast.error(`Fix the frontmatter of ${current.path} before changing it here`);

      return false;
    }

    latest.current = { ...latest.current, blocks: next };
    setBlocks(next);
    saveDashboard({ ...current, blocks: next }).then(
      () => setSaveState({ saved: true, error: null }),
      (error: Error) => setSaveState({ saved: false, error: error.message }),
    );

    return true;
  }

  function commit(next: DashboardBlock[]) {
    const before = latest.current.blocks;

    if (!apply(next)) return;
    history.current = [...history.current.slice(-29), before];
    setCanUndo(true);
  }

  function undo() {
    const previous = history.current.at(-1);

    if (!previous) return;
    history.current = history.current.slice(0, -1);
    setCanUndo(history.current.length > 0);
    apply(previous);
  }

  const undoLatest = useRef(undo);
  undoLatest.current = undo;

  useEffect(() => {
    if (!editing) return undefined;

    const keydown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === "z" &&
        !typing(event.target) &&
        !overlayOpen()
      ) {
        event.preventDefault();
        undoLatest.current();
      }
    };

    window.addEventListener("keydown", keydown);

    return () => window.removeEventListener("keydown", keydown);
  }, [editing]);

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
    const originalSource = dragSource.current;
    dragSource.current = null;

    // A disk update during a drag must never be overwritten by the old arrangement.
    if (originalSource !== dashboard.file.source) {
      setBlocks(dashboard.blocks);
      toast.error("The layout changed while you were moving a widget. Try again.");

      return;
    }

    const from = keyed.findIndex((entry) => entry.key === event.active.id);
    const to = keyed.findIndex((entry) => entry.key === event.over?.id);

    if (from < 0 || to < 0 || from === to) return;
    commit(arrayMove(blocks, from, to));
  }

  async function saveDetails(next: DashboardMeta) {
    const added = (next.collections ?? []).filter(
      (name) => !space?.collections.some((collection) => collection.name === name),
    );

    try {
      await saveDashboard({ ...dashboard, blocks: latest.current.blocks, meta: next });

      // A collection has one space: the one that named it before gives it up.
      for (const other of dashboards) {
        const named = other.meta.collections;

        if (other.name === dashboard.name || !named?.some((name) => added.includes(name))) continue;

        await saveDashboard({
          ...other,
          meta: { ...other.meta, collections: named.filter((name) => !added.includes(name)) },
        });
      }
    } catch {
      // Reported by the save.
    }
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
  const firstBlock = visible[0]?.block;
  const hasHero = firstBlock?.kind === "widget" && firstBlock.type === "hero";
  const overlay = hasHero;

  const compactHero =
    firstBlock?.kind === "widget" &&
    firstBlock.type === "hero" &&
    firstBlock.options.style === "compact";

  const space = useSpaces().spaces.find((entry) => entry.dashboard.name === dashboard.name);

  const settingsIndex = keyed.findIndex((entry) => entry.key === settingsKey);
  const settingsBlock = settingsIndex >= 0 ? keyed[settingsIndex]?.block : undefined;

  const actions = (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Dashboard actions">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing((value) => !value)} disabled={unreadable}>
            {editing ? <Check /> : <LayoutDashboard />}
            {editing ? "Done editing" : "Edit layout"}
            <DropdownMenuShortcut>E</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDetails(true)} disabled={unreadable}>
            <Pencil /> Name, icon and collections
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setSource(true)}>
            <FileCode2 /> Edit Markdown source
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setGallery(true)} disabled={unreadable}>
            <Plus /> Add a widget
          </DropdownMenuItem>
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
        <header className="dash-header flex items-center justify-between gap-4">
          <div className="min-w-0">
            {!hasHero && (
              <>
                {space && space.collections.length > 0 ? (
                  <>
                    <SpaceTabs space={space} current={null} />
                    <h1 className="sr-only">{dashboard.meta.title}</h1>
                  </>
                ) : (
                  <h1 className="flex items-center gap-3 font-display text-2xl tracking-tight md:text-3xl">
                    <VaultIcon
                      name={dashboard.meta.icon}
                      className="size-6 shrink-0 text-primary"
                    />
                    {dashboard.meta.title}
                  </h1>
                )}
                {dashboard.meta.description && (
                  <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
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

      {/* In a portal: the page's entrance animation (transform) would anchor a fixed bar to the page
          instead of the screen. */}
      {editing &&
        createPortal(
          <div role="region" aria-label="Editing this space" className="dash-editbar">
            <span className="live-dot shrink-0" />
            <p role="status" aria-live="polite" className="min-w-0 truncate text-xs">
              {saveState.error ? (
                <span className="text-destructive">Not saved: {saveState.error}</span>
              ) : writing ? (
                "Saving…"
              ) : saveState.saved ? (
                <>
                  Saved to <code className="font-mono">{dashboard.path}</code>
                </>
              ) : (
                <span className="text-muted-foreground">
                  Drag, resize, click a widget for its settings
                  {!dashboard.file.exists && ": the first change creates the file"}
                </span>
              )}
            </p>
            {saveState.error && (
              <Button variant="outline" size="sm" onClick={() => apply(latest.current.blocks)}>
                <RotateCw /> Retry
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={!canUndo}
              onClick={undo}
              data-tip="Undo the last change (⌘Z)"
            >
              <Undo2 /> <span className="max-sm:sr-only">Undo</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => setGallery(true)}>
              <Plus /> <span className="max-sm:sr-only">Widget</span>
            </Button>
            <Button size="sm" onClick={() => setEditing(false)} data-tip="Done (E or Esc)">
              <Check /> Done
            </Button>
          </div>,
          document.body,
        )}

      <div className="relative">
        {overlay && (
          <header data-hero data-compact={compactHero || undefined} className="dash-header">
            {!editing && actions}
          </header>
        )}
        <DndContext
          sensors={sensors}
          collisionDetection={(args) =>
            args.pointerCoordinates ? pointerWithin(args) : closestCenter(args)
          }
          onDragStart={() => {
            dragSource.current = dashboard.file.source;
          }}
          onDragCancel={() => {
            dragSource.current = null;
            setBlocks(dashboard.blocks);
          }}
          onDragEnd={onDragEnd}
        >
          <SortableContext items={visible.map((entry) => entry.key)} strategy={stableGrid}>
            <div className="dash-grid" data-editing={editing || undefined}>
              {visible.map(({ key, block, index }, position) =>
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
                    fill={fills?.[position]}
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

      {visible.length === 0 && !editing && (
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
          // The edited block keeps its key (same position), so its settings stay open.
          commit(next);
        }}
      />
      <SpaceDetailsDialog
        meta={dashboard.meta}
        path={dashboard.path}
        open={details}
        onOpenChange={setDetails}
        collections={
          isHome ? undefined : meta.collections.filter((collection) => !collection.doneField)
        }
        owned={space?.collections.map((collection) => collection.name) ?? []}
        taken={Object.fromEntries(
          dashboards.flatMap((other) =>
            other.name === dashboard.name
              ? []
              : (other.meta.collections ?? []).map((name) => [name, other.meta.title]),
          ),
        )}
        onSave={(next) => void saveDetails(next)}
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
    </div>
  );
}

export function DashboardRoute({ name }: { name: string | null }) {
  const meta = useMeta();
  const { dashboards, pending, error, refetch } = useDashboards();

  if ((pending && !error) || (meta.isPending && !meta.error))
    return <PageSkeleton layout="dashboard" />;

  if (error || !meta.data)
    return (
      <LoadError
        error={error ?? meta.error ?? new Error("The server did not answer.")}
        retry={() => {
          void refetch();
          void meta.refetch();
        }}
      />
    );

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

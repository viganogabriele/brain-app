import {
  ACCENTS,
  BACKGROUNDS,
  DENSITIES,
  FONTS,
  MOTIONS,
  SURFACES,
  THEME_PATH,
  serializeTheme,
  themeExtras,
  type Theme,
} from "@brain/shared";
import { Check, FileCode2, RotateCcw, Save } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { accentHex, useTheme } from "../../lib/cockpit.tsx";
import { useMeta } from "../../lib/queries.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { cn } from "../../lib/utils.ts";
import { Button } from "../ui/button.tsx";
import { Input } from "../ui/input.tsx";
import { Switch } from "../ui/switch.tsx";
import { SourceDialog } from "./source-dialog.tsx";
import { Segmented } from "./widget-settings.tsx";
import { partOfDay } from "./widgets/overview.tsx";

const BACKGROUND_INFO: Record<(typeof BACKGROUNDS)[number], string> = {
  aurora: "Drifting light",
  nebula: "Swirl and stars",
  grid: "Horizon grid",
  stars: "Neural starfield",
  mesh: "Still gradient",
  plain: "Just dark",
};

const FONT_INFO: Record<(typeof FONTS)[number], { label: string; sample: string; family: string }> =
  {
    geist: { label: "Geist", sample: "Aa", family: '"Geist Variable"' },
    urbanist: { label: "Urbanist", sample: "Aa", family: '"Urbanist Variable"' },
    inter: { label: "Inter", sample: "Aa", family: '"Inter Variable"' },
    editorial: { label: "Editorial", sample: "Aa", family: '"Instrument Serif"' },
    mono: { label: "Mono", sample: "Aa", family: '"Geist Mono Variable"' },
  };

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-lg">{title}</h2>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Preview({ theme }: { theme: Theme }) {
  const meta = useMeta();

  const tiles = (meta.data?.collections ?? [])
    .filter((collection) => !collection.doneField)
    .slice(0, 3);

  return (
    <div className="relative overflow-hidden rounded-3xl border bg-card p-5" aria-hidden="true">
      <div className="preview-glow" />
      <div className="relative flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-eyebrow text-muted-foreground">Preview</span>
          <span className="live-dot" />
        </div>
        <p className="font-display text-4xl leading-none tracking-tight">
          {partOfDay(new Date().getHours())}
          {theme.name ? "," : ""}{" "}
          {theme.name && <span className="font-serif italic text-gradient">{theme.name}.</span>}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {tiles.map((collection) => (
            <div key={collection.name} data-spotlight className="widget-card rounded-2xl p-3">
              <p className="font-display text-2xl font-light tabular-nums">{collection.count}</p>
              <p className="truncate text-2xs text-muted-foreground">
                {collection.label.toLowerCase()}
              </p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm">Primary</Button>
          <Button size="sm" variant="outline">
            Secondary
          </Button>
          <span className="ml-auto h-2 w-24 overflow-hidden rounded-full bg-raised-strong">
            <span className="block h-full w-2/3 rounded-full bg-gradient-to-r from-primary to-accent-2" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function ThemeStudio() {
  const { theme, saved, body, error, file, preview, save } = useTheme();
  const [draft, setDraft] = useState<Theme>(saved);
  const [source, setSource] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const latest = useRef(draft);
  const touched = useRef(false);

  latest.current = draft;

  // Follow the saved theme (first load, outside edits of theme.md) until something is changed here.
  useEffect(() => {
    if (!touched.current) setDraft(saved);
  }, [saved]);

  useEffect(() => {
    preview(dirty ? draft : null);
  }, [draft, dirty, preview]);

  useEffect(() => () => preview(null), [preview]);

  const set = <K extends keyof Theme>(key: K, value: Theme[K]) => {
    touched.current = true;
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const customAccent = !(draft.accent in ACCENTS);

  const fileText = useMemo(
    () => serializeTheme(draft, body, file ? themeExtras(file.source) : {}),
    [draft, body, file],
  );

  async function commit() {
    setSaving(true);

    try {
      await save(latest.current);
      touched.current = false;
      toast.success(`Saved to ${THEME_PATH}`);
    } catch {
      // The save reported it; the draft stays so nothing is lost.
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-content">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-eyebrow text-muted-foreground">
            Customize
          </p>
          <h1 className="font-display text-4xl tracking-tight md:text-6xl">
            Make it <span className="font-serif italic text-gradient">yours.</span>
          </h1>
          <p className="mt-3 max-w-xl text-subtle-foreground">
            Everything here is written to{" "}
            <code className="font-mono text-foreground">{THEME_PATH}</code> in your vault. Edit the
            file by hand and the app follows.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setSource(true)}>
            <FileCode2 /> theme.md
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!dirty}
            onClick={() => {
              touched.current = false;
              setDraft(saved);
            }}
          >
            <RotateCcw /> Revert
          </Button>
          <Button
            size="sm"
            disabled={!dirty || saving || error !== null}
            onClick={() => void commit()}
          >
            {dirty ? <Save /> : <Check />}
            {dirty ? "Save theme" : "Saved"}
          </Button>
        </div>
      </header>

      {error !== null && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
        >
          <span className="min-w-0 flex-1">
            The frontmatter of <code className="font-mono">{THEME_PATH}</code> could not be read (
            {error}). Defaults are shown, and saving is off until the file is fixed.
          </span>
          <Button variant="outline" size="sm" onClick={() => setSource(true)}>
            <FileCode2 /> Edit theme.md
          </Button>
        </div>
      )}

      <div className="studio-grid grid gap-8">
        <div className="flex flex-col gap-10">
          <Section title="You" hint="How the greeting addresses you.">
            <div className="max-w-sm">
              <Input
                aria-label="Your name"
                value={draft.name}
                placeholder="Your name"
                onChange={(event) => set("name", event.target.value)}
              />
            </div>
          </Section>

          <Section
            title="Accent"
            hint="One colour lights the whole interface. Gradients derive a second one."
          >
            <div className="flex flex-wrap items-center gap-3">
              {Object.entries(ACCENTS).map(([name, hex]) => (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  aria-pressed={draft.accent === name}
                  onClick={() => set("accent", name)}
                  className="group relative flex flex-col items-center gap-1.5"
                >
                  <span
                    ref={styleVars({ "--swatch": hex })}
                    className="swatch relative block size-11 rounded-full"
                  >
                    {draft.accent === name && (
                      <motion.span
                        layoutId="accent-ring"
                        className="swatch-ring absolute -inset-1.5 rounded-full border-2"
                      />
                    )}
                  </span>
                  <span className="text-2xs capitalize text-muted-foreground group-hover:text-foreground">
                    {name}
                  </span>
                </button>
              ))}
              <label className="group relative flex cursor-pointer flex-col items-center gap-1.5">
                <span
                  ref={styleVars({ "--swatch": accentHex(draft.accent) })}
                  className={cn(
                    "relative flex size-11 items-center justify-center rounded-full border border-dashed",
                    customAccent && "swatch border-solid",
                  )}
                >
                  {!customAccent && <span className="text-lg text-muted-foreground">+</span>}
                  <input
                    type="color"
                    aria-label="Custom accent"
                    value={accentHex(draft.accent)}
                    onChange={(event) => set("accent", event.target.value)}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                </span>
                <span className="text-2xs text-muted-foreground group-hover:text-foreground">
                  custom
                </span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted-foreground">Second colour</span>
              <label
                ref={styleVars({
                  "--swatch": draft.accent2 ? accentHex(draft.accent2) : "var(--accent-color-2)",
                })}
                className="swatch relative size-7 cursor-pointer overflow-hidden rounded-full border"
              >
                <input
                  type="color"
                  aria-label="Second colour"
                  value={draft.accent2 ? accentHex(draft.accent2) : "#c084fc"}
                  onChange={(event) => set("accent2", event.target.value)}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
              </label>
              {draft.accent2 && (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => set("accent2", undefined)}
                >
                  automatic
                </button>
              )}
            </div>
          </Section>

          <Section title="Atmosphere" hint="The light behind every page.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {BACKGROUNDS.map((background) => (
                <button
                  key={background}
                  type="button"
                  aria-pressed={draft.background === background}
                  onClick={() => set("background", background)}
                  className={cn(
                    "bg-swatch relative overflow-hidden rounded-2xl border p-3 text-left transition-colors",
                    draft.background === background
                      ? "border-primary/60"
                      : "hover:border-border-strong",
                  )}
                  data-swatch={background}
                >
                  <span className="swatch-art" aria-hidden="true" />
                  <span className="relative mt-14 block text-sm font-medium capitalize">
                    {background}
                  </span>
                  <span className="relative block text-xs text-muted-foreground">
                    {BACKGROUND_INFO[background]}
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-subtle-foreground">Glow</span>
                <span className="font-mono text-xs text-muted-foreground">{draft.glow}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={draft.glow}
                onChange={(event) => set("glow", Number(event.target.value))}
                className="range"
                aria-label="Glow"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-raised px-4 py-3 text-sm">
                Film grain
                <Switch
                  checked={draft.grain}
                  onCheckedChange={(checked) => set("grain", checked)}
                />
              </label>
              <label className="flex items-center justify-between gap-4 rounded-2xl bg-raised px-4 py-3 text-sm">
                Spotlight on hover
                <Switch
                  checked={draft.spotlight}
                  onCheckedChange={(checked) => set("spotlight", checked)}
                />
              </label>
            </div>
          </Section>

          <Section title="Type">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {FONTS.map((font) => (
                <button
                  key={font}
                  type="button"
                  aria-pressed={draft.font === font}
                  onClick={() => set("font", font)}
                  className={cn(
                    "flex flex-col items-start gap-2 rounded-2xl border bg-raised p-4 text-left transition-colors",
                    draft.font === font
                      ? "border-primary/60 bg-primary-soft"
                      : "hover:bg-raised-strong",
                  )}
                >
                  <span
                    ref={styleVars({ "--sample-font": FONT_INFO[font].family })}
                    className={cn(
                      "font-sample text-4xl leading-none",
                      font === "editorial" && "italic",
                    )}
                  >
                    {FONT_INFO[font].sample}
                  </span>
                  <span className="text-xs text-muted-foreground">{FONT_INFO[font].label}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section title="Shape and rhythm">
            <div className="grid gap-6 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-sm text-subtle-foreground">Surfaces</span>
                <Segmented
                  label="Surfaces"
                  value={draft.surface}
                  onChange={(value) => set("surface", value)}
                  options={SURFACES.map((value) => ({ value, label: value }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm text-subtle-foreground">Density</span>
                <Segmented
                  label="Density"
                  value={draft.density}
                  onChange={(value) => set("density", value)}
                  options={DENSITIES.map((value) => ({ value, label: value }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm text-subtle-foreground">Motion</span>
                <Segmented
                  label="Motion"
                  value={draft.motion}
                  onChange={(value) => set("motion", value)}
                  options={MOTIONS.map((value) => ({ value, label: value }))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-subtle-foreground">Corner radius</span>
                  <span className="font-mono text-xs text-muted-foreground">{draft.radius}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={36}
                  value={draft.radius}
                  onChange={(event) => set("radius", Number(event.target.value))}
                  className="range"
                  aria-label="Corner radius"
                />
              </div>
            </div>
          </Section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:self-start">
          <Preview theme={theme} />
          <div className="rounded-3xl border bg-card p-4">
            <p className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              <FileCode2 className="size-3.5" />
              {THEME_PATH}
              {dirty && <span className="ml-auto text-warning">unsaved</span>}
              {!dirty && !file?.exists && <span className="ml-auto">not created yet</span>}
            </p>
            <pre className="max-h-72 overflow-auto font-mono text-2xs leading-relaxed text-subtle-foreground">
              {fileText.split("\n").slice(0, 16).join("\n")}
            </pre>
          </div>
        </aside>
      </div>
      {file && (
        <SourceDialog
          file={file}
          open={source}
          onOpenChange={setSource}
          help="Frontmatter keys set the theme; the body is yours, for notes."
        />
      )}
    </div>
  );
}

import {
  ActivityDaySchema,
  CockpitFilesSchema,
  CockpitWriteResultSchema,
  DEFAULT_THEME,
  THEME_PATH,
  ThemeSchema,
  accentHex,
  parseDashboard,
  parseTheme,
  serializeDashboard,
  serializeTheme,
  sortDashboards,
  themeExtras,
  type CockpitFile,
  type CockpitFiles,
  type CockpitWriteResult,
  type Dashboard,
  type Theme,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { ApiRequestError } from "./api.ts";
import { useApiClient } from "./queries.ts";
import { usePrivateMode } from "./private-mode.tsx";

export const cockpitKey = ["cockpit"] as const;

/** Saves in flight: live events wait for them, so a refetch never shows an older file mid-edit. */
export const cockpitWriteKey = ["cockpit-write"] as const;

export function useCockpitFiles() {
  const api = useApiClient();

  return useQuery({
    queryKey: cockpitKey,
    queryFn: () => api.get("cockpit", CockpitFilesSchema),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useActivity(days: number) {
  const api = useApiClient();
  const { isPrivate } = usePrivateMode();

  return useQuery({
    queryKey: ["activity", days, { private: isPrivate }],
    queryFn: () => api.get("activity", ActivityDaySchema.array(), { days: String(days) }),
    staleTime: 60_000,
  });
}

function replaceFile(files: CockpitFiles, next: CockpitFile): CockpitFiles {
  if (next.path === files.theme.path) return { ...files, theme: next };
  const exists = files.dashboards.some((file) => file.path === next.path);

  return {
    ...files,
    dashboards: exists
      ? files.dashboards.map((file) => (file.path === next.path ? next : file))
      : [...files.dashboards, next],
  };
}

export interface CockpitSave {
  path: string;
  content: string;
  /**
   * The hash the edit was based on. Left out, the latest known hash is used (edits rebuilt from the
   * current file); a full-text editor passes the hash it opened with, so a change made meanwhile is
   * refused instead of silently overwritten.
   */
  baseHash?: string | null;
}

/**
 * Writes a cockpit file. The cache is updated at once (the page follows the edit with no wait) and
 * saves to one path run one after the other, each on the hash the previous one returned.
 */
export function useSaveCockpitFile() {
  const api = useApiClient();
  const client = useQueryClient();
  const chains = useRef(new Map<string, Promise<unknown>>());

  const mutation = useMutation({
    mutationKey: cockpitWriteKey,
    mutationFn: async ({ path, content, baseHash }: CockpitSave) => {
      const previous = chains.current.get(path) ?? Promise.resolve();

      const run = previous
        .catch(() => {})
        .then(async () => {
          const files = client.getQueryData<CockpitFiles>(cockpitKey);

          const current =
            files?.theme.path === path
              ? files.theme
              : files?.dashboards.find((file) => file.path === path);

          return api.post(
            "cockpit/write",
            {
              path,
              content,
              baseHash: baseHash === undefined ? (current?.exists ? current.hash : null) : baseHash,
            },
            CockpitWriteResultSchema,
          );
        })
        .then((result) => {
          client.setQueryData<CockpitFiles>(cockpitKey, (files) => {
            if (!files) return files;

            const file =
              files.theme.path === path
                ? files.theme
                : files.dashboards.find((entry) => entry.path === path);

            return file ? replaceFile(files, { ...file, hash: result.hash, exists: true }) : files;
          });

          return result;
        });

      chains.current.set(path, run);

      return run;
    },
    onMutate: ({ path, content }: CockpitSave) => {
      client.setQueryData<CockpitFiles>(cockpitKey, (files) => {
        if (!files) return files;

        const file =
          files.theme.path === path
            ? files.theme
            : files.dashboards.find((entry) => entry.path === path);

        return replaceFile(
          files,
          file
            ? { ...file, source: content }
            : { path, source: content, hash: null, exists: false },
        );
      });
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 409) {
        toast.error("Changed elsewhere — showing the latest version");
      } else {
        toast.error(error.message);
      }

      void client.invalidateQueries({ queryKey: cockpitKey });
    },
    onSettled: () => {
      // The last save to settle catches up with anything that changed on disk meanwhile.
      if (client.isMutating({ mutationKey: cockpitWriteKey }) <= 1) {
        void client.invalidateQueries({ queryKey: cockpitKey });
      }
    },
  });

  return mutation;
}

export function useRemoveDashboard() {
  const api = useApiClient();
  const client = useQueryClient();

  return useMutation({
    mutationFn: (file: CockpitFile) =>
      api.post(
        "cockpit/remove",
        { path: file.path, baseHash: file.hash },
        CockpitWriteResultSchema,
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: cockpitKey }),
    onError: (error) => toast.error(error.message),
  });
}

/* ------------------------------------------------------------------------------------------------ */
/* Dashboards                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

export interface LoadedDashboard extends Dashboard {
  file: CockpitFile;
}

export interface DashboardsState {
  dashboards: LoadedDashboard[];
  pending: boolean;
  error: Error | null;
  refetch: () => Promise<object>;
}

export function useDashboards(): DashboardsState {
  const files = useCockpitFiles();

  const dashboards = useMemo(
    () =>
      sortDashboards(
        (files.data?.dashboards ?? []).map((file): LoadedDashboard => ({
          ...parseDashboard(file.path, file.source),
          file,
        })),
      ),
    [files.data],
  );

  return { dashboards, pending: files.isPending, error: files.error, refetch: files.refetch };
}

export function useSaveDashboard() {
  const save = useSaveCockpitFile();

  return useCallback(
    (dashboard: Pick<Dashboard, "path" | "meta" | "extras" | "blocks" | "error">) => {
      // Rewriting a file whose frontmatter could not be read would replace it with defaults.
      if (dashboard.error) {
        const error = new Error(`Fix the frontmatter of ${dashboard.path} before changing it here`);
        toast.error(error.message);

        return Promise.reject(error);
      }

      return save.mutateAsync({ path: dashboard.path, content: serializeDashboard(dashboard) });
    },
    [save],
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* Theme                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

const STORAGE_KEY = "brain.theme";

function rgbOf(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);

  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function hslOf([r, g, b]: [number, number, number]): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;

  if (max === min) return [0, 0, light];
  const delta = max - min;
  const saturation = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;

  if (max === red) hue = (green - blue) / delta + (green < blue ? 6 : 0);
  else if (max === green) hue = (blue - red) / delta + 2;
  else hue = (red - green) / delta + 4;

  return [hue * 60, saturation, light];
}

function hexFromHsl(hue: number, saturation: number, light: number): string {
  const k = (n: number) => (n + hue / 30) % 12;
  const a = saturation * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));

  return `#${[f(0), f(8), f(4)]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function shift(hex: string, degrees: number): string {
  const [hue, saturation, light] = hslOf(rgbOf(hex));

  return hexFromHsl(
    (hue + degrees + 360) % 360,
    Math.max(saturation, 0.55),
    Math.min(Math.max(light, 0.6), 0.78),
  );
}

function channel(value: number): number {
  const c = value / 255;

  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex);

  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrastRatio(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);

  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** The darkest panel the accent is drawn on as text or as a fill next to text. */
const GROUND = "#171a24";
const INK_DARK = "#05060a";
const INK_LIGHT = "#ffffff";

/**
 * The accent as used on screen: an accent too dark to read on the ground (a custom navy, say) is lifted in
 * lightness, keeping its hue, until text in it reaches 4.5:1. Accents that already pass are unchanged.
 */
export function legibleAccent(hex: string): string {
  if (contrastRatio(hex, GROUND) >= 4.5) return hex;

  const [hue, saturation, light] = hslOf(rgbOf(hex));

  for (let next = light; next <= 1; next += 0.02) {
    const candidate = hexFromHsl(hue, saturation, next);

    if (contrastRatio(candidate, GROUND) >= 4.5) return candidate;
  }

  return "#ffffff";
}

/** Text on an accent fill: whichever of near-black and white contrasts more with it. */
export function accentInk(hex: string): string {
  return contrastRatio(hex, INK_DARK) >= contrastRatio(hex, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

export { accentHex };

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement) {
  const accent = legibleAccent(accentHex(theme.accent));
  const accent2 = theme.accent2 ? accentHex(theme.accent2) : shift(accent, 48);
  const accent3 = shift(accent, -64);
  const style = root.style;

  style.setProperty("--accent-color", accent);
  style.setProperty("--accent-color-2", accent2);
  style.setProperty("--accent-color-3", accent3);
  style.setProperty("--accent-ink", accentInk(accent));
  style.setProperty("--glow-strength", String(theme.glow / 100));
  style.setProperty("--radius", `${theme.radius}px`);
  style.setProperty("--radius-inner", `${Math.max(0, Math.round(theme.radius * 0.64))}px`);
  root.dataset.background = theme.background;
  root.dataset.font = theme.font;
  root.dataset.density = theme.density;
  root.dataset.motion = theme.motion;
  root.dataset.surface = theme.surface;
  root.dataset.spotlight = String(theme.spotlight);
  root.dataset.grain = String(theme.grain);

  const meta = document.querySelector('meta[name="theme-color"]');

  meta?.setAttribute("content", "#05060a");
}

/** Applies the last theme seen before the first fetch, so a reload never flashes the default. */
export function applyStoredTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);

    const parsed = stored ? ThemeSchema.safeParse(JSON.parse(stored)) : null;

    applyTheme(parsed?.success ? parsed.data : DEFAULT_THEME);
  } catch {
    applyTheme(DEFAULT_THEME);
  }
}

interface ThemeState {
  /** The theme in use: the saved one, or a preview while Customize is open. */
  theme: Theme;
  saved: Theme;
  body: string;
  /** Why theme.md's frontmatter could not be read; saving from the app is refused until it is fixed. */
  error: string | null;
  file: CockpitFile | null;
  preview: (theme: Theme | null) => void;
  save: (theme: Theme, body?: string) => Promise<CockpitWriteResult>;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const files = useCockpitFiles();
  const saveFile = useSaveCockpitFile();
  const [previewTheme, setPreviewTheme] = useState<Theme | null>(null);
  const file = files.data?.theme ?? null;

  const parsed = useMemo(
    () => (file ? parseTheme(file.source) : { theme: DEFAULT_THEME, body: "", error: null }),
    [file],
  );

  const theme = previewTheme ?? parsed.theme;

  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!file) return;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.theme));
    } catch {
      // Storage can be unavailable; the theme still applies for this session.
    }
  }, [file, parsed.theme]);

  const value = useMemo<ThemeState>(
    () => ({
      theme,
      saved: parsed.theme,
      body: parsed.body,
      error: parsed.error,
      file,
      preview: setPreviewTheme,
      save: (next, body) =>
        parsed.error
          ? Promise.reject(
              new Error(`${THEME_PATH} has unreadable frontmatter: fix it in the source`),
            )
          : saveFile.mutateAsync({
              path: THEME_PATH,
              content: serializeTheme(
                next,
                body ?? parsed.body,
                file ? themeExtras(file.source) : {},
              ),
            }),
    }),
    [theme, parsed, file, saveFile],
  );

  return (
    <ThemeContext.Provider value={value}>
      <MotionConfig
        reducedMotion={theme.motion === "none" ? "always" : "user"}
        transition={
          theme.motion === "subtle"
            ? { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            : { type: "spring", stiffness: 380, damping: 32, mass: 0.8 }
        }
      >
        {children}
      </MotionConfig>
    </ThemeContext.Provider>
  );
}

/** Outside a ThemeProvider (isolated component tests) the default theme applies and saving fails. */
const STANDALONE: ThemeState = {
  theme: DEFAULT_THEME,
  saved: DEFAULT_THEME,
  body: "",
  error: null,
  file: null,
  preview: () => {},
  save: () => Promise.reject(new Error("ThemeProvider is required to save the theme")),
};

export function useTheme(): ThemeState {
  return useContext(ThemeContext) ?? STANDALONE;
}

/** Sets `--mx` / `--my` on the card under the pointer, for the spotlight. One listener for the app. */
export function useSpotlight() {
  useEffect(() => {
    let frame = 0;
    let last: PointerEvent | null = null;

    const update = () => {
      frame = 0;

      if (!last) return;

      const target =
        last.target instanceof Element
          ? last.target.closest<HTMLElement>("[data-spotlight]")
          : null;

      if (!target) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--mx", `${last.clientX - rect.left}px`);
      target.style.setProperty("--my", `${last.clientY - rect.top}px`);
    };

    const move = (event: PointerEvent) => {
      last = event;

      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener("pointermove", move, { passive: true });

    return () => {
      window.removeEventListener("pointermove", move);
      cancelAnimationFrame(frame);
    };
  }, []);
}

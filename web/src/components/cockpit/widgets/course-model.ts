/**
 * A course written as a note: `##` modules, `###` lessons and `- [ ]` steps. Sections without any step
 * are reference text. Line numbers point into the whole file, so ticking a step rewrites one line.
 */

export interface Step {
  line: number;
  done: boolean;
  text: string;
  /** Ends in "optional": there to do, but not needed to finish the lesson. */
  optional: boolean;
}

export interface Lesson {
  title: string;
  steps: Step[];
  /** Everything in the lesson that is not a step. */
  notes: string;
}

export interface CourseModule {
  title: string;
  intro: string;
  lessons: Lesson[];
  done: number;
  total: number;
}

export interface Course {
  intro: string;
  modules: CourseModule[];
  extras: { title: string; text: string }[];
  done: number;
  total: number;
}

const STEP = /^\s*[-*+] \[([ xX])\] (.*)$/;

/** Where the frontmatter ends: the first line of the text. */
function bodyStart(lines: string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === "---");

  return end < 0 ? 0 : end + 1;
}

interface Draft {
  title: string;
  intro: string[];
  lessons: { title: string; steps: Step[]; notes: string[] }[];
}

export function parseCourse(source: string): Course {
  const lines = source.split("\n");
  const intro: string[] = [];
  const sections: Draft[] = [];
  let section: Draft | undefined;
  let step: Step | undefined;
  let fenced = false;

  const lesson = () => section?.lessons.at(-1);
  const prose = () => lesson()?.notes ?? section?.intro ?? intro;

  for (let index = bodyStart(lines); index < lines.length; index += 1) {
    const line = (lines[index] ?? "").replace(/\r$/, "");

    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,3}) +(.+?)\s*$/.exec(line);
    const task = fenced ? null : STEP.exec(line);

    if (heading) {
      step = undefined;
      const [, marks = "", title = ""] = heading;

      // The note's own title heads the page already.
      if (marks === "#") continue;

      if (marks === "##") {
        section = { title, intro: [], lessons: [] };
        sections.push(section);
      } else section?.lessons.push({ title, steps: [], notes: [] });
    } else if (task && section) {
      step = {
        line: index,
        done: task[1] !== " ",
        text: (task[2] ?? "").trim(),
        optional: /\boptional\)?\.?\s*$/i.test(line),
      };

      // Steps written straight under a module, with no lesson heading.
      if (!lesson()) section.lessons.push({ title: "", steps: [], notes: [] });
      lesson()?.steps.push(step);
    } else if (step && /^\s{2,}\S/.test(line)) {
      step.text = `${step.text} ${line.trim()}`;
    } else {
      step = undefined;
      prose().push(line);
    }
  }

  const modules: CourseModule[] = [];
  const extras: Course["extras"] = [];

  for (const draft of sections) {
    const steps = draft.lessons.flatMap((entry) => entry.steps).filter((entry) => !entry.optional);

    if (steps.length === 0) {
      const text = [
        ...draft.intro,
        ...draft.lessons.flatMap((entry) => [`### ${entry.title}`, ...entry.notes]),
      ];

      extras.push({ title: draft.title, text: text.join("\n").trim() });
      continue;
    }

    modules.push({
      title: draft.title,
      intro: draft.intro.join("\n").trim(),
      lessons: draft.lessons.map((entry) => ({ ...entry, notes: entry.notes.join("\n").trim() })),
      done: steps.filter((entry) => entry.done).length,
      total: steps.length,
    });
  }

  return {
    intro: intro.join("\n").trim(),
    modules,
    extras,
    done: modules.reduce((sum, entry) => sum + entry.done, 0),
    total: modules.reduce((sum, entry) => sum + entry.total, 0),
  };
}

/**
 * The file with these steps ticked or unticked. A step whose line no longer holds the same text (the
 * file changed underneath) is left alone.
 */
export function setSteps(
  source: string,
  wanted: Iterable<{ line: number; raw: string; done: boolean }>,
): string {
  const lines = source.split("\n");

  for (const { line, raw, done } of wanted) {
    if (stepKey(lines[line] ?? "") !== raw) continue;
    lines[line] = (lines[line] ?? "").replace(/\[[ xX]\]/, done ? "[x]" : "[ ]");
  }

  return lines.join("\n");
}

/** A step's line without its mark: what identifies it while it is ticked. */
export function stepKey(line: string): string {
  return line.replace(/\[[ xX]\]/, "[]");
}

/** Whether the file already shows a step as wanted (or no longer has it at all). */
export function settled(
  source: string,
  want: { line: number; raw: string; done: boolean },
): boolean {
  const current = source.split("\n")[want.line] ?? "";

  return stepKey(current) !== want.raw || (STEP.exec(current)?.[1] !== " ") === want.done;
}

/** A step that is a resource to open: "Watch [title](url), author, 4:20". */
export function resourceOf(text: string) {
  const match = /^(?:(watch|read|listen|try)[: ]+)?\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(.*)$/i.exec(
    text,
  );

  if (!match) return null;
  const [, verb = "", title = "", url = "", rest = ""] = match;
  const video = /youtu\.?be|vimeo|\/video/i.test(url) || verb.toLowerCase() === "watch";

  return { title, url, video, details: rest.replace(/^[\s,·:–—-]+|[\s.]+$/g, "") };
}

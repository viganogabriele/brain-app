import { type ItemDetail } from "@brain/shared";
import { Check, ExternalLink, GraduationCap, Lock, Play } from "lucide-react";
import { useEffect, useState } from "react";

import { useWriteSource } from "../../../lib/ops.ts";
import { usePrivateMode } from "../../../lib/private-mode.tsx";
import { useItem, useLinkTargets } from "../../../lib/queries.ts";
import { styleVars } from "../../../lib/style-vars.ts";
import { Markdown } from "../../markdown/markdown.tsx";
import { Checkbox } from "../../ui/checkbox.tsx";
import { Disclosure } from "../../ui/disclosure.tsx";
import {
  parseCourse,
  resourceOf,
  setSteps,
  settled,
  stepKey,
  type CourseModule,
  type Lesson,
  type Step,
} from "./course-model.ts";
import { WidgetEmpty, WidgetLoading, queryState } from "./parts.tsx";
import { str, type WidgetProps } from "./types.ts";

type Resolve = (target: string) => { path: string; title: string } | null;

interface Want {
  line: number;
  raw: string;
  done: boolean;
}

/**
 * Ticked steps show at once and are written one file change at a time: what is clicked while a write is
 * under way goes into the next one.
 */
function useTicks(item: ItemDetail) {
  const write = useWriteSource();
  const [wanted, setWanted] = useState<ReadonlyMap<number, Want>>(new Map());
  const { source, hash, path } = item;
  const { mutate, isPending } = write;

  useEffect(() => {
    if (source === null || isPending || wanted.size === 0) return;
    const left = [...wanted.values()].filter((want) => !settled(source, want));

    if (left.length < wanted.size) {
      setWanted(new Map(left.map((want) => [want.line, want])));

      return;
    }

    mutate(
      { path, content: setSteps(source, left), baseHash: hash },
      { onError: () => setWanted(new Map()) },
    );
  }, [wanted, source, hash, path, isPending, mutate]);

  const lines = source?.split("\n");

  return {
    disabled: source === null || item.readonly,
    done: (step: Step) => wanted.get(step.line)?.done ?? step.done,
    tick(step: Step, done: boolean) {
      const line = lines?.[step.line];

      if (line === undefined) return;
      setWanted((all) =>
        new Map(all).set(step.line, { line: step.line, raw: stepKey(line), done }),
      );
    },
  };
}

type Ticks = ReturnType<typeof useTicks>;

/** The steps that count, and how many of them are done. */
function progressOf(lessons: Lesson[], ticks: Ticks) {
  const steps = lessons.flatMap((lesson) => lesson.steps).filter((step) => !step.optional);

  return { done: steps.filter(ticks.done).length, total: steps.length };
}

/** A step as plain words, for the name of its checkbox. */
const plain = (text: string) =>
  text.replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");

function StepRow({ step, ticks, resolve }: { step: Step; ticks: Ticks; resolve: Resolve }) {
  const done = ticks.done(step);
  const resource = resourceOf(step.text);
  // "Practice: …" reads as a label over what to do.
  const [, label = "", text = step.text] = /^([A-Z][a-z]+): (.+)$/s.exec(step.text) ?? [];

  return (
    <li className="course-step" data-done={done || undefined}>
      <Checkbox
        aria-label={plain(step.text)}
        checked={done}
        disabled={ticks.disabled}
        onCheckedChange={(next) => ticks.tick(step, next === true)}
      />
      {resource ? (
        <a className="course-resource" href={resource.url} target="_blank" rel="noreferrer">
          <span className="course-resource-icon" aria-hidden="true">
            {resource.video ? <Play /> : <ExternalLink />}
          </span>
          <span className="min-w-0 flex-1">
            <span data-title className="block">
              {resource.title}
            </span>
            {resource.details && (
              <span className="block text-xs text-muted-foreground">{resource.details}</span>
            )}
          </span>
        </a>
      ) : (
        <div className="course-text">
          {label && <span className="section-label">{label}</span>}
          <Markdown text={text} resolve={resolve} />
        </div>
      )}
    </li>
  );
}

/** How far a lesson or module is: a ring that fills, then a check. */
function ProgressMark({ ratio }: { ratio: number }) {
  return (
    <span
      className="course-mark"
      data-done={ratio >= 1 || undefined}
      aria-hidden="true"
      ref={styleVars({ "--ratio": ratio })}
    >
      {ratio >= 1 && <Check />}
    </span>
  );
}

/** Open while it is the one to study, and when it becomes it; after that it stays as it was left. */
function useOpenWhen(current: boolean) {
  const [open, setOpen] = useState(current);

  useEffect(() => {
    if (current) setOpen(true);
  }, [current]);

  return [open, setOpen] as const;
}

function LessonBlock({
  lesson,
  ticks,
  resolve,
  next,
}: {
  lesson: Lesson;
  ticks: Ticks;
  resolve: Resolve;
  next: boolean;
}) {
  const { done, total } = progressOf([lesson], ticks);
  const complete = total > 0 && done === total;
  const [open, setOpen] = useOpenWhen(next);

  const body = (
    <>
      <ul className="space-y-1">
        {lesson.steps.map((step) => (
          <StepRow key={step.line} step={step} ticks={ticks} resolve={resolve} />
        ))}
      </ul>
      {lesson.notes && (
        <div className="course-notes">
          <Markdown text={lesson.notes} resolve={resolve} />
        </div>
      )}
    </>
  );

  if (!lesson.title) return body;

  return (
    <div className="course-lesson">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        title={
          <>
            <ProgressMark ratio={total ? done / total : 0} />
            <span className="min-w-0">{lesson.title}</span>
            {next && <span className="course-next">Up next</span>}
            {complete && <span className="sr-only">(done)</span>}
          </>
        }
      >
        <div className="space-y-3 pb-3">{body}</div>
      </Disclosure>
    </div>
  );
}

function ModuleBlock({
  module,
  ticks,
  resolve,
  nextLesson,
}: {
  module: CourseModule;
  ticks: Ticks;
  resolve: Resolve;
  nextLesson: Lesson | undefined;
}) {
  const { done } = progressOf(module.lessons, ticks);
  const current = module.lessons.some((lesson) => lesson === nextLesson);
  const [open, setOpen] = useOpenWhen(current);

  return (
    <div className="course-module">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        title={
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <ProgressMark ratio={done / module.total} />
            <span className="min-w-0 flex-1">{module.title}</span>
            <span
              className="study-meter w-24 shrink-0 max-sm:hidden"
              ref={styleVars({ "--ratio": done / module.total })}
            >
              <span />
            </span>
            <span className="w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
              {done}/{module.total}
            </span>
          </span>
        }
      >
        <div className="space-y-1 pb-3 sm:pl-8">
          {module.intro && (
            <div className="course-notes">
              <Markdown text={module.intro} resolve={resolve} />
            </div>
          )}
          {module.lessons.map((lesson) => (
            <LessonBlock
              key={lesson.title || lesson.steps[0]?.line}
              lesson={lesson}
              ticks={ticks}
              resolve={resolve}
              next={lesson === nextLesson}
            />
          ))}
        </div>
      </Disclosure>
    </div>
  );
}

function CourseBody({ item, resolve }: { item: ItemDetail; resolve: Resolve }) {
  const { setPrivate } = usePrivateMode();
  const ticks = useTicks(item);
  const course = parseCourse(item.source ?? item.body);

  const lessons = course.modules.flatMap((module) => module.lessons);
  const { done } = progressOf(lessons, ticks);

  const nextLesson = lessons.find((lesson) =>
    lesson.steps.some((step) => !step.optional && !ticks.done(step)),
  );

  if (course.total === 0)
    return (
      <WidgetEmpty icon={<GraduationCap className="size-5" />}>
        This note has no steps yet. Write lessons as “## Module”, “### Lesson” and “- [ ] step”.
      </WidgetEmpty>
    );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-2xl font-light tabular-nums">
          {Math.round((done / course.total) * 100)}%
        </p>
        <p className="text-sm text-muted-foreground">
          {done} of {course.total} steps done
        </p>
        <span
          role="progressbar"
          aria-label="Course progress"
          aria-valuemin={0}
          aria-valuemax={course.total}
          aria-valuenow={done}
          className="study-meter min-w-40 flex-1"
          ref={styleVars({ "--ratio": done / course.total })}
        >
          <span />
        </span>
      </div>
      {item.source === null && (
        <p className="text-sm text-muted-foreground">
          Part of this note is private.{" "}
          <button type="button" className="text-primary" onClick={() => setPrivate(true)}>
            Show private files
          </button>{" "}
          to tick its steps.
        </p>
      )}
      <div className="course-list">
        {course.modules.map((module) => (
          <ModuleBlock
            key={module.title}
            module={module}
            ticks={ticks}
            resolve={resolve}
            nextLesson={nextLesson}
          />
        ))}
      </div>
      {(course.intro || course.extras.length > 0) && (
        <div className="course-list">
          {[
            ...(course.intro ? [{ title: "About this course", text: course.intro }] : []),
            ...course.extras,
          ].map((section) => (
            <div key={section.title} className="course-module">
              <Disclosure title={section.title}>
                <div className="course-notes pb-3">
                  <Markdown text={section.text} resolve={resolve} />
                </div>
              </Disclosure>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CourseNote({ path, resolve }: { path: string; resolve: Resolve }) {
  const item = useItem(path);
  const state = queryState(item, <WidgetLoading rows={6} />);

  if (state || !item.data) return state;

  return <CourseBody item={item.data} resolve={resolve} />;
}

export function CourseWidget({ options, meta }: WidgetProps) {
  const { isPrivate, setPrivate } = usePrivateMode();
  const targets = useLinkTargets();

  const wanted = str(options.note)
    .replace(/^\[\[|\]\]$/g, "")
    .trim();

  const find = (target: string) =>
    targets.data?.find(
      (entry) => entry.slug === target || entry.id === target || entry.id === `${target}.md`,
    );

  const resolve: Resolve = (target) => {
    const found = find(target);

    return found ? { path: found.id, title: found.title } : null;
  };

  if (!wanted)
    return (
      <WidgetEmpty icon={<GraduationCap className="size-5" />}>
        Pick the note that holds the course.
      </WidgetEmpty>
    );

  const state = queryState(targets, <WidgetLoading rows={6} />);

  if (state) return state;
  const node = find(wanted);

  if (node) return <CourseNote path={node.id} resolve={resolve} />;

  return !isPrivate && meta.hiddenCount ? (
    <WidgetEmpty
      icon={<Lock className="size-5" />}
      action={
        <button type="button" className="widget-pill" onClick={() => setPrivate(true)}>
          Show private files
        </button>
      }
    >
      “{wanted}” is private, or it is not in the vault.
    </WidgetEmpty>
  ) : (
    <WidgetEmpty icon={<GraduationCap className="size-5" />}>
      No note called “{wanted}”.
    </WidgetEmpty>
  );
}

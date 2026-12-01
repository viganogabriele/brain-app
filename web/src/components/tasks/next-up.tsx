import "./tasks.css";
import { addDays, nextUpTasks, type AppTask } from "@brain/shared";
import { ArrowRight, Sparkles } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useTaskActions } from "../../lib/tasks.ts";
import { TaskCheck } from "./task-check.tsx";

/**
 * The one or two tasks most worth doing now, each with the reason it was picked and the two answers
 * that matter: done, or not today.
 */
export function NextUp({ tasks, today }: { tasks: AppTask[]; today: string }) {
  const actions = useTaskActions();
  const reduce = useReducedMotion();
  const [ticking, setTicking] = useState<string | null>(null);
  const picks = nextUpTasks(tasks, today);

  if (picks.length === 0) return null;

  return (
    <section data-next-up aria-label="Next up">
      <div data-next-up-heading>
        <Sparkles aria-hidden="true" />
        <h3>Next up</h3>
      </div>
      <ul data-next-up-list>
        <AnimatePresence initial={false} mode="popLayout">
          {picks.map(({ task, reason, urgency }) => (
            <motion.li
              key={task.id}
              layout
              initial={reduce ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.18 } }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              data-next-up-card
              data-urgency={urgency}
              data-state={ticking === task.id ? "completing" : undefined}
            >
              <TaskCheck
                checked={ticking === task.id}
                label={`Complete: ${task.title}`}
                priority={task.priority}
                onChange={(done) => {
                  if (!done) return;
                  setTicking(task.id);
                  window.setTimeout(
                    () => {
                      actions.toggle(task, true);
                      setTicking(null);
                    },
                    reduce ? 0 : 420,
                  );
                }}
              />
              <div data-next-up-body>
                <p data-next-up-title title={task.title}>
                  {task.title}
                </p>
                <p data-next-up-reason>{reason}</p>
              </div>
              {(!task.due || task.due <= today) && (
                <button
                  type="button"
                  data-next-up-snooze
                  aria-label={`Not today: move ${task.title} to tomorrow`}
                  title="Move to tomorrow"
                  onClick={() => actions.reschedule(task, addDays(today, 1), "tomorrow")}
                >
                  Tomorrow
                  <ArrowRight aria-hidden="true" />
                </button>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </section>
  );
}

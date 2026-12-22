import { useNow, useStudy } from "../../lib/study.ts";
import { timerText } from "../../lib/study-stats.ts";

/** The running timer beside "Study" in the sidebar, so it is visible from every page. */
export function StudyClock() {
  const timer = useStudy().data?.clock.timer;
  const running = timer !== undefined && timer !== null && timer.runningSince !== null;
  const now = useNow(running, 500);

  if (!timer || (!running && !timer.elapsedMs)) return null;

  return (
    <span className="study-nav-clock" data-paused={!running || undefined}>
      {timerText(timer, now)}
    </span>
  );
}

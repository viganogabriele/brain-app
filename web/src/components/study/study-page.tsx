import { CalendarRange, PenLine } from "lucide-react";
import { useState } from "react";

import { useStudy } from "../../lib/study.ts";
import { ReadState } from "../collection/read-state.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { GoalsDialog } from "./goals-dialog.tsx";
import { HistoryCard } from "./history-card.tsx";
import { Panel } from "./panel.tsx";
import { SessionForm } from "./session-form.tsx";
import { StudyHeatmap } from "./study-heatmap.tsx";
import { SubjectsCard } from "./subjects-card.tsx";
import { TimerCard } from "./timer-card.tsx";
import { TodayCard } from "./today-card.tsx";

export function StudyPage() {
  const query = useStudy();
  const [goals, setGoals] = useState(false);
  const state = query.data;

  return (
    <div data-study className="page-content">
      <PageHeader title="Study" />
      {!state ? (
        <ReadState
          pending={query.isPending}
          error={query.error}
          retry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <div data-study-grid>
          <TimerCard state={state} />
          <TodayCard state={state} onGoals={() => setGoals(true)} />
          <SubjectsCard state={state} />
          <Panel title="Add time" icon={PenLine} area="log">
            <SessionForm state={state} />
          </Panel>
          <Panel title="Last six months" icon={CalendarRange} area="activity">
            <StudyHeatmap state={state} />
          </Panel>
          <HistoryCard state={state} />
          {goals && <GoalsDialog goals={state.goals} onClose={() => setGoals(false)} />}
        </div>
      )}
    </div>
  );
}

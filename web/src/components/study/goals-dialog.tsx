import { type StudyGoals } from "@brain/shared";
import { useState } from "react";

import { useSaveGoals } from "../../lib/study.ts";
import { parseDuration, shortMinutes } from "../../lib/study-stats.ts";
import { Button } from "../ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";

/** Hours ("3") or a time ("2h30"); empty or 0 for no goal. */
function read(text: string, max: number): number | null {
  const value = text.trim();

  if (!value || value === "0") return 0;
  const minutes = /^\d{1,3}$/.test(value) ? Number(value) * 60 : parseDuration(value);

  return minutes !== null && minutes <= max ? minutes : null;
}

const write = (minutes: number) => (minutes ? shortMinutes(minutes).replace(" ", "") : "0");

export function GoalsDialog({ goals, onClose }: { goals: StudyGoals; onClose: () => void }) {
  const save = useSaveGoals();
  const [daily, setDaily] = useState(() => write(goals.dailyMinutes));
  const [weekly, setWeekly] = useState(() => write(goals.weeklyMinutes));
  const dailyMinutes = read(daily, 1440);
  const weeklyMinutes = read(weekly, 10_080);

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Study goals</DialogTitle>
          <DialogDescription>Hours, or a time like 2h30. Zero for no goal.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            if (dailyMinutes === null || weeklyMinutes === null) return;
            save.mutate({ dailyMinutes, weeklyMinutes }, { onSuccess: onClose });
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Every day
            <Input
              autoFocus
              value={daily}
              onChange={(event) => setDaily(event.target.value)}
              aria-invalid={dailyMinutes === null}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Every week
            <Input
              value={weekly}
              onChange={(event) => setWeekly(event.target.value)}
              aria-invalid={weeklyMinutes === null}
            />
          </label>
          <DialogFooter>
            <Button type="submit" disabled={dailyMinutes === null || weeklyMinutes === null}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

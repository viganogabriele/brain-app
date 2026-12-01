import {
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type KeyboardCodes,
} from "@dnd-kit/core";
import { toast } from "sonner";
import { useState } from "react";
import type { ItemSummary, WritableValue } from "@brain/shared";

import { useSetField } from "../../lib/ops.ts";

/** The pointer decides while one is down; a keyboard drag falls back to the nearest drop zone. */
export const detectCollision: CollisionDetection = (args) =>
  args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);

/** Space starts a drag so Enter keeps following links; Enter or Space drops. */
export const keyboardCodes: KeyboardCodes = {
  start: ["Space"],
  cancel: ["Escape"],
  end: ["Space", "Enter"],
};

/**
 * Arrow keys jump the dragged item to the neighbouring drop zone instead of nudging it by pixels.
 * Zones are ordered top to bottom, then left to right; `steps` says how far each arrow moves.
 */
export function zoneKeyboardGetter(steps: Record<string, number>): KeyboardCoordinateGetter {
  return (event, { context }) => {
    const step = steps[event.code];

    if (step === undefined) return undefined;

    event.preventDefault();

    const zones = [...context.droppableContainers.keys()]
      .flatMap((id) => {
        const container = context.droppableContainers.get(id);

        const rect =
          context.droppableRects.get(id) ?? container?.node.current?.getBoundingClientRect();

        return rect && (rect.width > 0 || rect.height > 0) && !container?.disabled
          ? [{ id, rect }]
          : [];
      })
      .toSorted((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);

    const origin = context.active?.data.current?.["origin"];
    const here = zones.findIndex((zone) => zone.id === (context.over?.id ?? origin));
    const next = zones[Math.min(zones.length - 1, Math.max(0, (here < 0 ? 0 : here) + step))];

    if (next) {
      return {
        x: next.rect.left + next.rect.width / 2,
        y: next.rect.top + next.rect.height / 2,
      };
    }

    return undefined;
  };
}

export const boardSteps = { ArrowRight: 1, ArrowLeft: -1 };

export const calendarSteps = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 };

/**
 * One field write started by a drag. A toast previews the write while it is pending and the promise
 * says whether it was saved, so a caller can show the item in its new place until the index catches up.
 */
export function useFieldMove() {
  const setField = useSetField();
  const [pending, setPending] = useState<readonly string[]>([]);

  function move(
    item: Pick<ItemSummary, "path" | "hash">,
    key: string,
    from: string,
    to: string,
    value: WritableValue,
  ): Promise<boolean> {
    const toastId = toast.loading(`${key}: ${from} → ${to}`);

    setPending((paths) => [...paths, item.path]);

    return setField
      .mutateAsync({ path: item.path, key, value, baseHash: item.hash })
      .then(
        () => true,
        () => false,
      )
      .then((saved) => {
        toast.dismiss(toastId);
        setPending((paths) => paths.filter((path) => path !== item.path));

        return saved;
      });
  }

  return { move, isPending: (path: string) => pending.includes(path) };
}

export function useDragSensors(steps: Record<string, number>) {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { keyboardCodes, coordinateGetter: zoneKeyboardGetter(steps) }),
  );
}

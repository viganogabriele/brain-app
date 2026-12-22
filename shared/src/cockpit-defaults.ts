import {
  joinFrontmatter,
  newWidget,
  serializeWidget,
  type WidgetLayout,
  type YamlRecord,
} from "./cockpit.ts";

const widget = (type: string, options: YamlRecord, layout: WidgetLayout) =>
  serializeWidget(newWidget(type, options, layout));

/**
 * The home dashboard brain generates when `.brain/dashboards/` is empty: the day (what to do, what is
 * coming, the study so far) and how the vault has moved. Collections have their own pages and spaces,
 * so the home page does not repeat them. Saving any change writes it to `.brain/dashboards/home.md`.
 */
export function defaultHomeSource(): string {
  const parts = [
    widget("hero", {}, { size: "full" }),
    widget("tasks", { show: "open", limit: 7 }, { size: "l", height: 2 }),
    widget("agenda", { days: 30, limit: 7 }, { size: "l", height: 2 }),
    widget("study", {}, { size: "full" }),
    widget("activity", { days: 182 }, { size: "full" }),
  ];

  return joinFrontmatter({ title: "Home", icon: "sparkles", order: 0 }, parts.join("\n\n"));
}
